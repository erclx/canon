import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Command } from 'commander'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import {
  carryTicks,
  findEvidenceCaseCount,
  findEvidenceChecklist,
  findEvidenceCommentId,
  findEvidenceHead,
  findEvidenceReels,
  findEvidenceSkips,
  type EvidenceItem,
  type EvidenceReading,
  groupEvidence,
  hasMarkedEvidenceComment,
  isEvidencePath,
  PNG_HEADER_BYTES,
  readChecklistBoxes,
  countDrivable,
  type ChecklistBox,
  readOwed,
  readPngWidth,
  readUncaptured,
  nextEvidenceReels,
  renderEvidenceBody,
  settleChecklist,
  SHORT_SHA_LENGTH,
} from '@/pr/evidence'
import { isWithinTolerance } from '@/pr/pixels'
import {
  findPostedLinks,
  findPreviewCommentId,
  renderPreviewBody,
} from '@/pr/preview-comment'
import {
  type EvidenceWrite,
  evidenceWrites,
  sendEvidence,
  type SentEvidence,
} from '@/pr/evidence-post'
import { scanBody } from '@/labels/body-scan'
import { readReleaseTags, rewordAdvice } from '@/labels/release-tags'
import { readReelCarry } from '@/pr/carry'
import {
  type GitRunner,
  readChangedPaths,
  readRebasedPaths,
  readUnmergedCommits,
} from '@/pr/lift'
import { type NoAddressRead, noAddressFrom } from '@/config/no-address'
import { isPainted, paintedPatternsOf } from '@/pr/painted'
import {
  APP_CONFIG_REL,
  type AppTableRead,
  type ConfigFiles,
  diskFiles,
  readAppTableFrom,
} from '@/config/app'
import { resolveTip, type TipRefusal } from '@/pr/head'
import {
  findDeployWorkflow,
  type PreviewHeadReading,
  readPreviewHead,
  type ServedFilter,
  servesChange,
} from '@/pr/preview'
import { readUiPassHead, writeUiPassLine } from '@/pr/tick'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  PULL_REFUSALS,
  ReadOptions,
  everyChangedPath,
  gh,
  gitRunner,
  isNotFound,
  listComments,
  listComparedPaths,
  listPullFiles,
  noteRateLimit,
  patchPullBody,
  readIdentity,
  readRepoName,
  refReader,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'
import { deleteGh, sendGh } from '@/commands/pr/gh-write'
import { hitsOf } from '@/commands/pr/post'
import { supportedClassesOf } from '@/commands/pr/gates'
import { ghPreviewRunner } from '@/commands/pr/preview'
import { readWorkflows } from '@/commands/pr/workflows'

interface EvidenceOptions extends ReadOptions {
  readonly preview?: string
  /** A path to fold in, or false from `--no-checklist` to drop the carried one. */
  readonly checklist?: string | false
  readonly local?: string
  readonly reel?: readonly string[]
  readonly reelCovers?: readonly string[]
  readonly localSkip?: string
  readonly reelSkip?: readonly string[]
  readonly check?: boolean
  readonly post?: boolean
}

/**
 * Why `canon pr evidence` produced no comment body, past the ones
 * `readIdentity` already owns (`gh-missing`, `gh-failed`, `no-branch`) and the
 * one `identity.head` owns (`no-object-head`).
 */
type EvidenceRefusal =
  | 'check-writes'
  | 'gh-failed'
  | 'no-base'
  | 'post-failed'
  | 'reel-covers-unpaired'
  | 'reel-repeated'
  | 'scan-failed'
  | 'unreadable-changes'
  | 'unreadable-checklist'
  | 'would-empty'

/** Why the check could not tell which head the carried preview serves, refused under `gh-failed` rather than read as settled. */
const UNREAD_PREVIEW_HEAD =
  'gh could not list the deploy runs for this branch, or the paths changed since the built head could not be read, as when the remote no longer holds that head, so whether the carried preview serves the tip is unknown.'

const EVIDENCE_REFUSALS: Record<EvidenceRefusal, string> = {
  'check-writes':
    '--check is a read and renders no body, so it takes none of --post, --preview, --local, --checklist, --no-checklist, --reel, --reel-covers, --local-skip, or --reel-skip. Run the check and the render as two calls.',
  'gh-failed':
    'gh could not answer for this repository. Name the pull request number.',
  'unreadable-checklist':
    'The file named by --checklist could not be read, or holds nothing. Rendering without it would drop the only copy, since the caller deletes the handoff once a post reports success.',
  'no-base':
    'GitHub reported no merge base for this pull request, so no path could be judged added or changed.',
  'post-failed':
    'GitHub did not take every comment. Run the verb again, since it reads the thread first and edits a comment already up.',
  'reel-covers-unpaired':
    'The --reel-covers count differs from the --reel count, so a coverage line would land under the wrong reel or none. The Nth --reel-covers describes the Nth --reel, so pass one per reel or none at all.',
  'reel-repeated':
    'One --reel link was passed twice, so the comment would name one reel twice. Pass each link once.',
  'scan-failed':
    'The text carries a phase label, a board identifier, a session link, or a banned character. Nothing was sent. Fix each hit in the checklist or the flag it came from and run the verb again.',
  'unreadable-changes':
    'GitHub could not list what this pull request changed, so the set is unknown.',
  'would-empty':
    'This render holds no cases and the marked comment holds some, so posting it would replace a comparison with an empty one. Edit the comment by hand if every case was removed on purpose.',
}

