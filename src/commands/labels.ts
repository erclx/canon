import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { $ } from 'bun'
import type { Command } from 'commander'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { diffLabels, type ReplacedLabel } from '@/labels/apply'
import { type LabelAuditRefusal, auditLabels } from '@/labels/audit'
import { scanBody } from '@/labels/body-scan'
import { checkClosing } from '@/labels/closing'
import { bodyDensity, isFenceKind, POST_HEADINGS } from '@/labels/density'
import { resolveScanInput } from '@/labels/event'
import { checkTitleFormat, type TitleFormatIssue } from '@/labels/format'
import {
  type ChangedFile,
  gradeRisk,
  gradeSize,
  isHigherRisk,
  parseRiskLevel,
  presentRisk,
  RISK_LABELS,
  type RiskLevel,
  SIZE_LABELS,
  type SizeLevel,
} from '@/labels/grade'
import { type LabelMap, MAP_REL, readLabelMap } from '@/labels/map'
import {
  checkMeasuredResults,
  checkMeasurement,
  pendingMeasurements,
} from '@/labels/measurement'
import { isReleasePullRequest } from '@/labels/phase'
import { readReleaseTags, rewordAdvice } from '@/labels/release-tags'
import { readReleaseType, type ReleaseTypeSkip } from '@/labels/release-type'
import { checkSections } from '@/labels/sections'
import {
  colorFor,
  driftedLabels,
  gradedLabels,
  missingLabels,
} from '@/labels/sync'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'

interface AuditOptions {
  readonly base?: string
  readonly root?: string
  readonly json?: boolean
}

interface AuditRunOptions extends AuditOptions {
  readonly all?: boolean
}

interface ApplyOptions extends AuditOptions {
  readonly check?: boolean
  readonly risk?: string
}

type ApplyRefusal =
  | 'bad-number'
  | 'bad-risk'
  | 'no-branch'
  | 'gh-failed'
  | 'head-mismatch'

interface RaiseOptions {
  readonly root?: string
  readonly json?: boolean
}

type RaiseRefusal =
  | 'bad-number'
  | 'bad-risk'
  | 'risk-off'
  | 'not-open'
  | 'gh-failed'
  | 'would-lower'
  | 'missing-on-remote'
  | 'write-failed'

interface SyncOptions {
  readonly root?: string
  readonly check?: boolean
  readonly json?: boolean
}

const GH_TIMEOUT_MS = 30_000

/** The most files GitHub lists for a pull request, past which the rest are unseen. */
const LISTING_LIMIT = 3000

const PULL_NUMBER = /^[1-9][0-9]*$/

interface ScanOptions {
  readonly event?: string
  readonly title?: string
  readonly body?: string
  readonly bodyFile?: string
  readonly head?: string
  readonly closes?: string
  readonly plan?: string
  readonly json?: boolean
}

/** What a reader does about each way `checkTitleFormat` graded a title as broken. */
const TITLE_FORMAT_MESSAGES: Record<TitleFormatIssue, string> = {
  structure: 'does not match <type>(<scope>)[!]: <subject>',
  'casing-type': 'the type is not lowercase',
  'casing-scope': 'the scope is not lowercase',
  'casing-subject': 'the first word of the subject is not lowercase',
  length: 'is over 72 characters',
}

/** Why the scan read no type against the changed files, each a missing input. */
const RELEASE_TYPE_SKIPS: Record<ReleaseTypeSkip, string> = {
  'no-title': 'the scan carries no title, so there is no type to read',
  release: 'a release-please pull request carries its own fixed type',
  'no-pull-request':
    'no --head or --event names the pull request, so its changed files are unread',
  'other-branch':
    'the checkout is not on the --head branch, so its changed files are not the pull request',
  'no-base':
    'no trunk resolves from this checkout, so the changed files are unread',
  'unreadable-changes':
    'git could not list what this branch changed, so the set is unknown',
}

/** What a reader does about each way the audit produced no reading. */
const REFUSALS: Record<LabelAuditRefusal | 'all-with-range', string> = {
  'all-with-range':
    '--all reads every file, so it takes neither --base nor a path. Drop one or the other.',
  // An answer rather than a fault. A project declaring no map is labelled
  // silently by design, so a refusal reading as a break would make the map
  // mandatory for every target.
  'no-map': `No ${MAP_REL} here, so this project labels nothing and declares no surfaces to cover.`,
  'unreadable-map': `${MAP_REL} is not valid TOML or holds a malformed row or table, so no row could be read. Every key: canon docs config`,
  'no-domains': `${MAP_REL} carries no usable row under [domains], so every path would read as uncovered.`,
  'no-base': 'No base resolves against the trunk. Fetch origin or pass --base.',
  'bad-base':
    'The ref passed to --base resolves to no commit here. Pass one this tree carries.',
  'unreadable-changes':
    'git could not list what this branch changed, so the set is unknown.',
  'unreadable-tree':
    'git could not list the files here, so which rows reach them is unknown.',
}

const APPLY_REFUSALS: Record<ApplyRefusal, string> = {
  'bad-number': 'The pull request number must be a positive whole number.',
  'bad-risk': '--risk takes low, medium, or high.',
  'no-branch':
    'This checkout is on no branch, so there is no head to bind the pull request to.',
  'gh-failed':
    'gh could not read the pull request or the labels, so nothing was written.',
  'head-mismatch':
    'That pull request is not open on the current branch. Nothing was written to it.',
}

const RAISE_REFUSALS: Record<RaiseRefusal, string> = {
  'bad-number': 'The pull request number must be a positive whole number.',
  'bad-risk': 'The level must be medium or high.',
  'risk-off': `${MAP_REL} declares no [risk] table, so this project labels no risk.`,
  'not-open': 'That pull request is not open, so nothing was written to it.',
  'gh-failed':
    'gh could not read the pull request or the labels, so nothing was written.',
  'would-lower': 'The pull request already carries a higher risk.',
  'missing-on-remote':
    'The remote lacks that label, so nothing was written. Create it with: canon labels sync',
  'write-failed': 'gh could not add the label, so the old one stays.',
}

