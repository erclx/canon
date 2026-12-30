import type { Command } from 'commander'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import { scanPhaseLabels } from '@/labels/phase'
import { readReleaseTags, rewordAdvice } from '@/labels/release-tags'
import {
  carryMarkerLines,
  type MarkerLine,
  placeReelBlock,
  renderReelBlock,
} from '@/pr/body'
import { findEvidenceComment, findEvidenceReels } from '@/pr/evidence'
import {
  listComments,
  patchPullBody,
  type ReadOptions,
  readIdentity,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'

interface BodyOptions extends ReadOptions {
  readonly file?: string
  readonly reel?: boolean
}

type BodyReason =
  | 'bad-mode'
  | 'gh-failed'
  | 'file-missing'
  | 'marker-edited'
  | 'scan-failed'
  | 'patch-refused'

const BODY_REFUSALS: Record<BodyReason, string> = {
  'bad-mode':
    'Pass exactly one of --file, which sends a body, and --reel, which writes the reel block alone.',
  'gh-failed':
    'gh could not list the comments on this pull request, so no reel could be read.',
  'file-missing':
    '--file names no readable file, so there is no body to send. Write the body to a file first.',
  'marker-edited':
    'The file changes a part the live body carries, or adds a UI pass line or a reel block, which only `canon pr tick` and `canon pr body --reel` write. Nothing was sent. Drop the part from the file and the verb carries the live one in.',
  'scan-failed':
    'The composed body carries a phase label, a board identifier, or a session link, which no hook scans on a body edit. Nothing was sent. Delete each hit from the file and run the verb again.',
  'patch-refused':
    'gh could not edit the pull request body, so the remote body is unchanged. Run the verb again to retry.',
}

export function registerBody(pr: Command): void {
  pr.command('body')
    .description(
      "Replace a pull request body from a file, carrying the toolkit's own parts from the live body, or place the newest reel in it",
    )
    .argument('<number>', 'Pull request to edit')
    .helpOption('-h, --help', 'Show this help message')
    .option('--file <path>', 'The body to send, as markdown')
    .option(
      '--reel',
      'Write the reel the evidence comment names into the live body, and nothing else',
    )
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Takes exactly one of --file and --reel.',
        '',
        '--file sends the file as the new body, so a skill never hand-copies a',
        'part another verb or a hook owns. Three are owned: the UI pass line',
        '`canon pr tick` keeps in ## Testing, the `Fan-in members:` line the',
        'post-merge hook reads, and the reel block --reel writes. A file that',
        'drops one gets the live one carried in, the UI pass line where a tick',
        'puts it, the member line at the end of the section that holds it live,',
        'and the reel block first under ## Outcome. A file that changes one is',
        'refused, as is one adding a UI pass line or a reel block.',
        '',
        '--reel reads the marked evidence comment and writes the block between',
        'the pr-reel markers alone: the widest reel playing, any other folded',
        'under its width, and a link to that comment. A block already there is',
        'replaced where it stands. Otherwise it goes first under ## Outcome, a',
        'section made after ## Summary when absent. Run it after posting the',
        'evidence, since a newer reel reaches the description only this way.',
        '',
        'A body from --file is scanned for phase labels, board identifiers, and',
        'session links before it is sent, since no hook scans a body edit.',
        'A version such as v1.2.3 passes when the repository has a tag of that',
        'exact name. Every refusal sends nothing.',
        '',
        'Read `reason` on the JSON record:',
        '  patched        the body was sent, with `carried` naming the parts',
        '                 the live body supplied',
        '  unchanged      the composed body matches the live one, nothing sent',
        '  no-reel        --reel found no reel on the evidence comment, or no',
        '                 such comment, nothing sent',
        '  marker-edited  the file changes an owned part, with `markers`',
        '  scan-failed    the scan found a hit, with `hits`',
        '  file-missing   --file names no readable file',
        '  patch-refused  gh could not edit the body',
        '  no-pull        no pull request carries the number',
        '  bad-input      the number is not a positive whole number',
        '  bad-mode       neither or both of --file and --reel were passed',
        '  gh-failed      the pull request or its comments could not be read',
        '',
        'Exit codes:',
        '  0  the body was sent or already matched, or there is no reel to place',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr body 1341 --file .canon/tmp/pr/body.md --json',
        '  canon pr body 1341 --reel --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: BodyOptions) => {
      process.exitCode = await runBody(number, opts)
    })
}