export function registerEvidence(pr: Command): void {
  pr.command('evidence')
    .description(
      "Render a before/after comparison for the pull request's changed evidence images",
    )
    .argument('[number]', 'Pull request to read, defaulting to this branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--preview <url>',
      'Put this hosted address in the Preview comment, from canon pr preview',
    )
    .option(
      '--checklist <path>',
      'Close the body with this visual checklist file, from canon:ui-checklist',
    )
    .option(
      '--no-checklist',
      'Drop the checklist the marked comment carries, rendering the body without it',
    )
    .option(
      '--local <url>',
      "Put this worktree's running server in the Preview comment, from canon pr local",
    )
    .option(
      '--reel <link>',
      'Link this reel under the heading, labeled with the commit its link names, from canon pr frames --reel, once per width',
      collect,
    )
    .option(
      '--reel-covers <text>',
      'Name the checklist groups a passed --reel films and leaves out, on a line under it, paired by position',
      collect,
    )
    .option(
      '--local-skip <reason>',
      'Name why no local address is posted, from the reason pr-evidence holds for canon pr local',
    )
    .option(
      '--reel-skip <reason>',
      'Name why there is no reel, from the reason pr-evidence holds for canon pr frames --reel, as <width>=<reason> for one width',
      collect,
    )
    .option(
      '--check',
      'Report which post-pull-request steps the thread is still owed, rendering nothing',
    )
    .option(
      '--post',
      'Post what was rendered, creating, editing, or deleting each of the two comments',
    )
    .addHelpText(
      'after',
      [
        '',
        "Compares the pull request's merge base against its head, both read over",
        'the API for the number named, so the record is the same from any',
        'checkout. It never compares the previous push against the new one, so',
        'the comment never claims more than the pull request currently shows.',
        'A path counts as evidence when one of its segments is literally',
        '`evidence` and the filename carries an image extension (png, jpg,',
        'jpeg, gif, webp, avif, svg). A README, a capture',
        'script, or a raw data file kept beside the images is left out rather',
        'than rendered as a broken embed.',
        '',
        'Read `reason` on the JSON record before posting anything:',
        '  ok           a body was rendered, with `commentId` set when a marked',
        '               comment already exists and should be edited in place',
        '  no-evidence  nothing in the diff carries an evidence/ segment and no',
        '               painted path is uncaptured, which is an ordinary,',
        '               silent no-op rather than a refusal',
        '  would-empty  the render holds no cases and the marked comment holds',
        '               some, so no body is printed and a person edits the comment',
        '',
        'Every body opens with `## Evidence`, then the reel, skip, and uncaptured',
        'lines that apply, then the commits compared when there are screenshots.',
        '',
        'The hosted and local links go in a comment of their own. An ok record',
        'carries `previewBody`, a `## Preview` table of where, link, and what it',
        'was built from, only when there is a link, and any record carries',
        '`previewCommentId` when that comment is posted.',
        '',
        '--post writes both comments on an ok render, the preview ahead of the',
        'evidence, and without it neither is touched. Each is edited under the id',
        'read from this pull request, or created when none is up. A preview',
        'comment with no link left is deleted, and a render with nothing on this',
        'head never opens an evidence comment. The text is scanned first, the way',
        '`canon pr post` scans, and a hit refuses with nothing sent. The record',
        'keeps `reason` ok and adds `posted`, holding `preview` and `evidence`',
        'for each comment written, as `action` (create, edit, or delete), `id`,',
        'and `url`, which a delete lacks. `commentId` and `previewCommentId` stay',
        'the ids read before the writes.',
        '',
        'Each write runs once, and a failed preview does not stop the evidence.',
        'Any failure refuses as post-failed, with `posted` for what landed and',
        '`failed` for what did not, each with its `action`, `id`, `detail`, and',
        '`mayHaveLanded`, which is true when GitHub gave no answer.',
        '',
        'A changed case is a Before and After table under a bold label, and an',
        'added one its picture alone, marked "new screen". A screen is a view at',
        'one width in each theme, read off a <view>-<theme>-<width> file name.',
        'The first screen stays open, and the rest sit under one "More pictures"',
        'fold with their count.',
        '',
        'Each modified PNG is compared with its base pixel by pixel. A case',
        'whose densest 16px square holds 6 or fewer differing pixels moves to',
        'one closed "Within tolerance" block after the screens, still named and',
        'embedded. Its item on the record',
        'carries `withinTolerance`, which is absent for an added case, a',
        'format other than PNG, or a pair with a failed read. None of those',
        'folds, and neither does a pair that differs in size or will not decode.',
        '',
        'A body past 60,000 characters, under the 65,536 GitHub accepts, folds',
        'the per-image blocks into a summary: a count of uncompared, added,',
        'changed, within-tolerance, and moved images with how many of each it',
        'shows, a sample of up to 12, and a link to the base-to-head compare',
        'view. The marker, the reels, and the checklist stay whole.',
        '',
        '--preview gives the hosted row. With no evidence in the diff it still',
        'reports ok, with a body saying there is nothing else to show. Without',
        '--preview, a posted address is carried forward, so a re-render after a',
        'push keeps it, unless a deploy workflow resolves and its push path',
        'filter matches no path the pull request changed, in which case it is',
        'dropped. An explicit --preview is always kept. The posted links come',
        'from the Preview comment, or from the address line of an evidence',
        'comment posted before there was one. The hosted row names the commit of',
        'the newest successful deploy run, or Unknown when none can be read.',
        '',
        '--checklist closes the body with a visual checklist, below the',
        'comparison it annotates. Once no box in it is open at the head, taste',
        'boxes included, the whole list folds under a line saying so. A tick',
        'with no stamp leaves a driven box open, and settles a taste one. A',
        'checklist the marked comment already carries is read back and carried',
        'forward the same way the preview address is. A supplied checklist takes',
        'the posted tick and stamp on each box whose text did not change, the',
        'nth of several identical boxes',
        'pairing with the nth posted one, so a reworded box alone loses its tick.',
        'A tick survives only a render at the head it names: one',
        'stamped `passed at <sha>` for another head is cleared and unstamped,',
        'and so is one carrying no stamp when the comment described another',
        'head. A checklist, supplied or carried, turns no-evidence into ok: a',
        'branch with a checklist and no evidence image renders a marked body',
        'holding the checklist, so a later call finds and edits that comment.',
        '',
        '--no-checklist drops the checklist the marked comment carries, so the',
        'body renders without it and the record reports no checklist fields.',
        'A marked comment holding a checklist still renders as ok rather than',
        'no-evidence, so the comment is edited rather than left showing it.',
        'Of --checklist and --no-checklist, the last one passed wins.',
        '',
        '--local gives the local row and is carried forward the same way. It',
        'does not by itself turn no-evidence into ok, so a branch with a server',
        'running and nothing to show posts no link.',
        '',
        '--reel links an animated reel on its own line under the heading, since',
        '`canon pr body --reel` plays it in the description. The line is',
        'labeled with the commit the reel was filmed at, and repeats once per',
        'width. The commit is read off the link canon pr frames --reel writes,',
        'then off the marked comment when it already names that link, and is',
        'the head this render describes otherwise, so an old reel posted again',
        'keeps its commit. The width is read off the',
        'reel-<width>.webp name canon pr frames --reel writes, any other link',
        'reading as 1280, and the link names that width. Two',
        'different links at one width both post, such as a dark and light',
        'pair, and one link passed twice refuses as reel-repeated. Passed',
        'reels post in the order given. A reel the marked comment already',
        'names is carried forward under the head it names unless a passed one',
        'shares its width, so a stale reel never reads as current. Unlike',
        '--local, a passed reel opens a render alone, so a branch whose',
        'evidence is a filmed reel posts it with no checklist or comparison. A',
        'carried reel opens none.',
        '',
        '--reel-covers puts one **Reel covers:** line under a passed reel,',
        'naming the checklist groups it films and the ones it leaves out, the',
        'Nth --reel-covers under the Nth --reel, whatever order the two flags',
        'arrive in. Passing any covers takes one per reel, and a count that',
        'differs refuses as reel-covers-unpaired, so a line never lands under',
        'the wrong reel. The line belongs to its reel: it is carried forward',
        'with a carried reel and dropped when a passed reel replaces it.',
        '',
        '--local-skip and --reel-skip each put a line under the heading,',
        '**No local preview:** or **No reel:** followed by the text passed, a',
        'reason code and any one-line message joined to it, folded onto one',
        'line. A --reel-skip written <width>=<reason>, such as',
        "'390=no-visible-change', writes **No reel at 390:** instead, which",
        'governs that width over the line naming every width, and the flag',
        'repeats once per width. Without the flag, a skip line the marked',
        'comment already carries is carried forward, and a passed one replaces',
        'only the line for its own width. The local skip line is dropped',
        'whenever there is a local address, passed or carried. A width skip line is',
        'dropped by a reel at that width that covers this head, and the line',
        'naming every width only once each width the checklist owes has one,',
        'so it stays beside an earlier reel the lift would not carry. A passed',
        '--local-skip drops a carried local address, since that line names no',
        'head and would read as live, while a carried reel names its head and',
        'stays beside --reel-skip. Like --local, neither opens a comment alone.',
        '',
        "A render at a new head also resets the pull request body's UI pass",
        'line, the one `canon pr tick` writes under ## Testing, to unchecked',
        'naming that head. It touches no other body text, leaves a line already',
        'naming this head alone, and reports `uiPass` as reset or reset-refused.',
        '',
        'Both reasons carry what the thread already posts, each field present only',
        'when a marked comment holds it:',
        '  preview    the hosted address the thread carries, wherever it sits',
        '  local      the local address beside it',
        '  reels      each reel in posted order, as `link`, the `width`',
        '             and `head` it was filmed at, and `covers` when its coverage',
        '             line is posted',
        '  reel       the first entry of `reels`, kept for one release for a',
        '             reader of `reel.head`. Read `reels` instead',
        '  checklist  the checklist between its delimiters, ticks included',
        '  boxes      each checklist box with its number, tick, stamp, and taste',
        '             mark, the numbering `canon pr tick` takes',
        '  drivable   how many boxes a driver can run, every box but one whose',
        '             trailing markers hold (taste), in any order. Zero binds no',
        '             UI review, so `canon pr lift` and `review-state` leave the',
        '             UI family unbound. It is also zero when `undrivable` is set',
        'These come from what is already posted, never from the flags this',
        'call passed. A checklist the caller posted raw after a refused render',
        'carries no marker, so the record reports none of these for it. An',
        'unread thread refuses as gh-failed on both reasons rather than',
        'reporting the fields absent.',
        '',
        'The ok, no-evidence, and --check records carry `undrivable`, the reason',
        '`no-address` gives under [drive] in canon/config/app.toml at the pull',
        'request head, present only when the project declares it. No browser can',
        'open that app, so no box is drivable and no reel is owed, and a rendered',
        'body says so above the checklist. An empty reason, a config that does',
        'not parse, and a key beside an `access`, a target, a [preview] table, or',
        'a [prove] table are each warned about and declare nothing, so the boxes',
        'stay drivable.',
        'So does a head read that fails, which never takes the key from the',
        'checkout.',
        '',
        'The ok, no-evidence, and --check records carry `uncaptured`, the',
        'painted paths the pull request changed while no evidence image did, in',
        "a project whose base branch's tree holds one. Painted is the set",
        'the [painted] table of `canon/config/app.toml` tunes, minus any path under an evidence/',
        'segment or canon/design/, and any changed evidence image empties the',
        'list. A path the pull request deletes is left out, and a deleted',
        'evidence image empties nothing, since a deletion captures nothing.',
        'The field is absent when the base tree holds no capture or could',
        'not be read, a cut-short listing showing none included, so absent means',
        'unchecked rather than clean. It never adds to `owed`, since no step of',
        'the ship chain can take a capture.',
        '',
        'A rendered body carries the list as an **Uncaptured:** line under the',
        'heading, each path in a code span. A non-empty list opens a comment',
        'the way a checklist does, so a head whose only news is an uncaptured',
        'path reports ok rather than no-evidence. The line is computed on every',
        'render and never carried, so it drops once a capture empties the list',
        'or a reel at the head, or carried to it as `canon pr lift` carries one,',
        'renders beside it, which drops the warning too. The field stays raw.',
        '`canon pr lift` refuses `painted-uncaptured` on the same list.',
        '',
        '--check reads the same changed set and thread, renders no body, and',
        'reports what the ship chain still owes the pull request:',
        '  settled  nothing is owed',
        '  owed     `owed` lists evidence, preview, or both, in that order',
        'evidence is owed when an evidence image changed and no comment carries',
        'the marker. preview is owed when either holds, a deploy workflow in',
        'this checkout resolves, its push path filter matches a path the pull',
        'request changed, and the thread carries no hosted address.',
        'A failed deploy reads the same as a skipped one.',
        'A carried address is read against the branch tip on the remote, the',
        'way `canon pr preview --check` reads it, and reported as',
        '`previewHead` with its `reason`, `built`, `tip`, and `runId`. It is',
        'still owed while the tip is building, when no deploy of the branch',
        'succeeded, and when the build is stale and a path the push filter',
        'serves changed since, with `servedSinceBuilt` saying which. A stale',
        'build whose later commits touch no served path stays settled, and a',
        'compare GitHub cut at 300 files counts as served. Across a rebase or',
        "a merge only the branch's own diff counts, read at the built head and",
        "the tip against each one's merge base, so a served path the base alone",
        'changed owes nothing, and one both sides changed under a merge owes a',
        'preview however cleanly it merged. A run listing or compare that',
        'fails, or a built head the remote no longer holds, refuses as',
        'gh-failed rather than reading settled.',
        'The record carries `owed` and the same marked fields, plus',
        '`reelSkip`, the text after **No reel:** on the marked comment, present',
        'only when that line is posted, and `reelSkips`, each **No reel at',
        '<width>:** line as `width` and `skip`, narrowest first, present only',
        'when one is posted. `deviceClasses` holds the classes the changed',
        'painted paths reach under [device-classes] in canon/config/app.toml, per `canon design',
        'classes`, with both tables read at the pull request head. A head',
        'read that fails refuses the check as gh-failed, where a render warns',
        'and reads the checkout. `canon pr lift` reads each reason code, the text',
        'before the first colon, to decide whether a drivable checklist with',
        'no reel at the head is settled at each width. --check refuses',
        'with --post, --preview, --local, --checklist, --no-checklist, --reel,',
        '--reel-covers, --local-skip, or --reel-skip as check-writes.',
        '',
        'Refusals, read off `reason`:',
        '  unreadable-checklist  --checklist named a path that could not be read,',
        '                        or one holding nothing',
        '  reel-covers-unpaired  --reel-covers were passed in a count other than --reel',
        '  reel-repeated         one --reel link was passed twice',
        '  scan-failed           --post found a hit, with phaseLabels,',
        '                        boardReferences, sessionLinks, and',
        '                        bannedCharacters, and sent nothing',
        '  post-failed           --post could not write every comment',
        '  no-branch             the pull request carries no head branch name',
        '  no-base               GitHub reported no merge base for the pull request',
        '  unreadable-changes    GitHub could not list what the pull request changed',
        '  gh-missing            `gh` is not on the path',
        '  gh-failed             `gh` could not read or edit the pull request or its',
        '                        comments, or with --check list the deploy runs',
        '                        or the paths changed since the built head',
        '  unresolvable-ref      --check could not read the branch tip off the remote',
        '  no-remote-branch      --check found no remote branch to read a tip from',
        '  no-object-head        the pull request object reported no head commit',
        '',
        'Exit codes:',
        '  0  read, whether it produced a body, reported no-evidence, or checked',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr evidence --json',
        '  canon pr evidence 1341 --json',
        '  canon pr evidence 1341 --preview https://feat-x.site.pages.dev --json',
        '  canon pr evidence 1341 --checklist .canon/tmp/handoff/ui-checklist/x.md --json',
        '  canon pr evidence 1341 --local http://localhost:5173 --json',
        '  canon pr evidence 1341 --reel <390 link> --reel-covers <text> --reel <1280 link> --json',
        "  canon pr evidence 1341 --reel-skip '390=no-visible-change' --json",
        "  canon pr evidence 1341 --reel-skip 'no-server: <message>' --json",
        '  canon pr evidence 1341 --post --json',
        '  canon pr evidence 1341 --check --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: EvidenceOptions) => {
      process.exitCode = await runEvidence(number, opts)
    })
}