export function register(program: Command): void {
  const labels = program
    .command('labels')
    .description('Resolve a changed set against the pull request label map')
    .helpOption('-h, --help', 'Show this help message')

  labels
    .command('audit')
    .description(
      'Report the labels a changed set earns and the paths no row reaches',
    )
    .argument(
      '[paths...]',
      'Changed set to read, defaulting to the branch range',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--base <ref>', 'Far side of the range, defaulting to the trunk')
    .option(
      '--all',
      'Read every file rather than a changed set, and name each unused prefix',
    )
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        `Reads ${MAP_REL} and matches it prefix-anchored, which is the rule the`,
        "map's own census was measured against. It reports and never gates,",
        'because whether an uncovered surface deserves a label is a judgment.',
        '',
        'What it separates:',
        '  uncovered  a surface no row reaches, which is a gap wanting a row',
        '  declined   a path a [declined] row names, which is a decision already taken',
        '  unused     a prefix of any table that reaches no file, [risk] included,',
        '             which only --all reads',
        '',
        '--all reads tracked files and untracked ones git does not ignore. Its',
        'record carries files, a count, in place of changed, and adds unused.',
        '',
        'Exit codes:',
        '  0  every path read is labelled or declined, and no prefix is unused',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  at least one path is reached by no row, or one prefix is unused',
        '',
        'Reasons:',
        '  no-map  the project declares no label map, so it labels nothing. An',
        '          expected absence for `canon audits run`, not a fault',
        '  all-with-range  --all was passed beside --base or a path',
        '  unreadable-tree  git could not list the files --all reads',
        '',
        'Examples:',
        '  canon labels audit',
        '  canon labels audit --json',
        '  canon labels audit --base origin/main',
        '  canon labels audit src/cli.ts docs/index.md --json',
        '  canon labels audit --all --json',
        '',
      ].join('\n'),
    )
    .action(async (paths: string[], opts: AuditRunOptions) => {
      process.exitCode = await runAudit(paths, opts)
    })

  labels
    .command('apply')
    .description(
      'Add the labels this branch earns to its open pull request, replacing only an older size or risk label',
    )
    .argument('<number>', "This branch's open pull request")
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--base <ref>',
      "Read the git range back to this ref instead of the pull request's files",
    )
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option(
      '--risk <level>',
      'Risk the plan or the builder names, as low, medium, or high',
    )
    .option('--check', 'Report the labels owed and write nothing')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        "Resolves the earned set from the pull request's own files listing, or",
        'from the git range when --base is passed, binds to the pull request only',
        'when its head is the current branch and it is open, and adds each earned',
        'label the pull request lacks over REST.',
        '',
        'It never removes a domain label or one the map does not name, so those a',
        'person applied by hand stay. A label the remote does not carry is reported',
        'under missingOnRemote and skipped, never created. A project declaring no',
        'map earns nothing and exits 0.',
        '',
        `Two graded labels are added when ${MAP_REL} declares their table:`,
        '  [size]  size: S, size: M, or size: L from the changed lines, tests and',
        '          declined paths left out. Each run replaces the size label, one',
        '          set by hand included. --base reads no line counts, so it leaves',
        '          the size as it is',
        '  [risk]  risk: low, risk: medium, or risk: high, being the highest of',
        '          --risk, the level already on the pull request, and high for a',
        '          path the table lists. It is never lowered, and none is added',
        '          when nothing names one',
        '',
        'Record: number, earned, size, risk, present, added, removed, stale, owed,',
        '        missingOnRemote, uncovered. size and risk are null when not graded,',
        '        and stale names each replaced label still on the pull request',
        '',
        'Exit codes:',
        '  0  nothing is owed after the run',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  labels are still owed or stale, being any under --check, or a label',
        '     the remote lacks or a failed write otherwise',
        '',
        'Reasons:',
        '  head-mismatch  the pull request is not open on the current branch, under',
        '                 --check as well',
        '  gh-failed      the files listing or the labels could not be read, and the',
        '                 run does not fall back to git',
        '',
        'Examples:',
        '  canon labels apply 123 --json',
        '  canon labels apply 123 --risk medium --json',
        '  canon labels apply 123 --check',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: ApplyOptions) => {
      process.exitCode = await runApply(number, opts)
    })

  labels
    .command('raise')
    .description('Raise the risk label on an open pull request, never lower it')
    .argument('<number>', 'Open pull request, on any branch')
    .argument('<level>', 'medium or high')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'For a reviewer who finds a change riskier than its label. It adds',
        'risk: medium or risk: high and takes the lower one off, and a later',
        '`canon labels apply` keeps the raise. The families are risk: low,',
        'risk: medium, risk: high, and size: S, size: M, size: L, which',
        '`canon labels apply` sets and this verb never touches.',
        '',
        'Asking for the level already there changes nothing and exits 0. To lower',
        'a risk, take the label off by hand.',
        '',
        'Record: number, risk, previous, added, removed, stale',
        '',
        'Exit codes:',
        '  0  the pull request carries the level asked for, alone',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  the level is on, and a lower label could not be taken off',
        '',
        'Reasons:',
        '  risk-off           the map declares no [risk] table',
        '  would-lower        a higher level is on, named under current',
        '  missing-on-remote  the label does not exist yet, so run',
        '                     canon labels sync',
        '',
        'Examples:',
        '  canon labels raise 123 high',
        '  canon labels raise 123 medium --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, level: string, opts: RaiseOptions) => {
      process.exitCode = await runRaise(number, level, opts)
    })

  labels
    .command('sync')
    .description(
      'Create on the remote each label the map names that it lacks, never editing or deleting one',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--check', 'Report the labels missing and write nothing')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        `Reads the label names under [domains] in ${MAP_REL}, reads the remote's`,
        'labels over REST, and creates each one the remote lacks. A label already',
        'on the remote is left as it is, and one the map does not name is never',
        'touched. A project declaring no map creates nothing and exits 0.',
        '',
        'A [size] table adds size: S, size: M, and size: L, and a [risk] table adds',
        'risk: low, risk: medium, and risk: high. Recoloring one is never drift.',
        '',
        'A new label takes the color its row declares, as `cli = { paths = [..],',
        'color = "1f6feb" }`, or the palette color at its row position. --check',
        'reports a declared color the remote holds differently as drift and never',
        'edits it.',
        '',
        'Run it once after installing a map and again after adding a row, so',
        '`canon labels apply` finds every label it earns.',
        '',
        'Record: labels, present, created, colored, missing, drift, failed',
        '',
        'Exit codes:',
        '  0  the remote carries every label the map names after the run',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  labels are still missing, being any under --check, or a failed',
        '     create otherwise, or under --check a declared color has drifted',
        '',
        'Reasons:',
        '  gh-failed  the remote labels could not be read, so nothing was written',
        '',
        'Examples:',
        '  canon labels sync',
        '  canon labels sync --check --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: SyncOptions) => {
      process.exitCode = await runSync(opts)
    })

  labels
    .command('scan')
    .description(
      'Fail a pull request or a posted review whose title, body, or review comment carries a phase label, a board identifier, or a session link',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--event <path>',
      'GitHub pull_request or pull_request_review event payload to read, such as $GITHUB_EVENT_PATH',
    )
    .option('--title <text>', 'Title to scan, overriding the event payload')
    .option('--body <text>', 'Body to scan, overriding the event payload')
    .option(
      '--body-file <path>',
      'Body to scan, read from a file, overriding the event payload',
    )
    .option('--head <ref>', 'Head branch, overriding the event payload')
    .option(
      '--closes <numbers>',
      'Issues the body must close, a comma list or `none`, graded when given',
    )
    .option(
      '--plan <path>',
      'Plan to read, failing a body that lacks the results table its Verification owes',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads the git-commit versioning reference for the two namespaces and sorts every',
        'version-shaped token this pull request carries into the one the pull',
        'request is allowed to hold. A release-please pull request, read off its',
        'own fixed head branch and title, may carry semver references. Every',
        'other pull request may carry neither in its title, so any token found',
        'there is a leaked phase label.',
        '',
        'In a body or a review, a three-part version such as v1.2.3 is a release',
        'when the repository has a tag of that exact name, and lands in',
        '`semverTags`. The checkout is read first, then origin for a tag it lacks.',
        'When origin cannot be read, the version stays refused.',
        '',
        'A posted review is read the same way, scanning `review.body` off a',
        '`pull_request_review` payload, which is text a person can otherwise',
        'publish by writing straight into the review box instead of the',
        'description. The title and description in that payload are scanned after',
        'it, by the checks a pull_request event applies, and either text fails the',
        'scan. The record keeps the review in its own fields and puts the second',
        'scan under `description`, with the same fields but the closing lines and',
        '`releaseType`, which are read once. `description` is null when no',
        'description was read beside a review, as when --title, --body, or',
        '--body-file overrides the payload.',
        '',
        'It reports a board identifier beside that, being text naming the task',
        'board rather than the change: a version token a code span quotes, and a',
        'path under a record root, both of which a reader on the remote holds no',
        'copy of. A path under a tracked folder is left alone, so a rule or a',
        'skill any clone resolves is not reported.',
        '',
        'It reports a session link as the third category, being a link to one',
        'Claude Code session, which the harness appends to text it tells a',
        'session to publish. That link resolves for the one account holding the',
        'session and for no other reader, which no clone repairs, so it is read',
        'on a release pull request too, where the board identifier is not.',
        '',
        "It also grades the title alone against claude/skills/git-pr/references/pr.md's ## Title",
        'section: the `<type>(<scope>)[!]: <subject>` structure, lowercase casing',
        'for the type, the scope, and the first subject word, and a 72-',
        'character length cap. A scan given no title, whether from a review',
        'or from a bare --body or --body-file invocation, skips this check',
        'rather than grading an empty string.',
        '',
        'It grades the body of an ordinary pull request against the closed',
        'section list: a level-two heading outside it, or a missing',
        '## Summary or ## Key changes, fails. A review, a release-please body,',
        'and a scan carrying no title skip this check.',
        '',
        'It fails a `perf` title whose body carries no table under ## Outcome,',
        'being a header row, a separator, and a data row outside a fence, or',
        'no ## Technical context. It reads that the table exists and never that',
        'its numbers are true. Reported under `measurement` as `checked` and',
        '`missing`.',
        '',
        'Given --plan, it also fails any ordinary body with no Outcome table',
        "when the plan's ## Verification names an eval, a benchmark, latency,",
        'p50, p95, a median, or a timed run in prose, outside code spans and',
        'fences, reported as `results-table` under `measurement`. A plan',
        'that cannot be read is refused. Without the flag the check does not run.',
        '',
        'It fails the density of that same body, reported per section under',
        '`density`: a bullet past 200 characters, more than 5 plain',
        'bullets or 2 paragraphs in a row, a paragraph past 350 characters, any',
        'H3 or deeper heading, Technical context mixing bullets with',
        'paragraphs, and a fenced line past 90 characters in any section,',
        'Testing included. Every section also reports a fence with no',
        'identifier as fence-language, a `$ ` line outside a console fence as',
        'fence-prompt, and a console line opening on neither `$ ` nor the',
        'continuation of a line ending in `\\` as fence-output, reading no',
        'prompt rule inside a markdown fence. A bold label alone on a line',
        'splits a Key changes run, a bold-led paragraph starts a new',
        'Technical context run, and Testing',
        'takes the heading limit and reports an open box inside a fold as',
        'folded-box. Each finding carries its section, kind,',
        'line in the whole body, value, and limit.',
        '',
        'A body the section check skips is graded as a post under the same',
        '`density` key when its first level-two heading is one of',
        `${POST_HEADINGS.map((heading) => `## ${heading}`).join(', ')}.`,
        'A post takes the same length and run limits, allows an H3, and',
        'measures a nested item as a bullet of its own. The footer, the',
        'marker, and a table never report, a block inside <details> takes the',
        'length limits alone, and a checklist box under ## What to look at',
        'takes no length limit. Post density never fails the scan.',
        '',
        'It also fails a banned',
        'character, an em dash or a semicolon, in the title or body of a pull',
        'request or a review, outside a code span or a link.',
        '',
        'With --closes, it also grades the closing lines. Each issue named needs',
        'its own `Closes #NNN` keyword in the body, and a closing keyword for an',
        'issue the list leaves out fails. `none` expects no closing line.',
        'Without the flag the check does not run, so the pull request job and a',
        'followup keep their behavior. A keyword in a code span or a fence is',
        'not read, as GitHub does not read it.',
        '',
        'When --head or --event names the pull request, it warns on a feat, fix,',
        'perf, or breaking title whose changed files, read off the checkout against',
        'the trunk, all sit in e2e/, test/, tests/, scripts/, a *.test.* file, or',
        "release-please-config.json's exclude-paths. With every file under",
        'exclude-paths, the release tool skips the change and a retype is right.',
        'With any file outside, it lists the change, and the title stays with the',
        'author. The record under `releaseType` carries `excluded` and `dev`, the',
        'files in each group, and `counted`, whether the tool lists the change.',
        'It never moves the exit, and a checkout off the --head branch or with no',
        'trunk is skipped.',
        '',
        'Exit codes:',
        '  0  none of the ten found',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  a scanned title or body carries a phase label, a board identifier, a',
        '     session link, a banned character, a heading outside the closed',
        '     list or a required one missing, a perf body with no measurement',
        '     table, a body with no results table under --plan, a density finding in the body, a',
        '     missing or stray closing line',
        '     under --closes, or a title',
        "     breaking claude/skills/git-pr/references/pr.md's format, casing, or length",
        '',
        'Examples:',
        '  canon labels scan --event "$GITHUB_EVENT_PATH"',
        '  canon labels scan --title "feat: x" --body "planned under v68.5" --head feat/x',
        '  canon labels scan --body-file reply.md',
        '',
      ].join('\n'),
    )
    .action(async (opts: ScanOptions) => {
      process.exitCode = await runScan(opts)
    })
}