type Composed =
  | {
      readonly kind: 'composed'
      readonly body: string
      readonly carried: readonly MarkerLine[]
      /** What the body came from, for the line a person reads. */
      readonly source: string
    }
  | { readonly kind: 'no-reel' }
  | {
      readonly kind: 'refused'
      readonly reason: BodyReason
      readonly extra?: Record<string, unknown>
      /** How to fix the text, said after the reason. */
      readonly advice?: string
    }

/** The file with the live owned parts carried in, refused when it changes one or fails the scan. */
async function composeFromFile(
  root: string,
  live: string,
  file: string,
  path: string,
  branch: string,
): Promise<Composed> {
  const carry = carryMarkerLines(live, file)
  if (carry.kind === 'refused') {
    const { reason, markers } = carry
    return { kind: 'refused', reason, extra: { markers } }
  }
  const text = { title: '', body: carry.body, headRefName: branch }
  const releases = await readReleaseTags(root, text)
  const scan = scanPhaseLabels(text, releases.tags)
  const hits = [
    ...scan.phaseLabels,
    ...scan.boardReferences,
    ...scan.sessionLinks,
  ]
  return hits.length > 0
    ? {
        kind: 'refused',
        reason: 'scan-failed',
        extra: { hits },
        advice: rewordAdvice(scan, releases.isUnread),
      }
    : { ...carry, source: path }
}

/**
 * The live body with the reel block off the marked evidence comment, which stays
 * the one record of the reel. No scan runs, since every other line is live already.
 */
async function composeReel(
  root: string,
  number: number,
  live: string,
): Promise<Composed> {
  const comments = await listComments(root, String(number))
  if (comments === undefined) return { kind: 'refused', reason: 'gh-failed' }
  const url = findEvidenceComment(comments)?.url
  const reels = findEvidenceReels(comments)
  if (url === undefined || reels.length === 0) return { kind: 'no-reel' }
  return {
    kind: 'composed',
    body: placeReelBlock(live, renderReelBlock(reels, url)),
    carried: [],
    source: 'the reel on the evidence comment',
  }
}

/**
 * Sends a body file with the live owned parts carried in, or the live body with
 * its reel replaced. Every check runs ahead of the one PATCH, so a refusal
 * leaves the remote body as it was.
 */
async function runBody(number: string, opts: BodyOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const isReel = opts.reel ?? false

  intro('canon pr body')

  const refuseBody = (
    reason: BodyReason,
    extra: Record<string, unknown> = {},
    advice?: string,
  ): number =>
    refuseWith(
      reason,
      advice === undefined
        ? BODY_REFUSALS[reason]
        : `${BODY_REFUSALS[reason]} ${advice}`,
      emitJson,
      root,
      extra,
    )

  if (isReel === (opts.file !== undefined)) return refuseBody('bad-mode')

  let file = ''
  if (opts.file !== undefined) {
    try {
      file = readFileSync(resolve(opts.file), 'utf8').replaceAll('\r\n', '\n')
    } catch {
      return refuseBody('file-missing', { file: opts.file })
    }
  }

  const read = await readIdentity(root, number)
  if (read.kind === 'refused') return refusePull(read, emitJson, root)
  const { identity } = read
  // GitHub can hand back a body with CRLF endings a web edit wrote.
  const live = (identity.body ?? '').replaceAll('\r\n', '\n')
  const pullNumber = identity.number ?? Number(number)

  const composed =
    opts.file === undefined
      ? await composeReel(root, pullNumber, live)
      : await composeFromFile(root, live, file, opts.file, identity.branch)
  if (composed.kind === 'refused') {
    return refuseBody(composed.reason, composed.extra, composed.advice)
  }

  const report = (
    reason: 'patched' | 'unchanged' | 'no-reel',
    title: string,
    detail: string,
    carried: readonly MarkerLine[] = [],
  ): number => {
    logStep(title)
    logInfo(`#${pullNumber} ${detail}`)
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ root, number: pullNumber, reason, carried })}\n`,
      )
    }
    return 0
  }

  if (composed.kind === 'no-reel') {
    return report('no-reel', 'Skipped', 'evidence names no reel to place')
  }
  const { body, carried, source } = composed
  const detail =
    carried.length === 0
      ? `body from ${source}`
      : `body from ${source}, carrying ${carried.join(', ')}`

  if (body.trimEnd() === live.trimEnd()) {
    return report('unchanged', 'Unchanged', detail, carried)
  }
  if (!(await patchPullBody(root, pullNumber, body))) {
    return refuseBody('patch-refused')
  }
  return report('patched', 'Patched', detail, carried)
}