/**
 * Whether the base tree holds an evidence image, read over the API so any
 * checkout agrees. A listing GitHub cut proves captures only when one arrived
 * before the cut. Undefined on a failed or unproven read.
 */
async function readBaseKeepsCaptures(
  cwd: string,
  baseRef: string | undefined,
): Promise<boolean | undefined> {
  if (baseRef === undefined || baseRef === '') return undefined
  const stdout = await gh(cwd, [
    'api',
    `repos/{owner}/{repo}/git/trees/${baseRef}?recursive=1`,
    '--jq',
    '.truncated, (.tree[] | select(.type == "blob") | .path)',
  ])
  if (stdout === null) return undefined
  const [truncated, ...paths] = stdout.split('\n').filter(Boolean)
  if (truncated !== 'true' && truncated !== 'false') return undefined
  if (paths.some(isEvidencePath)) return true
  return truncated === 'true' ? undefined : false
}

/**
 * The commit the pull request diverged from its base at, from the compare
 * endpoint, since a checkout on another branch resolves its own trunk tip
 * instead and the base image links would then describe the wrong commit.
 */
async function readPullMergeBase(
  cwd: string,
  baseRef: string | undefined,
  head: string,
): Promise<string | undefined> {
  if (baseRef === undefined || baseRef === '') return undefined
  const sha = await gh(cwd, [
    'api',
    `repos/{owner}/{repo}/compare/${baseRef}...${head}`,
    '--jq',
    '.merge_base_commit.sha',
  ])
  return sha === null || sha.trim() === '' ? undefined : sha.trim()
}