async function runAudit(
  paths: string[],
  opts: AuditRunOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  const mixed = opts.all && (opts.base !== undefined || paths.length > 0)
  const report = mixed
    ? ({ kind: 'refused', reason: 'all-with-range' } as const)
    : await auditLabels(root, {
        base: opts.base,
        all: opts.all,
        ...(paths.length > 0 && { paths }),
      })

  intro('canon labels audit')

  // The refusal reaches stderr in both modes and the record goes to stdout alone.
  if (report.kind === 'refused') {
    logStep('Refused')
    logWarn(REFUSALS[report.reason])
    outro()

    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          reason: report.reason,
          message: REFUSALS[report.reason],
        })}\n`,
      )
    }
    return 1
  }

  const { coverage, unused } = report
  const noun = unused === undefined ? 'changed path' : 'file'

  logStep('Scope')
  if (unused !== undefined) {
    logInfo(`${plural(report.changed.length, 'file')} in the project`)
  } else if (report.base === undefined) {
    logInfo(`${plural(report.changed.length, 'path')} supplied by the caller`)
  } else {
    logInfo(
      `${plural(report.changed.length, 'path')} changed since ${report.base.slice(0, 8)}`,
    )
  }

  logStep('Labels')
  logInfo(
    coverage.labels.length === 0
      ? 'this set earns no label'
      : coverage.labels.join(', '),
  )

  // Named rather than counted into the uncovered line, since a declined path wants nothing.
  logStep('Declined')
  if (coverage.declined.length === 0) {
    logInfo(`no ${noun} is deliberately unlabelled`)
  } else {
    for (const entry of coverage.declined) {
      logInfo(`${entry.path}: ${entry.reason}`)
    }
  }

  logStep(coverage.uncovered.length === 0 ? 'Covered' : 'Uncovered')
  if (coverage.uncovered.length === 0) {
    logInfo(`every ${noun} is reached by a row`)
  } else {
    logWarn(
      `${plural(coverage.uncovered.length, 'path')} reached by no row. Give each a prefix on the row that owns its subject, or a [declined] row with the reason it earns none.`,
    )
    for (const path of coverage.uncovered) logWarn(path)
  }

  if (unused !== undefined && unused.length > 0) {
    logStep('Unused')
    logWarn(
      `No file starts with ${plural(unused.length, 'declared path')}. Drop each, or point it at where the files went.`,
    )
    for (const entry of unused)
      logWarn(`${entry.prefix}: ${entry.row} under [${entry.table}]`)
  }

  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        ...(report.base !== undefined && { base: report.base }),
        ...(unused === undefined
          ? { changed: report.changed }
          : { files: report.changed.length }),
        labels: coverage.labels,
        declined: coverage.declined,
        uncovered: coverage.uncovered,
        ...(unused !== undefined && { unused }),
      })}\n`,
    )
  }

  const clean = coverage.uncovered.length === 0 && (unused ?? []).length === 0
  return clean ? 0 : 2
}