/** How many cases are read at once. Each reads its images one after another, so this bounds both the downloads in flight and the pairs held for comparison. */
const IMAGE_READ_CONCURRENCY = 4

type ImageRead =
  | {
      readonly kind: 'read'
      readonly width?: number
      readonly bytes?: Uint8Array
    }
  | { readonly kind: 'failed' }

/**
 * A PNG at `sha` with its header width. The contents API ignores `Range`, so
 * the whole file arrives and its bytes feed the pixel comparison. A failed call
 * reads as failed, so the caller keeps the ceiling width and reports the cause.
 */
async function readImage(
  cwd: string,
  path: string,
  sha: string,
): Promise<ImageRead> {
  if (!/\.png$/i.test(path)) return { kind: 'read' }
  try {
    const result = await execa(
      'gh',
      [
        'api',
        '-H',
        'Accept: application/vnd.github.raw',
        `repos/{owner}/{repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`,
      ],
      {
        cwd,
        timeout: GH_TIMEOUT_MS,
        env: gitEnv(),
        extendEnv: false,
        encoding: 'buffer',
      },
    )
    const bytes = result.stdout
    const width = readPngWidth(bytes.subarray(0, PNG_HEADER_BYTES))
    return width === undefined
      ? { kind: 'read', bytes }
      : { kind: 'read', width, bytes }
  } catch {
    return { kind: 'failed' }
  }
}

/** The app config tables a pull request is judged by. */
interface JudgedTables {
  readonly painted: AppTableRead
  readonly deviceClasses: AppTableRead
  readonly noAddress: NoAddressRead
}

function judgedTables(files: ConfigFiles): JudgedTables {
  return {
    painted: readAppTableFrom(files, 'painted'),
    deviceClasses: readAppTableFrom(files, 'device-classes'),
    noAddress: noAddressFrom(files),
  }
}

type HeadFileRead =
  | { readonly kind: 'read'; readonly text: string | undefined }
  | { readonly kind: 'failed'; readonly why: string }

/** A file's text at `sha`, undefined on GitHub's 404, which means the head holds no such file. */
async function readHeadFile(
  cwd: string,
  rel: string,
  sha: string,
): Promise<HeadFileRead> {
  try {
    const result = await execa(
      'gh',
      [
        'api',
        '-H',
        'Accept: application/vnd.github.raw',
        `repos/{owner}/{repo}/contents/${rel.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`,
      ],
      {
        cwd,
        timeout: GH_TIMEOUT_MS,
        env: gitEnv(),
        extendEnv: false,
        stripFinalNewline: false,
      },
    )
    return { kind: 'read', text: result.stdout }
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? '')
    if (isNotFound(stderr)) return { kind: 'read', text: undefined }
    await noteRateLimit(cwd, stderr)
    return {
      kind: 'failed',
      why: stderr.trim().split('\n')[0] || 'gh exited without a reason',
    }
  }
}

type HeadTablesRead =
  | { readonly kind: 'read'; readonly tables: JudgedTables }
  | { readonly kind: 'failed'; readonly message: string }

/**
 * The tables at the pull request head, since a reviewer lifts from a checkout on main that lacks what the pull request
 * adds. `app.toml` is one call, and an old file is read only for a table `app.toml` leaves out, so a settled project
 * spends one call per run. A failed read is the caller's to settle, since only it knows whether stale classes are safe.
 */
async function readHeadTables(
  root: string,
  head: string,
): Promise<HeadTablesRead> {
  const where = `head ${head.slice(0, SHORT_SHA_LENGTH)}`
  const texts = new Map<string, string | undefined>()
  // Records each file the table read asked for and was not handed, which the next round fetches.
  const attempt = (): { tables: JudgedTables; wanted: string[] } => {
    const wanted = new Set<string>()
    const tables = judgedTables({
      where,
      read: (rel) => {
        if (!texts.has(rel)) wanted.add(rel)
        return texts.get(rel)
      },
    })
    return { tables, wanted: [...wanted] }
  }

  let pending = [APP_CONFIG_REL]
  while (pending.length > 0) {
    const reads = await Promise.all(
      pending.map((rel) => readHeadFile(root, rel, head)),
    )
    for (const [index, read] of reads.entries()) {
      if (read.kind === 'failed') {
        return {
          kind: 'failed',
          message: `Could not read ${pending[index]} at ${where} (${read.why})`,
        }
      }
      texts.set(pending[index] as string, read.text)
    }
    pending = attempt().wanted
  }
  return { kind: 'read', tables: attempt().tables }
}