/** Runs one `gh` call under the stripped environment, null when it failed. */
async function gh(
  cwd: string,
  args: readonly string[],
): Promise<string | null> {
  try {
    const result = await execa('gh', [...args], {
      cwd,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    })
    return result.stdout
  } catch {
    return null
  }
}

function nonEmptyLines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '')
}

/** The labels on a pull request and on the remote, null when either is unread. */
async function readLabelNames(
  root: string,
  number: string,
): Promise<{ present: string[]; remote: string[] } | null> {
  const list = (path: string): Promise<string | null> =>
    gh(root, ['api', '--paginate', path, '--jq', '.[].name'])
  const [present, remote] = await Promise.all([
    list(`repos/{owner}/{repo}/issues/${number}/labels`),
    list('repos/{owner}/{repo}/labels'),
  ])
  if (present === null || remote === null) return null
  return { present: nonEmptyLines(present), remote: nonEmptyLines(remote) }
}

async function addLabels(
  root: string,
  number: string,
  labels: readonly string[],
): Promise<boolean> {
  const wrote = await gh(root, [
    'api',
    '-X',
    'POST',
    `repos/{owner}/{repo}/issues/${number}/labels`,
    ...labels.flatMap((label) => ['-f', `labels[]=${label}`]),
    '--silent',
  ])
  return wrote !== null
}

/** Takes each replaced label off and returns the ones that went. */
async function removeLabels(
  root: string,
  number: string,
  replaced: readonly ReplacedLabel[],
): Promise<string[]> {
  const removed: string[] = []
  for (const { label } of replaced) {
    const wrote = await gh(root, [
      'api',
      '-X',
      'DELETE',
      `repos/{owner}/{repo}/issues/${number}/labels/${encodeURIComponent(label)}`,
      '--silent',
    ])
    if (wrote !== null) removed.push(label)
  }
  return removed
}

/** Reads the changed files with their line counts, null when `gh` failed. */
async function listPullFiles(
  root: string,
  number: string,
): Promise<ChangedFile[] | null> {
  const listing = await gh(root, [
    'api',
    '--paginate',
    `repos/{owner}/{repo}/pulls/${number}/files`,
    '--jq',
    '.[] | {path: .filename, lines: ((.additions // 0) + (.deletions // 0))} | tojson',
  ])
  if (listing === null) return null
  return nonEmptyLines(listing).map((line) => JSON.parse(line) as ChangedFile)
}

interface GradeInput {
  /** Undefined on the git route, which reads no line counts. */
  readonly files?: readonly ChangedFile[]
  readonly isPartial: boolean
  readonly paths: readonly string[]
  readonly present: readonly string[]
  readonly named?: RiskLevel
}

interface Grade {
  readonly size: SizeLevel | null
  readonly risk: RiskLevel | null
}