/** Runs `task` over `inputs` with at most `limit` in flight, keeping input order. */
export async function mapPool<T, R>(
  inputs: readonly T[],
  limit: number,
  task: (input: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({ length: inputs.length })
  let next = 0
  const lane = async (): Promise<void> => {
    while (next < inputs.length) {
      const index = next++
      results[index] = await task(inputs[index] as T)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, inputs.length) }, lane),
  )
  return results
}

interface SizedEvidence {
  readonly reading: EvidenceReading
  /** Each image whose read failed, as `head:<path>` or `base:<path>`, which rendered at the ceiling and left its case uncompared. */
  readonly unread: readonly string[]
}

interface MeasuredItem {
  readonly item: EvidenceItem
  readonly unread: readonly string[]
}

/**
 * One case with its image widths and whether head and base match within
 * tolerance. The pair is compared as both reads land, so its bytes drop before
 * the pool takes the next case. A case missing either PNG carries no verdict.
 */
async function measureItem(
  cwd: string,
  item: EvidenceItem,
  base: string | undefined,
  head: string,
): Promise<MeasuredItem> {
  const headRead = await readImage(cwd, item.path, head)
  const basePath = item.basePath ?? item.path
  const baseRead =
    item.added || base === undefined
      ? undefined
      : await readImage(cwd, basePath, base)
  const unread = [
    ...(headRead.kind === 'failed' ? [`head:${item.path}`] : []),
    ...(baseRead?.kind === 'failed' ? [`base:${basePath}`] : []),
  ]
  const headBytes = headRead.kind === 'read' ? headRead.bytes : undefined
  const baseBytes = baseRead?.kind === 'read' ? baseRead.bytes : undefined
  return {
    item: {
      ...item,
      ...(headRead.kind === 'read' &&
        headRead.width !== undefined && { width: headRead.width }),
      ...(baseRead?.kind === 'read' &&
        baseRead.width !== undefined && { baseWidth: baseRead.width }),
      ...(headBytes !== undefined &&
        baseBytes !== undefined && {
          withinTolerance: isWithinTolerance(baseBytes, headBytes),
          ...(item.basePath !== undefined && {
            identical: Buffer.from(baseBytes).equals(headBytes),
          }),
        }),
    },
    unread,
  }
}

/** Each item measured by `measureItem`, in the reading's order. */
async function withImageReads(
  cwd: string,
  reading: EvidenceReading,
  base: string | undefined,
  head: string,
): Promise<SizedEvidence> {
  if (reading.kind === 'refused') return { reading, unread: [] }
  const measured = await mapPool(
    reading.states.flatMap((entry) => entry.items),
    IMAGE_READ_CONCURRENCY,
    (item) => measureItem(cwd, item, base, head),
  )
  let offset = 0
  const states = reading.states.map((entry) => {
    const items = measured
      .slice(offset, offset + entry.items.length)
      .map((read) => read.item)
    offset += entry.items.length
    return { ...entry, items }
  })
  return {
    reading: { kind: 'read', states },
    unread: measured.flatMap((entry) => entry.unread),
  }
}

type CarriedHead =
  | {
      readonly kind: 'read'
      readonly reading: Exclude<PreviewHeadReading, { reason: 'gh-failed' }>
      readonly servedSinceBuilt?: boolean
    }
  | { readonly kind: 'refused'; readonly reason: TipRefusal | 'gh-failed' }

/** Fetches by sha, so it moves no tracking ref a gate fetching beside it would lock on. */
async function fetchMissing(
  git: GitRunner,
  commits: readonly string[],
): Promise<void> {
  const held = await Promise.all(
    commits.map((commit) => git(['cat-file', '-e', `${commit}^{commit}`])),
  )
  const missing = commits.filter((_, index) => held[index] === undefined)
  if (missing.length > 0) await git(['fetch', '-q', 'origin', ...missing])
}

/**
 * Whether the branch changed a served path since the built head, undefined when
 * a read failed. Across a rebase or a merge only a path the branch wrote counts,
 * so a path the base alone changed never owes a preview.
 */
async function readServedSince(
  root: string,
  filter: ServedFilter,
  base: string | undefined,
  built: string,
  tip: string,
): Promise<boolean | undefined> {
  const git = gitRunner(root)
  await fetchMissing(git, [built, tip])
  const changed = await readChangedPaths(git, built, tip)
  if (changed === undefined) return undefined

  if (changed.isAncestor) {
    const range = ['--min-parents=2', '--count', tip, `^${built}`]
    const merges = (await git(['rev-list', ...range]))?.trim()
    if (merges === undefined) return undefined
    if (merges === '0') {
      const compared = await listComparedPaths(root, built, tip)
      if (compared === undefined) return undefined
      return (
        compared.kind === 'truncated' || servesChange(filter, compared.paths)
      )
    }
  }

  if (base === undefined) return undefined
  const resolved = await resolveTip(base, refReader(root))
  if (resolved.kind === 'refused') return undefined
  await fetchMissing(git, [resolved.tip])
  const own = await readRebasedPaths(git, resolved.tip, built, tip)
  if (own === undefined) return undefined

  // Read past the patch compare, which a clean merge of a shared path can leave equal.
  const bothWrote = changed.paths.filter((path) => own.ownPaths.includes(path))
  const moved = [...own.differingPaths, ...bothWrote]
  // A path git quotes matches no served glob, so it counts as served.
  return (
    moved.some((path) => path.startsWith('"')) ||
    (moved.length > 0 && servesChange(filter, moved))
  )
}

/**
 * Reads the carried preview's built head against the remote tip the way `canon
 * pr preview --check` does, so the two agree. A stale build counts as behind
 * only when a served path changed since, and a cut listing counts as served.
 */
async function readCarriedHead(
  root: string,
  workflow: string,
  filter: ServedFilter,
  branch: string,
  base: string | undefined,
): Promise<CarriedHead> {
  const resolved = await resolveTip(branch, refReader(root))
  if (resolved.kind === 'refused') return resolved
  const reading = await readPreviewHead(ghPreviewRunner(root), {
    workflow,
    branch,
    tip: resolved.tip,
  })
  if (reading.reason === 'gh-failed') {
    return { kind: 'refused', reason: 'gh-failed' }
  }
  if (reading.reason !== 'stale' || reading.built === undefined) {
    return { kind: 'read', reading }
  }
  const servedSinceBuilt = await readServedSince(
    root,
    filter,
    base,
    reading.built,
    reading.tip,
  )
  return servedSinceBuilt === undefined
    ? { kind: 'refused', reason: 'gh-failed' }
    : { kind: 'read', reading, servedSinceBuilt }
}