/** Grades each family the map turns on, null for one that is off or unknown. */
function gradePull(map: LabelMap, input: GradeInput): Grade {
  if (map.kind === 'refused') return { size: null, risk: null }

  const size =
    map.size === undefined || input.files === undefined
      ? null
      : gradeSize(input.files, {
          limits: map.size,
          declined: map.declined.flatMap((row) => row.prefixes),
          isPartial: input.isPartial,
        })
  const risk =
    map.risk === undefined
      ? null
      : (gradeRisk({
          named: input.named,
          present: input.present,
          paths: input.paths,
          highPrefixes: map.risk.high,
        }) ?? null)

  if (map.risk === undefined && input.named !== undefined) {
    logInfo(`${MAP_REL} declares no [risk] table, so --risk is not used.`)
  }
  if (map.risk !== undefined && risk === null) {
    logWarn('No risk is named, so no risk label is added. Pass --risk <level>.')
  }
  return { size, risk }
}

async function runApply(number: string, opts: ApplyOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const isCheck = opts.check ?? false

  intro('canon labels apply')

  const refuse = (reason: ApplyRefusal | LabelAuditRefusal): number => {
    const message =
      reason in APPLY_REFUSALS
        ? APPLY_REFUSALS[reason as ApplyRefusal]
        : REFUSALS[reason as LabelAuditRefusal]
    logStep('Refused')
    logWarn(message)
    outro()
    if (emitJson) {
      process.stdout.write(`${JSON.stringify({ root, reason, message })}\n`)
    }
    return 1
  }

  if (!PULL_NUMBER.test(number)) return refuse('bad-number')
  const named = opts.risk === undefined ? undefined : parseRiskLevel(opts.risk)
  if (opts.risk !== undefined && named === undefined) return refuse('bad-risk')

  const branch = await $`git -C ${root} symbolic-ref --short -q HEAD`
    .env(gitEnv())
    .quiet()
    .nothrow()
  const head = branch.exitCode === 0 ? branch.text().trim() : ''
  if (head === '') return refuse('no-branch')

  // Binding runs first, even under --check and with no map, so a foreign number costs one run.
  const target = await gh(root, [
    'api',
    `repos/{owner}/{repo}/pulls/${number}`,
    '--jq',
    '"\\(.head.ref) \\(.state) \\(.changed_files)"',
  ])
  if (target === null) return refuse('gh-failed')
  const [headRef, state, changedFiles] = target.trim().split(' ')
  if (headRef !== head || state !== 'open') return refuse('head-mismatch')

  // An explicit --base asks for the git route, and a failed listing otherwise refuses.
  let files: ChangedFile[] | undefined
  if (opts.base === undefined) {
    const listing = await listPullFiles(root, number)
    if (listing === null) return refuse('gh-failed')
    files = listing
  }

  const report = await auditLabels(root, {
    base: opts.base,
    ...(files !== undefined && { paths: files.map((file) => file.path) }),
  })

  // A project declaring no map is labelled silently, which is an answer and exits clean.
  if (report.kind === 'refused' && report.reason === 'no-map') {
    logStep('Labels')
    logInfo(REFUSALS['no-map'])
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          number: Number(number),
          reason: 'no-map',
          earned: [],
          size: null,
          risk: null,
          present: [],
          added: [],
          removed: [],
          stale: [],
          owed: [],
          missingOnRemote: [],
          uncovered: [],
        })}\n`,
      )
    }
    return 0
  }
  if (report.kind === 'refused') return refuse(report.reason)

  const names = await readLabelNames(root, number)
  if (names === null) return refuse('gh-failed')

  const { present, remote } = names
  const { size, risk } = gradePull(readLabelMap(root), {
    files,
    isPartial: Number(changedFiles) > LISTING_LIMIT,
    paths: report.changed,
    present,
    named,
  })
  const earned = [
    ...report.coverage.labels,
    ...(size === null ? [] : [SIZE_LABELS[size].label]),
    ...(risk === null ? [] : [RISK_LABELS[risk].label]),
  ]
  const diff = diffLabels(earned, present, remote)

  let added: readonly string[] = []
  let failed: readonly string[] = []
  let removed: readonly string[] = []

  if (!isCheck) {
    if (diff.toAdd.length > 0) {
      if (await addLabels(root, number, diff.toAdd)) added = diff.toAdd
      else failed = diff.toAdd
    }
    removed = await removeLabels(
      root,
      number,
      diff.toRemove.filter((each) => !failed.includes(each.replacedBy)),
    )
  }

  const stale = diff.toRemove
    .map((each) => each.label)
    .filter((label) => !removed.includes(label))

  logStep('Labels')
  logInfo(earned.length === 0 ? 'this set earns no label' : earned.join(', '))

  if (isCheck) {
    logStep(diff.owed.length === 0 ? 'Nothing owed' : 'Owed')
    for (const label of diff.owed) logWarn(label)
  } else {
    logStep('Added')
    logInfo(added.length === 0 ? 'no label was added' : added.join(', '))
    if (removed.length > 0) logInfo(`replaced ${removed.join(', ')}`)
  }
  for (const label of stale) logWarn(`${label} is out of date and still on.`)

  for (const label of diff.missingOnRemote) {
    logWarn(`${label} is not on the remote. Create it with: canon labels sync`)
  }
  for (const label of failed) logWarn(`Label apply failed: ${label}`)

  if (report.coverage.uncovered.length > 0) {
    logWarn(
      `${plural(report.coverage.uncovered.length, 'path')} reached by no row of ${MAP_REL}.`,
    )
  }

  outro()

  const owed = diff.owed.filter((label) => !added.includes(label))

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        number: Number(number),
        earned,
        size,
        risk,
        present,
        added,
        removed,
        stale,
        owed,
        missingOnRemote: diff.missingOnRemote,
        uncovered: report.coverage.uncovered,
      })}\n`,
    )
  }

  return owed.length === 0 && stale.length === 0 ? 0 : 2
}

async function runRaise(
  number: string,
  value: string,
  opts: RaiseOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon labels raise')

  const refuse = (
    reason: RaiseRefusal | LabelAuditRefusal,
    current?: RiskLevel,
  ): number => {
    const text =
      reason in RAISE_REFUSALS
        ? RAISE_REFUSALS[reason as RaiseRefusal]
        : REFUSALS[reason as LabelAuditRefusal]
    const message =
      current === undefined
        ? text
        : `${text} It is at ${RISK_LABELS[current].label}.`
    logStep('Refused')
    logWarn(message)
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          reason,
          message,
          ...(current !== undefined && { current }),
        })}\n`,
      )
    }
    return 1
  }

  if (!PULL_NUMBER.test(number)) return refuse('bad-number')
  const level = parseRiskLevel(value)
  if (level === undefined || level === 'low') return refuse('bad-risk')

  const map = readLabelMap(root)
  if (map.kind === 'refused') return refuse(map.reason)
  if (map.risk === undefined) return refuse('risk-off')

  const state = await gh(root, [
    'api',
    `repos/{owner}/{repo}/pulls/${number}`,
    '--jq',
    '.state',
  ])
  if (state === null) return refuse('gh-failed')
  if (state.trim() !== 'open') return refuse('not-open')

  const names = await readLabelNames(root, number)
  if (names === null) return refuse('gh-failed')

  const previous = presentRisk(names.present)
  if (previous !== undefined && isHigherRisk(previous, level)) {
    return refuse('would-lower', previous)
  }

  const diff = diffLabels(
    [RISK_LABELS[level].label],
    names.present,
    names.remote,
  )
  if (diff.missingOnRemote.length > 0) return refuse('missing-on-remote')
  if (diff.toAdd.length > 0 && !(await addLabels(root, number, diff.toAdd))) {
    return refuse('write-failed')
  }
  const removed = await removeLabels(root, number, diff.toRemove)
  const stale = diff.toRemove
    .map((each) => each.label)
    .filter((label) => !removed.includes(label))

  logStep('Risk')
  logInfo(
    diff.toAdd.length === 0
      ? `already at ${RISK_LABELS[level].label}`
      : `raised to ${RISK_LABELS[level].label}`,
  )
  for (const label of stale) logWarn(`${label} could not be taken off.`)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        number: Number(number),
        risk: level,
        previous: previous ?? null,
        added: diff.toAdd,
        removed,
        stale,
      })}\n`,
    )
  }
  return stale.length === 0 ? 0 : 2
}