async function runEvidence(
  number: string | undefined,
  opts: EvidenceOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const isCheck = opts.check ?? false

  intro('canon pr evidence')

  if (
    isCheck &&
    (opts.post === true ||
      opts.preview !== undefined ||
      opts.local !== undefined ||
      opts.checklist !== undefined ||
      opts.reel !== undefined ||
      opts.reelCovers !== undefined ||
      opts.localSkip !== undefined ||
      opts.reelSkip !== undefined)
  ) {
    return refuseWith(
      'check-writes',
      EVIDENCE_REFUSALS['check-writes'],
      emitJson,
      root,
    )
  }

  const passedLinks = opts.reel ?? []
  const passedCovers = opts.reelCovers ?? []
  if (passedCovers.length > 0 && passedCovers.length !== passedLinks.length) {
    return refuseWith(
      'reel-covers-unpaired',
      EVIDENCE_REFUSALS['reel-covers-unpaired'],
      emitJson,
      root,
    )
  }
  if (new Set(passedLinks).size < passedLinks.length) {
    return refuseWith(
      'reel-repeated',
      EVIDENCE_REFUSALS['reel-repeated'],
      emitJson,
      root,
    )
  }
  const passedSkips = readPassedReelSkips(opts.reelSkip ?? [])

  // Read first, so a bad path refuses before any `gh` round trip.
  let suppliedChecklist: string | undefined
  if (typeof opts.checklist === 'string') {
    suppliedChecklist = await readFile(resolve(root, opts.checklist), 'utf8')
      .then((text) => text.trim() || undefined)
      .catch(() => undefined)
    if (suppliedChecklist === undefined) {
      return refuseWith(
        'unreadable-checklist',
        EVIDENCE_REFUSALS['unreadable-checklist'],
        emitJson,
        root,
      )
    }
  }

  const read = await readIdentity(root, number)
  if (read.kind === 'refused') {
    return refusePull(read, emitJson, root)
  }

  const { identity } = read
  if (identity.head === undefined) {
    return refuseWith(
      'no-object-head',
      PULL_REFUSALS['no-object-head'],
      emitJson,
      root,
    )
  }

  if (identity.number === undefined) {
    return refuseWith(
      'gh-failed',
      EVIDENCE_REFUSALS['gh-failed'],
      emitJson,
      root,
    )
  }

  // The check skips the merge base, so its failure cannot hold a draft lift.
  const [pullFiles, base, keepsCaptures, headTables] = await Promise.all([
    listPullFiles(root, identity.number),
    isCheck ? undefined : readPullMergeBase(root, identity.base, identity.head),
    readBaseKeepsCaptures(root, identity.base),
    readHeadTables(root, identity.head),
  ])
  if (pullFiles === undefined) {
    return refuseWith(
      'unreadable-changes',
      EVIDENCE_REFUSALS['unreadable-changes'],
      emitJson,
      root,
    )
  }

  // The lift reads the check's stdout alone, so a warning there is lost and the checkout's classes could owe too few reels.
  if (headTables.kind === 'failed' && isCheck) {
    logWarn(`${headTables.message}, so the check cannot judge the head.`)
    return refuseWith(
      'gh-failed',
      EVIDENCE_REFUSALS['gh-failed'],
      emitJson,
      root,
    )
  }
  if (headTables.kind === 'failed') {
    logWarn(
      `${headTables.message}, so the painted globs and device classes come from this checkout and may be stale, and any no-address key is ignored.`,
    )
  }
  const tables =
    headTables.kind === 'read'
      ? headTables.tables
      : judgedTables(diskFiles(root))

  const grouped = await groupEvidence(
    [...pullFiles.present.keys()],
    async (path) => pullFiles.present.get(path) === false,
    pullFiles.renamedFrom,
  )
  const painted = paintedPatternsOf(tables.painted)
  const deviceClasses = supportedClassesOf(
    tables.deviceClasses,
    [...pullFiles.present.keys()].filter((path) => isPainted(path, painted)),
  )
  // A stale checkout could turn a review off, so only the head's own key counts.
  const noAddress: NoAddressRead =
    headTables.kind === 'read' ? headTables.tables.noAddress : { ok: true }
  if (!noAddress.ok) {
    logWarn(`${noAddress.message} Every box still counts as drivable.`)
  }
  const undrivable = noAddress.ok ? noAddress.reason : undefined
  if (undrivable !== undefined) {
    logWarn(
      `The project declares no address (${undrivable}), so no UI review is owed and a person runs each box.`,
    )
  }
  const undrivableField = undrivable !== undefined && { undrivable }
  const uncaptured = readUncaptured(
    [...pullFiles.present.keys()],
    painted,
    keepsCaptures,
  )

  let existingCases = 0
  let commentId: number | undefined
  let carriedChecklist: string | undefined
  // Refused ahead of no-evidence, since without it no comment or preview is known.
  const comments = await listComments(root, String(identity.number))
  if (comments === undefined) {
    return refuseWith(
      'gh-failed',
      EVIDENCE_REFUSALS['gh-failed'],
      emitJson,
      root,
    )
  }
  commentId = findEvidenceCommentId(comments)
  existingCases = findEvidenceCaseCount(comments)
  const previewCommentId = findPreviewCommentId(comments)
  const { preview: carriedPreview, local: carriedLocal } =
    findPostedLinks(comments)
  // A dropped checklist is not carried, yet the comment holding it still counts.
  const postedChecklist = findEvidenceChecklist(comments)
  carriedChecklist = opts.checklist === false ? undefined : postedChecklist
  const carriedReels = findEvidenceReels(comments)

  // What the comment already shows, kept apart from this call's flags.
  const carried = {
    ...(carriedPreview !== undefined && { preview: carriedPreview }),
    ...(carriedLocal !== undefined && { local: carriedLocal }),
    ...(previewCommentId !== undefined && { previewCommentId }),
    ...(carriedReels.length > 0 && {
      reel: carriedReels[0],
      reels: carriedReels,
    }),
    ...(carriedChecklist !== undefined &&
      checklistFields(carriedChecklist, undrivable)),
  }

  // An unserved change makes a carried hosted link show none of it.
  const deploy = findDeployWorkflow(await readWorkflows(root))
  const deployServesChange =
    deploy.kind === 'found' &&
    servesChange(deploy.filter, everyChangedPath(pullFiles))
  const isUnserved = deploy.kind === 'found' && !deployServesChange

  // Never owed, since no ship chain step can take a capture a skip left out.
  const uncapturedField = uncaptured !== undefined && { uncaptured }
  const warnUncaptured = (reelCovers = false): void => {
    if (reelCovers) return
    if (uncaptured === undefined || uncaptured.length === 0) return
    logWarn(
      `${plural(uncaptured.length, 'painted path')} changed with no evidence capture: ${uncaptured.join(', ')}`,
    )
  }

  if (isCheck) {
    const carriedHead =
      carriedPreview !== undefined &&
      deploy.kind === 'found' &&
      deployServesChange
        ? await readCarriedHead(
            root,
            deploy.path,
            deploy.filter,
            identity.branch,
            identity.base,
          )
        : undefined
    if (carriedHead?.kind === 'refused') {
      return refuseWith(
        carriedHead.reason,
        carriedHead.reason === 'gh-failed'
          ? UNREAD_PREVIEW_HEAD
          : PULL_REFUSALS[carriedHead.reason],
        emitJson,
        root,
      )
    }
    const owed = readOwed({
      hasEvidenceChange: grouped.kind === 'read',
      hasMarkedComment: hasMarkedEvidenceComment(comments),
      carriedPreview: carriedPreview !== undefined,
      deployServesChange,
      ...(carriedHead !== undefined && {
        previewHead: carriedHead.reading.reason,
        servedSinceBuilt: carriedHead.servedSinceBuilt,
      }),
    })
    logStep(owed.length === 0 ? 'Settled' : 'Owed')
    logInfo(
      owed.length === 0
        ? 'Nothing the ship chain posts after the pull request is missing.'
        : `missing ${owed.join(', ')}`,
    )
    if (carriedHead !== undefined) {
      const { built, tip } = carriedHead.reading
      logInfo(
        `preview ${carriedHead.reading.reason}: built ${built?.slice(0, SHORT_SHA_LENGTH) ?? 'nothing'}, tip ${tip.slice(0, SHORT_SHA_LENGTH)}`,
      )
    }
    warnUncaptured()
    outro()
    if (emitJson) {
      // Carried verbatim, since the lift settles a reel-less checklist on it.
      const { reel: reelSkip, reelByWidth } = findEvidenceSkips(comments)
      const reelSkips = [...(reelByWidth ?? new Map<number, string>())]
        .sort(([a], [b]) => a - b)
        .map(([width, skip]) => ({ width, skip }))
      process.stdout.write(
        `${JSON.stringify({
          root,
          number: identity.number,
          reason: owed.length === 0 ? 'settled' : 'owed',
          owed,
          deviceClasses,
          ...uncapturedField,
          ...undrivableField,
          ...(reelSkip !== undefined && { reelSkip }),
          ...(reelSkips.length > 0 && { reelSkips }),
          ...(commentId !== undefined && { commentId }),
          ...(carriedHead !== undefined && {
            previewHead: {
              ...carriedHead.reading,
              ...(carriedHead.servedSinceBuilt !== undefined && {
                servedSinceBuilt: carriedHead.servedSinceBuilt,
              }),
            },
          }),
          ...carried,
        })}\n`,
      )
    }
    return 0
  }

  if (base === undefined) {
    return refuseWith('no-base', EVIDENCE_REFUSALS['no-base'], emitJson, root)
  }

  // A local address alone never opens a comment.
  const hasChecklist =
    suppliedChecklist !== undefined || postedChecklist !== undefined
  const hasUncaptured = uncaptured !== undefined && uncaptured.length > 0
  if (
    grouped.kind === 'refused' &&
    opts.preview === undefined &&
    passedLinks.length === 0 &&
    !hasChecklist &&
    !hasUncaptured
  ) {
    logStep('Skipped')
    logInfo(
      'No changed path carries an evidence/ segment, so there is nothing to post.',
    )
    warnUncaptured()
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          ...(identity.number !== undefined && { number: identity.number }),
          reason: 'no-evidence',
          ...uncapturedField,
          ...undrivableField,
          ...carried,
        })}\n`,
      )
    }
    return 0
  }

  const repo = await readRepoName(root)
  if (repo === undefined) {
    return refuseWith(
      'gh-failed',
      EVIDENCE_REFUSALS['gh-failed'],
      emitJson,
      root,
    )
  }

  const preview = opts.preview ?? (isUnserved ? undefined : carriedPreview)
  // The check owns the verdict, so a failed listing drops the segment, not the post.
  const built =
    preview !== undefined && deploy.kind === 'found' && deployServesChange
      ? await readPreviewHead(ghPreviewRunner(root), {
          workflow: deploy.path,
          branch: identity.branch,
          tip: identity.head,
        })
      : undefined
  if (built?.reason === 'gh-failed') {
    logWarn(
      'gh could not list the deploy runs, so the Preview comment names no built commit',
    )
  }
  const previewBuilt =
    built === undefined || built.reason === 'gh-failed'
      ? undefined
      : built.built
  // A carried local line names no head, so a passed skip drops it.
  const local =
    opts.local ?? (opts.localSkip === undefined ? carriedLocal : undefined)
  const reels = nextEvidenceReels(
    passedLinks.map((link, index) => {
      const covers = passedCovers[index]
      return covers === undefined ? { link } : { link, covers }
    }),
    identity.head,
    comments,
  )
  // Covered exactly when `canon pr lift` would carry the reel to the head.
  const renderHead = identity.head
  const baseRef =
    identity.base === undefined ? undefined : `origin/${identity.base}`
  const git = gitRunner(root)
  const carries = await Promise.all(
    reels.map((reel) =>
      readReelCarry(
        {
          readChanged: (from, to) => readChangedPaths(git, from, to),
          readRebased: (from, to) =>
            baseRef === undefined
              ? Promise.resolve(undefined)
              : readRebasedPaths(git, baseRef, from, to),
          readUnmerged: (from, to) =>
            baseRef === undefined
              ? Promise.resolve(undefined)
              : readUnmergedCommits(git, baseRef, from, to),
        },
        painted,
        reel.head,
        renderHead,
      ),
    ),
  )
  const coveredWidths = new Set(
    reels
      .filter((_, index) =>
        ['covered', 'carried'].includes(carries[index]?.kind ?? ''),
      )
      .map((reel) => reel.width),
  )
  const reelCovers = coveredWidths.size > 0
  const carriedSkips = findEvidenceSkips(comments)
  const skips = {
    ...(local === undefined && {
      local: opts.localSkip ?? carriedSkips.local,
    }),
    reel: passedSkips.every ?? carriedSkips.reel,
    reelByWidth: new Map([
      ...(carriedSkips.reelByWidth ?? []),
      ...passedSkips.byWidth,
    ]),
  }
  const unsettled =
    suppliedChecklist !== undefined && carriedChecklist !== undefined
      ? carryTicks(suppliedChecklist, carriedChecklist)
      : (suppliedChecklist ?? carriedChecklist)
  const checklist =
    unsettled === undefined
      ? undefined
      : settleChecklist(unsettled, identity.head, findEvidenceHead(comments))
  const sized = await withImageReads(root, grouped, base, identity.head)
  const states = sized.reading.kind === 'read' ? sized.reading.states : []
  const body = renderEvidenceBody(
    states,
    repo,
    base,
    identity.head,
    checklist,
    reels,
    skips,
    uncaptured,
    coveredWidths,
    deviceClasses,
    undrivable,
  )

  const previewBody = renderPreviewBody(
    {
      ...(preview !== undefined && { preview }),
      ...(local !== undefined && { local }),
    },
    repo,
    previewBuilt,
  )

  const caseCount = states.reduce((n, s) => n + s.items.length, 0)

  // An empty render cannot tell a removal from a short read, so it replaces nothing.
  if (caseCount === 0 && existingCases > 0) {
    logStep('Refused')
    logWarn(EVIDENCE_REFUSALS['would-empty'])
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          number: identity.number,
          reason: 'would-empty',
          message: EVIDENCE_REFUSALS['would-empty'],
          ...(commentId !== undefined && { commentId }),
          ...carried,
        })}\n`,
      )
    }
    return 1
  }

  const writes = opts.post
    ? evidenceWrites({
        body,
        ...(previewBody !== undefined && { previewBody }),
        ...(commentId !== undefined && { commentId }),
        ...(previewCommentId !== undefined && { previewCommentId }),
      })
    : undefined
  // Ahead of the UI pass reset below, so a refused scan leaves the page untouched.
  const refusal = writes && (await scanWrites(root, writes))
  if (refusal !== undefined) {
    return refuseWith('scan-failed', refusal.message, emitJson, root, {
      number: identity.number,
      ...refusal.hits,
    })
  }

  // Only a UI pass line stamped at an earlier head is unchecked, since each edit reruns the gate.
  const priorBody = identity.body ?? ''
  const stampedHead = readUiPassHead(priorBody)
  let uiPass: 'reset' | 'reset-refused' | undefined
  if (stampedHead !== undefined && !identity.head.startsWith(stampedHead)) {
    const reset = writeUiPassLine(priorBody, {
      kind: 'reset',
      head: identity.head,
    })
    uiPass = (await patchPullBody(root, identity.number, reset))
      ? 'reset'
      : 'reset-refused'
  }

  logStep('Scope')
  logInfo(
    `${plural(caseCount, 'case')} across ${plural(states.length, 'state')}`,
  )
  if (uiPass === 'reset') logInfo('UI pass line reset to the new head')
  if (uiPass === 'reset-refused') {
    logWarn('gh could not edit the body, so its UI pass line names an old head')
  }
  if (sized.unread.length > 0) {
    logWarn(
      `width unread for ${plural(sized.unread.length, 'image')}, rendered at 1000: ${sized.unread.join(', ')}`,
    )
  }
  if (preview !== undefined) logInfo(`preview ${preview}`)
  if (local !== undefined) logInfo(`local preview ${local}`)
  for (const reel of reels) {
    logInfo(
      reel.head === identity.head
        ? `${reel.width} reel posted`
        : `${reel.width} reel kept, filmed at ${reel.head.slice(0, 7)}`,
    )
  }
  if (checklist !== undefined) {
    logInfo(
      suppliedChecklist === undefined
        ? 'checklist carried forward from the marked comment'
        : 'checklist folded in below the comparison',
    )
  }
  warnUncaptured(reelCovers)

  const pull = identity.number
  const sent =
    writes &&
    (await sendEvidence(writes, (write) => sendOne(root, pull, write)))
  if (sent !== undefined) {
    logSent(sent)
    if (Object.keys(sent.failed).length > 0) {
      return refuseWith(
        'post-failed',
        EVIDENCE_REFUSALS['post-failed'],
        emitJson,
        root,
        { number: pull, ...(uiPass !== undefined && { uiPass }), ...sent },
      )
    }
  }

  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        ...(identity.number !== undefined && { number: identity.number }),
        reason: 'ok',
        base,
        head: identity.head,
        body,
        ...(previewBody !== undefined && { previewBody }),
        states,
        ...(sized.unread.length > 0 && { widthUnread: sized.unread }),
        ...(uiPass !== undefined && { uiPass }),
        ...uncapturedField,
        ...undrivableField,
        ...(commentId !== undefined && { commentId }),
        ...carried,
        ...(sent !== undefined && { posted: sent.posted }),
      })}\n`,
    )
  }

  return 0
}

/** Scans every text about to be sent, answering only when one holds a hit. */
async function scanWrites(
  root: string,
  writes: readonly EvidenceWrite[],
): Promise<
  | { readonly message: string; readonly hits: ReturnType<typeof hitsOf> }
  | undefined
> {
  const text = writes
    .flatMap((write) => (write.action === 'delete' ? [] : [write.body]))
    .join('\n\n')
  const input = { title: '', body: text, headRefName: '' }
  const releases = await readReleaseTags(root, input)
  const scan = scanBody(input, releases.tags)
  if (scan.isPublishable) return undefined

  const { phaseLabels, boardReferences, sessionLinks } = scan.labels
  for (const hit of [...phaseLabels, ...boardReferences, ...sessionLinks]) {
    logWarn(hit)
  }
  // Quoted rather than numbered, since the caller never sees the rendered text.
  const lines = text.split('\n')
  for (const { line, term } of scan.bans) {
    logWarn(`${term}: ${lines[line - 1]?.trim() ?? ''}`)
  }
  const advice = rewordAdvice(scan.labels, releases.isUnread)
  return {
    message: [EVIDENCE_REFUSALS['scan-failed'], advice]
      .filter((part) => part !== undefined)
      .join(' '),
    hits: hitsOf(scan),
  }
}

/** One comment write on the pull request, over REST. */
function sendOne(root: string, number: number, write: EvidenceWrite) {
  const comments = 'repos/{owner}/{repo}/issues'
  switch (write.action) {
    case 'create':
      return sendGh(root, 'POST', `${comments}/${number}/comments`, {
        body: write.body,
      })
    case 'edit':
      return sendGh(root, 'PATCH', `${comments}/comments/${write.id}`, {
        body: write.body,
      })
    case 'delete':
      return deleteGh(root, `${comments}/comments/${write.id}`)
  }
}

/** Says what happened to each comment, and which one did not land. */
function logSent({ posted, failed }: SentEvidence): void {
  for (const [comment, { action, id, url }] of Object.entries(posted)) {
    logInfo(`${comment} comment, ${action}: ${url ?? id}`)
  }
  for (const [comment, { action, detail, mayHaveLanded }] of Object.entries(
    failed,
  )) {
    logWarn(
      `${comment} comment, ${action} ${mayHaveLanded ? 'got no answer and may have landed' : 'refused'}: ${detail}`,
    )
  }
}

/** Commander's collector for a flag that repeats, keeping every value in the order passed. */
function collect(value: string, previous: readonly string[] = []): string[] {
  return [...previous, value]
}

/** A `--reel-skip` written `<width>=<reason>` names one width, and any other names every width. */
const WIDTH_SKIP = /^([1-9]\d*)=(.*)$/s

/** The passed reel skips split by width, the last one passed winning for each width and for the line naming every width. */
function readPassedReelSkips(values: readonly string[]): {
  every?: string
  byWidth: Map<number, string>
} {
  let every: string | undefined
  const byWidth = new Map<number, string>()
  for (const value of values) {
    const match = WIDTH_SKIP.exec(value)
    if (match?.[1] === undefined || match[2] === undefined) every = value
    else byWidth.set(Number(match[1]), match[2])
  }
  return every === undefined ? { byWidth } : { every, byWidth }
}

/** The record fields a checklist carries, with `drivable` counting the boxes a driver can run. */
function checklistFields(
  checklist: string,
  undrivable: string | undefined,
): {
  checklist: string
  boxes: ChecklistBox[]
  drivable: number
} {
  const boxes = readChecklistBoxes(checklist)
  return { checklist, boxes, drivable: countDrivable(boxes, undrivable) }
}