async function runSync(opts: SyncOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const isCheck = opts.check ?? false

  intro('canon labels sync')

  const map = readLabelMap(root)

  if (map.kind === 'refused' && map.reason === 'no-map') {
    logStep('Labels')
    logInfo(REFUSALS['no-map'])
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          reason: 'no-map',
          labels: [],
          present: [],
          created: [],
          missing: [],
          failed: [],
        })}\n`,
      )
    }
    return 0
  }

  const refuse = (reason: LabelAuditRefusal | 'gh-failed'): number => {
    const message =
      reason === 'gh-failed'
        ? 'gh could not read the remote labels, so nothing was written.'
        : REFUSALS[reason]
    logStep('Refused')
    logWarn(message)
    outro()
    if (emitJson) {
      process.stdout.write(`${JSON.stringify({ root, reason, message })}\n`)
    }
    return 1
  }

  if (map.kind === 'refused') return refuse(map.reason)

  const remoteRaw = await gh(root, [
    'api',
    '--paginate',
    'repos/{owner}/{repo}/labels',
    '--jq',
    '.[] | [.name, .color] | @tsv',
  ])
  if (remoteRaw === null) return refuse('gh-failed')

  const rows = [...map.domains, ...gradedLabels(map)]
  const labels = rows.map((row) => row.label)
  const remote = nonEmptyLines(remoteRaw).map((line) => {
    const [name, color = ''] = line.split('\t')
    return { name, color }
  })
  const present = remote.map((entry) => entry.name)
  const toCreate = missingLabels(labels, present)
  const drift = driftedLabels(map.domains, remote)

  const created: string[] = []
  const colored: { label: string; color: string }[] = []
  const failed: string[] = []

  if (!isCheck) {
    for (const label of toCreate) {
      const index = labels.indexOf(label)
      const color = colorFor(rows[index], index)
      const wrote = await gh(root, [
        'api',
        '-X',
        'POST',
        'repos/{owner}/{repo}/labels',
        '-f',
        `name=${label}`,
        '-f',
        `color=${color}`,
        '--silent',
      ])
      if (wrote === null) {
        failed.push(label)
      } else {
        created.push(label)
        colored.push({ label, color })
      }
    }
  }

  const missing = toCreate.filter((label) => !created.includes(label))

  logStep('Labels')
  logInfo(labels.join(', '))

  if (isCheck) {
    logStep(missing.length === 0 ? 'Nothing missing' : 'Missing')
    for (const label of missing) logWarn(label)
  } else {
    logStep('Created')
    logInfo(
      colored.length === 0
        ? 'no label was created'
        : colored.map(({ label, color }) => `${label} (#${color})`).join(', '),
    )
  }
  for (const label of failed) logWarn(`Label create failed: ${label}`)
  for (const { label, declared, remote: held } of drift) {
    logWarn(
      `Color drift on ${label}: map declares #${declared}, remote #${held}`,
    )
  }

  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ labels, present, created, colored, missing, drift, failed })}\n`,
    )
  }

  const driftOwed = isCheck && drift.length > 0
  return missing.length === 0 && !driftOwed ? 0 : 2
}

/**
 * Reads `--closes` as the issues the body must close. Undefined skips the
 * check, and a message answers a value that is neither `none` nor a comma list
 * of numbers, since a guess would grade the body against the wrong issues.
 */
function parseCloses(value: string | undefined): number[] | string | undefined {
  if (value === undefined) return undefined
  if (value === 'none') return []
  if (!/^\d+(,\d+)*$/.test(value)) {
    return `--closes takes a comma list of issue numbers or none, not ${value}`
  }

  return [...new Set(value.split(',').map(Number))]
}

interface ScanText {
  readonly title: string
  readonly body: string
  readonly headRefName: string
  readonly source: 'pull-request' | 'review'
  /** What the report calls the body, telling two scanned texts apart. */
  readonly bodyName: 'body' | 'review' | 'description'
}

/**
 * Prints every check that reads one text alone, and answers with its record
 * fields and whether any of them fails the scan.
 */
async function scanText(text: ScanText, plan?: string) {
  const releases = await readReleaseTags(process.cwd(), text)
  const scan = scanBody(text, releases.tags)
  const result = scan.labels
  const place =
    text.source === 'review' ? 'review' : `title or ${text.bodyName}`
  // A scan with no title has nothing to grade and would fail as `structure` wrongly.
  const titleFormat =
    text.title !== '' ? checkTitleFormat(text.title) : undefined

  logStep(
    text.source === 'review'
      ? 'Review comment'
      : text.bodyName === 'description'
        ? 'Pull request description'
        : 'Pull request',
  )
  logInfo(
    text.source === 'review'
      ? 'reads as a posted review comment'
      : result.cutsRelease
        ? 'reads as a release-please pull request'
        : 'reads as an ordinary pull request',
  )

  logStep(result.phaseLabels.length === 0 ? 'Clean' : 'Phase label found')
  if (result.phaseLabels.length === 0) {
    logInfo(`no phase label in the ${place}`)
  } else {
    logWarn(
      `${plural(result.phaseLabels.length, 'phase label')} in the ${place}. Describe the change itself and drop the internal label before publishing.`,
    )
    for (const label of result.phaseLabels) logWarn(label)
  }

  logStep(
    result.boardReferences.length === 0 ? 'Clean' : 'Board identifier found',
  )
  if (result.boardReferences.length === 0) {
    logInfo(`no quoted label or record path in the ${place}`)
  } else {
    logWarn(
      `${plural(result.boardReferences.length, 'board identifier')} in the ${place}. Name what a reader on the remote can open, since a record path is gitignored there and a quoted label reads as one only from the board.`,
    )
    for (const reference of result.boardReferences) logWarn(reference)
  }

  const advice = rewordAdvice(result, releases.isUnread)
  if (advice !== undefined) logWarn(advice)

  logStep(result.sessionLinks.length === 0 ? 'Clean' : 'Session link found')
  if (result.sessionLinks.length === 0) {
    logInfo(`no session link in the ${place}`)
  } else {
    logWarn(
      `${plural(result.sessionLinks.length, 'session link')} in the ${place}. Delete every hit rather than rewriting it, since a session resolves for the one account that started it and for no other reader.`,
    )
    for (const link of result.sessionLinks) logWarn(link)
  }

  const titleFormatIssues = titleFormat?.issues ?? []

  // A review, a release-please body, and a titleless scan lack the closed section list.
  const sectionsChecked =
    text.source === 'pull-request' &&
    text.title !== '' &&
    !isReleasePullRequest(text)
  const sections = sectionsChecked
    ? checkSections(text.body)
    : { outside: [], missing: [] }

  logStep(
    !sectionsChecked
      ? 'Sections not checked'
      : sections.outside.length === 0 && sections.missing.length === 0
        ? 'Clean'
        : 'Section issue found',
  )
  if (!sectionsChecked) {
    logInfo(
      'only an ordinary pull request body is graded against the closed section list',
    )
  } else if (sections.outside.length === 0 && sections.missing.length === 0) {
    logInfo(
      'every heading is in the closed list and the required pair is there',
    )
  } else {
    if (sections.outside.length > 0) {
      logWarn(
        `${plural(sections.outside.length, 'heading')} outside the closed list in the pull request standard. Rename or drop each.`,
      )
      for (const heading of sections.outside) logWarn(heading)
    }
    if (sections.missing.length > 0) {
      logWarn(
        `${plural(sections.missing.length, 'required heading')} missing from the ${text.bodyName}.`,
      )
      for (const heading of sections.missing) logWarn(heading)
    }
  }

  const perf = sectionsChecked
    ? checkMeasurement(text.title, text.body)
    : { checked: false, missing: [] }
  const results =
    sectionsChecked && plan !== undefined
      ? checkMeasuredResults(text.body, plan)
      : { checked: false, missing: [] }
  const pending = sectionsChecked ? pendingMeasurements(text.body) : []
  // A perf body already missing its table reports that once, not twice.
  const measurement = {
    checked: perf.checked || results.checked || pending.length > 0,
    missing: [
      ...perf.missing,
      ...results.missing.filter(() => !perf.missing.includes('table')),
      ...(pending.some((row) => row.run === undefined)
        ? (['run-link'] as const)
        : []),
    ],
  }

  logStep(
    !measurement.checked
      ? 'Measurement not checked'
      : measurement.missing.length === 0
        ? 'Clean'
        : 'Measurement missing',
  )
  if (!measurement.checked) {
    logInfo(
      'only a perf pull request body, or one whose plan ran a measurement, is graded for its results',
    )
  } else if (measurement.missing.length === 0) {
    logInfo(
      perf.checked
        ? 'the Outcome table and the Technical context are there'
        : 'the Outcome table is there',
    )
  } else {
    if (measurement.missing.includes('table')) {
      logWarn(
        'A perf pull request needs a table with a header row and a data row under ## Outcome: | <what was measured> | result | baseline | conditions |. Write not measured with the reason when nothing can be timed.',
      )
    }
    if (measurement.missing.includes('results-table')) {
      logWarn(
        'The plan ran a measurement, so the body needs a table with a header row and a data row under ## Outcome: | <what was measured> | result | baseline | conditions |. Write not measured with the reason when nothing can be run.',
      )
    }
    if (measurement.missing.includes('run-link')) {
      logWarn(
        'A pending result needs the Actions run it waits on, linked in its row, since the merge holds until the row is filled. Write not measured with the reason when no run will finish.',
      )
    }
    if (measurement.missing.includes('technical-context')) {
      logWarn(
        'A perf pull request needs ## Technical context, naming what the speedup trades.',
      )
    }
  }

  // A post's density never fails the scan, since the review post hook denies on exit 2.
  const post = !sectionsChecked && scan.isPost
  const density = sectionsChecked ? bodyDensity(text.body) : scan.postDensity

  logStep(
    !sectionsChecked && !post
      ? 'Density not checked'
      : density.length === 0
        ? 'Clean'
        : 'Density finding found',
  )
  if (!sectionsChecked && !post) {
    logInfo(
      'only an ordinary pull request body or a post opening on a post heading is graded for density',
    )
  } else if (density.length === 0) {
    logInfo('every section is within its length, run, and heading limits')
  } else {
    const wide = density.some(({ kind }) => kind === 'fence-width')
    const fenced = density.some(({ kind }) => isFenceKind(kind))
    const counted = density.some(
      ({ kind }) =>
        kind !== 'fence-width' && kind !== 'folded-box' && !isFenceKind(kind),
    )
    const hidden = density.some(({ kind }) => kind === 'folded-box')
    const remedies = [
      counted
        ? 'Regroup the section under bold labels or split the long item rather than cutting a path.'
        : '',
      wide
        ? 'Break a wide fenced line by hand, or quote a lone message line in a blockquote.'
        : '',
      fenced
        ? "Name each fence's identifier, and move a command into its own `console` fence and its output into a fence of its kind."
        : '',
      hidden
        ? 'Move each open box above the fold, where the person it waits on sees it.'
        : '',
    ].filter(Boolean)
    logWarn(
      `${plural(density.length, 'density finding')} in the ${post ? 'post' : text.bodyName}. ${remedies.join(' ')}`,
    )
    for (const finding of density) {
      const measured =
        finding.value === null
          ? ''
          : ` (${finding.value} over ${finding.limit})`
      logWarn(
        `line ${finding.line} in ${finding.section ?? 'the opening'}: ${finding.kind}${measured}`,
      )
    }
  }

  const { bans: banFindings, bannedCharacters } = scan

  logStep(banFindings.length === 0 ? 'Clean' : 'Banned character found')
  if (banFindings.length === 0) {
    logInfo('no banned character outside a code span or a link')
  } else {
    logWarn(
      `${plural(banFindings.length, 'banned character')} in the ${place}. Rewrite the sentence rather than swapping the character.`,
    )
    for (const finding of banFindings) {
      const where = finding.where === 'title' ? 'title' : text.bodyName
      logWarn(`${where} line ${finding.line}: ${finding.term}`)
    }
  }

  logStep(
    titleFormat === undefined
      ? 'Title format not checked'
      : titleFormat.conforms
        ? 'Clean'
        : 'Title format issue found',
  )
  if (titleFormat === undefined) {
    logInfo('the scan carries no title, so there is no format to grade')
  } else if (titleFormat.conforms) {
    logInfo(
      'the title matches <type>(<scope>)[!]: <subject> and its casing and length rules',
    )
  } else {
    logWarn(
      `${plural(titleFormatIssues.length, 'title format issue')} against claude/skills/git-pr/references/pr.md's ## Title section.`,
    )
    for (const issue of titleFormatIssues) logWarn(TITLE_FORMAT_MESSAGES[issue])
  }

  return {
    fields: {
      cutsRelease: result.cutsRelease,
      phaseLabels: result.phaseLabels,
      semverTags: result.semverTags,
      boardReferences: result.boardReferences,
      sessionLinks: result.sessionLinks,
      titleFormatIssues,
      sections: { checked: sectionsChecked, ...sections },
      measurement,
      density,
      bannedCharacters,
    },
    isClean:
      result.phaseLabels.length === 0 &&
      result.boardReferences.length === 0 &&
      result.sessionLinks.length === 0 &&
      titleFormatIssues.length === 0 &&
      sections.outside.length === 0 &&
      sections.missing.length === 0 &&
      measurement.missing.length === 0 &&
      !(sectionsChecked && density.length > 0) &&
      banFindings.length === 0,
  }
}

async function runScan(opts: ScanOptions): Promise<number> {
  const emitJson = opts.json ?? false

  intro('canon labels scan')

  const expected = parseCloses(opts.closes)

  if (typeof expected === 'string') {
    logStep('Refused')
    logWarn(expected)
    outro()

    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ reason: 'bad-input', message: expected })}\n`,
      )
    }
    return 1
  }

  let plan: string | undefined
  if (opts.plan !== undefined) {
    try {
      plan = readFileSync(resolve(opts.plan), 'utf8')
    } catch {
      const message = `--plan could not read ${opts.plan}, so the results table was not graded`
      logStep('Refused')
      logWarn(message)
      outro()

      if (emitJson) {
        process.stdout.write(
          `${JSON.stringify({ reason: 'bad-input', message })}\n`,
        )
      }
      return 1
    }
  }

  const resolved = resolveScanInput(opts)

  if (resolved.kind === 'refused') {
    logStep('Refused')
    logWarn(resolved.message)
    outro()

    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ reason: resolved.reason, message: resolved.message })}\n`,
      )
    }
    return 1
  }

  const scan = await scanText(
    {
      ...resolved,
      bodyName: resolved.source === 'review' ? 'review' : 'body',
    },
    plan,
  )

  const closing =
    expected === undefined
      ? { missing: [], stray: [] }
      : checkClosing(resolved.body, expected)

  logStep(
    expected === undefined
      ? 'Closing lines not checked'
      : closing.missing.length === 0 && closing.stray.length === 0
        ? 'Clean'
        : 'Closing line issue found',
  )
  if (expected === undefined) {
    logInfo('no --closes list, so the closing lines are not graded')
  } else if (closing.missing.length === 0 && closing.stray.length === 0) {
    logInfo('the closing lines match the issues the task closes')
  } else {
    if (closing.missing.length > 0) {
      logWarn(
        `${plural(closing.missing.length, 'issue')} with no closing line. Add one \`Closes #NNN\` per issue.`,
      )
      for (const number of closing.missing) logWarn(`#${number}`)
    }
    if (closing.stray.length > 0) {
      logWarn(
        `${plural(closing.stray.length, 'closing line')} for an issue this pull request does not close. Delete each.`,
      )
      for (const number of closing.stray) logWarn(`#${number}`)
    }
  }

  // A warning alone, so it never moves the exit below.
  const releaseType = await readReleaseType(process.cwd(), {
    title: resolved.source === 'review' ? '' : resolved.title,
    namesPullRequest: opts.event !== undefined || opts.head !== undefined,
    headFlag: opts.head,
    isRelease: scan.fields.cutsRelease,
  })

  logStep(
    !releaseType.checked
      ? 'Release type not checked'
      : releaseType.warned
        ? 'Release type warning'
        : 'Clean',
  )
  if (!releaseType.checked) {
    logInfo(RELEASE_TYPE_SKIPS[releaseType.skipped])
  } else if (releaseType.warned && !releaseType.counted) {
    logWarn(
      `the release tool skips every changed file under exclude-paths, so ${releaseType.type} cuts nothing here. Retype the title as ci, test, build, or chore.`,
    )
  } else if (releaseType.warned) {
    logWarn(
      `the release lists this ${releaseType.type}, though no changed file sits where users receive it. Keep the title if the change is worth a changelog line.`,
    )
    logWarn(
      `${plural(releaseType.excluded.length, 'file')} skipped under exclude-paths`,
    )
    for (const path of releaseType.excluded) logWarn(path)
    logWarn(
      `${plural(releaseType.dev.length, 'file')} counted by the release tool, in a dev folder or a test`,
    )
    for (const path of releaseType.dev) logWarn(path)
  } else {
    logInfo(
      releaseType.bumping
        ? 'the release this type cuts carries a file users receive'
        : 'the type cuts no release',
    )
  }

  const description =
    resolved.description === undefined
      ? undefined
      : await scanText({
          ...resolved.description,
          headRefName: resolved.headRefName,
          source: 'pull-request',
          bodyName: 'description',
        })

  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ...scan.fields,
        missingClosures: closing.missing,
        strayClosures: closing.stray,
        releaseType,
        description: description?.fields ?? null,
      })}\n`,
    )
  }

  return scan.isClean &&
    (description?.isClean ?? true) &&
    closing.missing.length === 0 &&
    closing.stray.length === 0
    ? 0
    : 2
}
