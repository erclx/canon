import type { Command } from 'commander'
import { pullRecords, pushRecords } from '@/records/backup'
import {
  type ClaimOutcome,
  claimOrdinal,
  highestOrdinal,
  isOrdinalKind,
  ORDINAL_KINDS,
} from '@/records/ordinal'
import {
  type CitedUnit,
  DEFAULT_OLDER_THAN_DAYS,
  type PruneReport,
  type PruneUnit,
  pruneScratch,
} from '@/records/prune'
import {
  type FolderSize,
  formatBytes,
  GROWTH_WINDOWS,
  type SizeOutcome,
  sizeRecords,
} from '@/records/size'
import {
  type CanonicalDoc,
  type CanonicalReport,
  staleCanonical,
} from '@/records/stale-canonical'
import {
  type CallingSession,
  type Finding,
  isRecordKind,
  RECORD_KINDS,
  type RecordKind,
  type ValidateOutcome,
  type StructureFinding,
  validateRecords,
} from '@/records/validate'
import type { RecordLength } from '@/records/session-map'
import { callerIdentity } from '@/sessions/resolve'
import { locateTranscript } from '@/sessions/transcript'
import {
  intro,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  pipeOutput,
  plural,
} from '@/cli/ui'
import { currentWorktreeRoot, mainWorktreeRoot } from '@/git/worktree'
import { fanInFindings } from '@/tasks/fan-in'
import { readLivePlans, stackFindings } from '@/tasks/stack'

/** Returned when a record carries a finding, which is the gating result. */
const EXIT_FINDINGS = 2

/** Returned when `--claim` loses every retry to a collision. */
const EXIT_CONTENDED = 2

/** Returned when candidates exist and `--write` was not passed. */
const EXIT_PRUNABLE = 2

interface ValidateCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

type BackupCommandOptions = ValidateCommandOptions

interface PruneCommandOptions extends ValidateCommandOptions {
  readonly write?: boolean
  readonly olderThan?: string
}

type StaleCommandOptions = ValidateCommandOptions

/** The kinds `stale` reads. A canonical doc ages by the releases shipped since its review. */
const STALE_KINDS = ['canonical'] as const

interface OrdinalCommandOptions extends ValidateCommandOptions {
  readonly claim?: boolean
}

export function register(program: Command): void {
  const records = program
    .command('records')
    .description(
      'Check a governed corpus against its standard, and back up the session records under .canon/',
    )
    .helpOption('-h, --help', 'Show this help message')

  records
    .command('validate')
    .description('Report where a file and the standard governing it disagree')
    .argument('<kind>', `Record folder: ${RECORD_KINDS.join(', ')}`)
    .argument(
      '[record]',
      'One plan stem, folder slug, or session map stem, narrowing the report to it',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Checks:',
        '  plans       filename, required sections, and the suggested-and-answer contract,',
        '              plus a Counterparts bullet for each canon CI, hook, script, root config,',
        '              or stack configs or seeds path, where stacks sit under tooling/, and',
        '              a Deferred bullet naming no live or archived task (deferral-unfiled),',
        '              and a Behavior row of a surface Design references names, where no',
        '              Behavior rows bullet builds it or rules it out with a reason',
        '              (behavior-unstated),',
        '              and an Operator check: line under Outcomes or Verification',
        '              opening on none of (decision), (taste), or (access)',
        '              (operator-check-unreasoned),',
        '              and a Design references entry citing a board frame that is no file',
        '              at the root (board-frame-unresolved), or the retired canon/design/',
        '              folder (design-folder-cited),',
        '              and a Context read section where canon/context or .claude/context',
        '              exists, each cited entry resolving to a path (context-unresolved),',
        '              and a Callers bullet for each skill running a command the plan changes,',
        '              where claude/skills exists. A src/commands/ file holding several',
        '              commands is narrowed to those its Files to touch entry spells as',
        '              `canon <command>`, and with none spelled gives one finding on the',
        '              file (callers-unstated)',
        '  groundwork  README and current-state files, numbering, dating, a 07 handoff with no 06,',
        "              and a pause note left beside a closed track's 06",
        '  intake      overview file, numbering, dating, the four bullets every item carries,',
        '              and a bundle row whose items share no file (bundle-unshared), unless',
        '              it reads `agreed by the operator on <YYYY-MM-DD>`',
        "  sessions    each session map's words against its cap, under `length` and never in the exit",
        "  preferences the operator's preferences.md under dispatch/, its words against its cap,",
        '              under `length` and never in the exit',
        '',
        'Structure, under `structure` and never in the exit:',
        "  S1 to S5 from the plan standard, read on plans, a track's README and",
        "  numbered files, intake clusters, and an intake folder's",
        '  evidence/drive-log.md, plus intake-spill for content under a field',
        '  and bundle-unresolved for a bundle row the reader cannot resolve to items,',
        '  and measured-run-unplaced on plans for a measurement with no place.',
        '  A record written before the criteria misses S1, so it reports alone.',
        '',
        'Evidence, under `evidence` on plans and never in the exit:',
        '  evidence-missing         a question with no Evidence line citing a span or none, <reason>',
        '  evidence-unresolved      a cited path under a root folder, or a bare filename, absent',
        '  verification-unresolved  a path a Verification command names, absent and not under Files to touch',
        '',
        'Coverage, under `coverage` on plans and never in the exit:',
        '  case-unhandled          a Review focus case naming no listed file, no words from a',
        '                          Verbatim block, and no none, <reason>',
        '  descriptions-missing    a command or skill change with no Descriptions section, where',
        '                          claude/skills exists',
        '  description-unsearched  a Descriptions section with no Searched bullet, one holding no',
        '                          phrase in double quotes, or a project git cannot list',
        '  description-unlisted    a searched phrase still on a markdown page the plan covers',
        '                          nowhere, naming ten pages before a count',
        '  description-malformed   a Descriptions bullet with no path, or no verdict and reason',
        '  source-unstated         an outside tool or linked page the plan instructs a builder about,',
        '                          read off a known command, a package.json dependency, or a link,',
        '                          that no Sources entry names. One source settles its whole tool',
        '',
        'Unread, under `unread` on plans and never in the exit:',
        '  context-unread      a page under Context read of which the planning session was shown',
        '                      under a tenth, by any tool. A page CLAUDE.md imports is skipped',
        '  context-uncompared  the pages of a plan were not compared, with why. Only the session',
        '                      that wrote the plan can compare them, being the one the plan',
        '                      guard logged, or with none logged a caller that typed at least',
        '                      two fifths of it',
        '',
        'Refusals, read off `reason`:',
        "  no-folder       none of the kind's directories exist at either record root",
        '  no-record       the folder holds no record by the name given, or the project',
        '                  keeps no preferences file',
        '  ambiguous-slug  a bare slug matches more than one ordinal-prefixed folder',
        '  unknown-kind    the argument names no published kind',
        '',
        'A groundwork or intake record resolves by its folder name or by the slug',
        'after its ordinal, an exact name winning. A plan or session map matches by',
        'its stem alone.',
        '',
        'Exit codes:',
        '  0  no record carries a finding, whatever the other reports hold',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  at least one record carries a finding',
        '',
        'It reports and never writes, so a session fixes what the report names. A',
        'session record has no history to undo a wrong repair from.',
        '',
        'Examples:',
        '  canon records validate plans',
        '  canon records validate plans feature-records-by-heading',
        '  canon records validate intake --json',
        '  canon records validate intake draft-and-pick-gaps --json',
        '  canon records validate sessions session-orchestrator',
        '  canon records validate preferences',
        '',
      ].join('\n'),
    )
    .action(
      async (
        kind: string,
        record: string | undefined,
        opts: ValidateCommandOptions,
      ) => {
        process.exitCode = await runValidate(kind, record, opts)
      },
    )

  records
    .command('ordinal')
    .description(
      'Report or claim the next ordinal shared by intake and groundwork folders',
    )
    .argument('<kind>', `Ordinal-bearing folder: ${ORDINAL_KINDS.join(', ')}`)
    .argument('<slug>', 'The kebab-case slug the new folder will carry')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--claim',
      'Create the folder atomically instead of only reporting the ordinal',
    )
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'intake and groundwork folders share one ordinal sequence, so this reads',
        'both .canon/intake/ and .canon/groundwork/ regardless of which kind was',
        'asked for.',
        '',
        'Exit codes:',
        '  0  reported the next ordinal, or --claim created the folder',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  --claim lost every retry to a collision',
        '',
        'Without --claim this only reports, so two sessions reading at once can',
        'still report the same number. --claim resolves that by creating the',
        'folder as part of the same act, retrying past a losing race rather than',
        'reporting one.',
        '',
        'Examples:',
        '  canon records ordinal intake my-topic',
        '  canon records ordinal groundwork my-topic --claim',
        '  canon records ordinal groundwork my-topic --claim --json',
        '',
      ].join('\n'),
    )
    .action(async (kind: string, slug: string, opts: OrdinalCommandOptions) => {
      process.exitCode = await runOrdinal(kind, slug, opts)
    })

  records
    .command('size')
    .description('Report what each record folder holds and how much is recent')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Folders read, at whichever record root the project carries:',
        '  every folder canon records push carries, plus the scratch folder',
        '  (deletable without loss, so a backup skips it, but a reading does not)',
        '',
        'Each folder in the --json record carries `known`, true for one canon writes',
        'and false for a stray one, such as an old folder left there by hand.',
        '',
        'Exit codes:',
        '  0  the reading completed',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'It gates nothing. A record folder has no correct size, so the reading is',
        'a number to notice rather than a threshold to fail, and a session takes it',
        `by running this rather than by counting the folder. The ${GROWTH_WINDOWS.join(
          ' and ',
        )} day`,
        'counts read mtime, so a file rewritten long after it landed reads as recent,',
        'and a machine restored by records pull reads its whole tree as one week old.',
        '',
        'Examples:',
        '  canon records size',
        '  canon records size --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: BackupCommandOptions) => {
      process.exitCode = await runSize(opts)
    })

  records
    .command('stale')
    .description(
      'Report when the requirements and design records were last reviewed and how many releases have shipped since',
    )
    .argument('<kind>', `Record folder: ${STALE_KINDS.join(', ')}`)
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the current worktree')
    .addHelpText(
      'after',
      [
        '',
        'canonical: reads REQUIREMENTS.md and DESIGN.md at whichever surface root',
        'carries each, skipping one the project lacks,',
        'in the current worktree since it is tracked. It reports its reviewed date',
        'and the release tags merged into HEAD after that day, or never when it',
        'carries no date.',
        '',
        'Refusals, read off `reason`:',
        '  unknown-kind     any kind but `canonical`',
        '  unreadable-tags  the release tags could not be read',
        '',
        'Exit codes:',
        '  0  the reading completed, whatever it found',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'It gates nothing and writes nothing. A release count is a prompt for the',
        'review to judge rather than a failure.',
        '',
        'Examples:',
        '  canon records stale canonical',
        '  canon records stale canonical --json',
        '',
      ].join('\n'),
    )
    .action(async (kind: string, opts: StaleCommandOptions) => {
      process.exitCode = await runStale(kind, opts)
    })

  records
    .command('prune-tmp')
    .description('Report scratch nobody has touched in a while, and delete it')
    .argument(
      '[paths...]',
      'Entries to narrow the run to, each as the report lists it, or a folder of them',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Delete every candidate the report lists')
    .option(
      '--older-than <days>',
      `Age in days a unit's newest file must clear to be offered (default ${DEFAULT_OLDER_THAN_DAYS})`,
    )
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'A candidate is a unit whose newest file is older than --older-than:',
        '  a tmp/<slug>/ folder, a loose file in tmp/, a folder one level inside',
        '  runs/, render/, or pr/, or a single marker file inside hooks/<hook>/.',
        '  pr/review/ and pr/review-ui/ hold one unit per pull request. A unit',
        '  with no files is offered whatever its age, and files under .git/',
        '  count toward the size and not the age.',
        '',
        '`frees` is the space a removal gives back, `freed` in the JSON record',
        'beside `bytes`. A file linked from outside the unit counts for nothing',
        'there, so removing two units that share one frees more than their sum.',
        'A copy that shares space without a link, as a clone on macOS does,',
        'still counts in full.',
        '',
        'An old unit a markdown record names, or names a path inside, is listed',
        'apart under `cited` with the records naming it. --write keeps it unless',
        'its path is passed. A passed path matching no old entry refuses the',
        'run before anything is deleted.',
        '',
        'A passed folder inside tmp/, such as tmp/hooks, selects every old entry',
        'in it, and --write still keeps the ones a record names. tmp/ itself is',
        'refused, since it would select everything.',
        '',
        'tmp/handoff/ and tmp/pr/poll/ are never offered, since a reader deletes',
        'a handoff itself and a poll baseline is live state. The pre-split names',
        'the same two folders replaced (memory-routing/, teach-promotion/,',
        'ui-checklist/, pr-poll/) are skipped the same way rather than offered',
        'as ordinary slugs.',
        '',
        'Exit codes:',
        '  0  nothing to prune, or --write deleted every candidate',
        '  1  refused, with the reason on stderr or in the JSON record, or a',
        '     delete failed',
        '  2  candidates exist and --write was not passed',
        '',
        'It writes nothing until --write is passed, since a session record has',
        'no history to undo a wrong delete from.',
        'It reads mtime like canon records size, so a machine restored by canon',
        'records pull reads everything as new, which fails safe by offering',
        'nothing.',
        '',
        'Examples:',
        '  canon records prune-tmp',
        '  canon records prune-tmp --write',
        '  canon records prune-tmp .canon/tmp/old-spike --write',
        '  canon records prune-tmp .canon/tmp/hooks --write',
        '  canon records prune-tmp --older-than 30 --json',
        '',
      ].join('\n'),
    )
    .action(async (paths: string[], opts: PruneCommandOptions) => {
      process.exitCode = await runPruneTmp(paths, opts)
    })

  records
    .command('push')
    .description(
      'Commit the backed record folders and push them to the records remote',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText('after', backupHelp('push'))
    .action(async (opts: BackupCommandOptions) => {
      process.exitCode = await runPush(opts)
    })

  records
    .command('pull')
    .description(
      'Fetch the records remote and write it into the backed record folders',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText('after', backupHelp('pull'))
    .action(async (opts: BackupCommandOptions) => {
      process.exitCode = await runPull(opts)
    })
}

function backupHelp(verb: 'push' | 'pull'): string {
  const direction =
    verb === 'push'
      ? [
          'It commits nothing outside the folders above and leaves the project working',
          'tree untouched. The push runs even when this call committed nothing, since a',
          'previous run can have committed and then failed to reach the network.',
          '',
          'Before staging, it refuses the whole push as unsafe-payload when any new or',
          'changed file carries a credential canon secrets scan would report, naming each',
          'path under blocked. Nothing is staged or committed when it refuses.',
          '',
          'A new or changed file over 25 MB is left out instead, and everything else is',
          'pushed at exit 0. Each lands under skipped with its path and bytes. One already',
          'backed up stays at its last pushed version until it is moved or shrunk.',
          '',
          'A push the remote rejects undoes the commit this call made, so the records',
          'stay on disk and no later run sends that commit again.',
          '',
          'A refusal taken once the records history exists carries refusedSince, the',
          'ISO time of the first refusal since a push last landed, and overdue, true',
          'once that is three days old. A push that lands clears both. A busy refusal',
          'and a project with no records history carry neither.',
        ]
      : [
          'It refuses rather than discarding local records that never reached the remote,',
          'so a machine holding uncommitted or unpushed records is told to push first or',
          'move them aside. The refusal names each file too large for a push to carry.',
        ]

  return [
    '',
    'Backed folders, at whichever record root the project carries:',
    '  every top-level entry, less tmp, ordinal-locks, and .records.git',
    '  (a legacy .claude root instead uses a fixed list; run this with --json',
    '  to see what actually resolved, including any folder seen for the first time)',
    '',
    'Exit codes:',
    verb === 'push'
      ? '  0  the records remote and this machine agree, less any file under skipped'
      : '  0  the records remote and this machine agree',
    '  1  refused, with the reason on stderr or in the JSON record',
    '',
    ...direction,
    '',
    'The history lives in a second git directory at .canon/.records.git, pointed at a',
    'private repository a person creates once. The verbs refuse with the setup command',
    'when it is absent, and refuse when its origin is also a remote of this project.',
    '',
    'Examples:',
    `  canon records ${verb}`,
    `  canon records ${verb} --json`,
    '',
  ].join('\n')
}

async function runSize(opts: BackupCommandOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await sizeRecords(root)

  if (!outcome.ok)
    return reportRefusal('canon records size', outcome, opts.json ?? false)

  if (opts.json ?? false) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  reportSize(outcome)
  return 0
}

/** Widest cell in the column, so a row lines up against the header as well. */
function columnWidth(header: string, cells: readonly string[]): number {
  return Math.max(header.length, ...cells.map((cell) => cell.length))
}

function sizeRow(entry: FolderSize): string[] {
  return [
    entry.folder,
    String(entry.files),
    formatBytes(entry.bytes),
    ...entry.touched.map((window) => String(window.files)),
    entry.oldest ?? '',
    entry.newest ?? '',
  ]
}

/**
 * Renders the present folders as a table, heaviest first, since a folder
 * listed alphabetically hides behind its neighbors and the one that grew is the
 * row a reader came for.
 */
function reportSize(outcome: Extract<SizeOutcome, { ok: true }>): void {
  const present = outcome.folders
    .filter((entry) => entry.present)
    .toSorted((left, right) => right.files - left.files)
  const absent = outcome.folders
    .filter((entry) => !entry.present)
    .map((entry) => entry.folder)

  intro('canon records size')
  logStep('Folders')

  if (present.length === 0) {
    logInfo('none of the record folders exist yet')
  } else {
    const headers = [
      'folder',
      'files',
      'size',
      ...GROWTH_WINDOWS.map((days) => `${days}d`),
      'oldest',
      'newest',
    ]
    const rows = present.map(sizeRow)
    const widths = headers.map((header, column) =>
      columnWidth(
        header,
        rows.map((row) => row[column]),
      ),
    )

    // The name column reads as a list and the rest as numbers, so only it is left-aligned.
    const render = (cells: readonly string[]): string =>
      cells
        .map((cell, column) =>
          column === 0
            ? cell.padEnd(widths[column])
            : cell.padStart(widths[column]),
        )
        .join('  ')
        .trimEnd()

    pipeOutput([render(headers), ...rows.map(render)].join('\n'))
  }

  if (absent.length > 0) logInfo(`absent: ${absent.join(', ')}`)

  logStep('Total')
  logInfo(
    `${plural(outcome.files, 'file')}, ${formatBytes(outcome.bytes)} across ${plural(present.length, 'folder')}`,
  )
  outro()
}

async function runPruneTmp(
  paths: readonly string[],
  opts: PruneCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const olderThan = Number(opts.olderThan ?? DEFAULT_OLDER_THAN_DAYS)

  if (!Number.isFinite(olderThan) || olderThan <= 0) {
    return reportRefusal(
      'canon records prune-tmp',
      {
        reason: 'bad-older-than',
        message: `--older-than must be a positive number of days, got ${opts.olderThan}.`,
      },
      emitJson,
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const write = opts.write ?? false
  const outcome = await pruneScratch(root, olderThan, write, paths)

  if (!outcome.ok)
    return reportRefusal('canon records prune-tmp', outcome, emitJson)

  return reportPrune(outcome, emitJson)
}

async function runStale(
  kind: string,
  opts: StaleCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!(STALE_KINDS as readonly string[]).includes(kind)) {
    return reportRefusal(
      'canon records stale',
      {
        reason: 'unknown-kind',
        message: `Not a kind stale reads: ${kind}. Expected one of: ${STALE_KINDS.join(', ')}.`,
      },
      emitJson,
    )
  }

  return runStaleCanonical(opts, emitJson)
}

/**
 * Both docs are tracked, so the root is the checkout the caller stands in. The
 * main worktree would answer from its own copy and miss a stamp this branch
 * just wrote.
 */
async function runStaleCanonical(
  opts: StaleCommandOptions,
  emitJson: boolean,
): Promise<number> {
  const root = opts.root ?? (await currentWorktreeRoot())
  const outcome = await staleCanonical(root)

  if (!outcome.ok)
    return reportRefusal('canon records stale', outcome, emitJson)

  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  intro('canon records stale')
  logStep('Canonical')

  if (outcome.docs.length === 0) {
    logInfo('REQUIREMENTS.md does not exist')
  } else {
    for (const doc of outcome.docs) logInfo(describeCanonical(doc, outcome))
  }

  if (!outcome.tagged) logInfo('no release tags merged into HEAD')
  outro()
  return 0
}

function describeCanonical(
  doc: CanonicalDoc,
  outcome: CanonicalReport,
): string {
  if (doc.reviewed === null) {
    return doc.invalidReviewed === undefined
      ? `${doc.path}: never reviewed`
      : `${doc.path}: reviewed value is not a date: ${doc.invalidReviewed}`
  }

  const since = outcome.tagged
    ? `${plural(doc.releasesSince ?? 0, 'release')} since`
    : 'no releases to count'
  return `${doc.path}: reviewed ${doc.reviewed}, ${since}`
}

const PRUNE_HEADERS = ['path', 'files', 'size', 'frees', 'newest'] as const

function pruneRow(entry: PruneUnit): string[] {
  return [
    entry.path,
    String(entry.files),
    formatBytes(entry.bytes),
    formatBytes(entry.freed),
    entry.newest ?? '',
  ]
}

/** The first record stands for the rest, since one entry can be named by dozens. */
function citedRow(entry: CitedUnit): string[] {
  const [first, ...rest] = entry.citedBy
  const more = rest.length > 0 ? ` and ${rest.length} more` : ''
  return [...pruneRow(entry), `${first}${more}`]
}

/** Pads every column but a trailing `named by`, which is free text and reads from its left. */
function pruneTable(
  headers: readonly string[],
  rows: readonly string[][],
): string {
  const widths = headers.map((header, column) =>
    columnWidth(
      header,
      rows.map((row) => row[column]),
    ),
  )
  const render = (cells: readonly string[]): string =>
    cells
      .map((cell, column) =>
        column === 0 || column >= PRUNE_HEADERS.length
          ? cell.padEnd(widths[column])
          : cell.padStart(widths[column]),
      )
      .join('  ')
      .trimEnd()

  return [render(headers), ...rows.map(render)].join('\n')
}

function pruneExitCode(outcome: PruneReport): number {
  if (outcome.failed.length > 0) return 1
  if (outcome.candidates.length > 0 && outcome.deleted.length === 0)
    return EXIT_PRUNABLE
  return 0
}

function reportCited(
  heading: string,
  entries: readonly CitedUnit[],
  note: string,
): void {
  if (entries.length === 0) return
  logStep(heading)
  pipeOutput(pruneTable([...PRUNE_HEADERS, 'named by'], entries.map(citedRow)))
  logInfo(note)
}

function reportPrune(outcome: PruneReport, emitJson: boolean): number {
  const exit = pruneExitCode(outcome)

  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return exit
  }

  intro('canon records prune-tmp')

  if (outcome.candidates.length === 0) {
    logStep('Prunable')
    logInfo(`none, older than ${plural(outcome.olderThan, 'day')}`)
  } else {
    logStep(outcome.deleted.length > 0 ? 'Deleted' : 'Prunable')

    pipeOutput(pruneTable(PRUNE_HEADERS, outcome.candidates.map(pruneRow)))

    if (outcome.deleted.length === 0) logInfo('Re-run with --write to delete.')
  }

  const deleted = new Set(outcome.deleted)
  reportCited(
    'Named by a record, deleted',
    outcome.cited.filter((entry) => deleted.has(entry.path)),
    'Deleted, since each path was passed.',
  )
  reportCited(
    'Named by a record, kept',
    outcome.cited.filter((entry) => !deleted.has(entry.path)),
    'Kept by --write unless its own path is passed.',
  )

  if (outcome.skipped.length > 0) {
    logStep('Skipped')
    for (const entry of outcome.skipped)
      logInfo(`${entry.path}: ${entry.reason}`)
  }

  if (outcome.failed.length > 0) {
    logStep('Failed')
    for (const entry of outcome.failed)
      logWarn(`${entry.path}: ${entry.message}`)
  }

  outro()
  return exit
}

async function runPush(opts: BackupCommandOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await pushRecords(root)

  if (!outcome.ok)
    return reportRefusal('canon records push', outcome, opts.json ?? false)

  const skipped = outcome.skipped.map(
    (entry) =>
      `skipped, not backed up: ${entry.path} (${formatBytes(entry.bytes)})`,
  )

  if (opts.json ?? false) {
    for (const line of skipped) process.stderr.write(`${line}\n`)
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  intro('canon records push')
  logStep('Staged')
  logInfo(
    `${outcome.folders.length} folder(s), ${outcome.changed} path(s) changed`,
  )
  if (outcome.firstSeen.length > 0) {
    logWarn(`first seen: ${outcome.firstSeen.join(', ')}`)
  }
  for (const path of outcome.added) logInfo(`added: ${path}`)
  if (outcome.dropped.length > 0) {
    logWarn(
      `excluded but still tracked, removed from the history going forward: ${outcome.dropped.join(', ')}`,
    )
  }
  for (const line of skipped) logWarn(line)
  if (skipped.length > 0) {
    logInfo(
      'move each out of the record folders, such as into .canon/tmp/, or shrink it',
    )
  }
  logStep(outcome.pushed ? 'Pushed' : 'Nothing to push')
  logInfo(
    outcome.commit
      ? `records at ${outcome.commit}`
      : 'no records committed yet',
  )
  outro()
  return 0
}

async function runPull(opts: BackupCommandOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await pullRecords(root)

  if (!outcome.ok)
    return reportRefusal('canon records pull', outcome, opts.json ?? false)

  if (opts.json ?? false) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  intro('canon records pull')
  logStep('Fetched')
  logInfo(`records at ${outcome.commit}`)
  logStep('Written')
  logInfo(`${outcome.files} file(s) across ${outcome.folders.length} folder(s)`)
  outro()
  return 0
}

/**
 * Reports a refusal from any of the three verbs that carry one. The parameter
 * is structural rather than their outcome union, since the three refusal
 * vocabularies are separate lists and naming them all would grow with each verb.
 */
function reportRefusal(
  banner: string,
  outcome: {
    readonly reason: string
    readonly message: string
    readonly blocked?: readonly unknown[]
    readonly refusedSince?: string
    readonly overdue?: boolean
  },
  emitJson: boolean,
): number {
  if (emitJson) {
    process.stderr.write(`${outcome.message}\n`)
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        reason: outcome.reason,
        message: outcome.message,
        ...(outcome.blocked ? { blocked: outcome.blocked } : {}),
        ...(outcome.refusedSince
          ? { refusedSince: outcome.refusedSince, overdue: outcome.overdue }
          : {}),
      })}\n`,
    )
    return 1
  }

  // A setup refusal's later lines are commands to copy, so they carry no result marker.
  const [reason, ...rest] = outcome.message.split('\n')

  intro(banner)
  logStep('Refused')
  logError(reason)
  if (outcome.refusedSince) {
    const since = `refused since ${outcome.refusedSince.slice(0, 10)}`
    if (outcome.overdue) logWarn(`${since}, overdue: the backup has stopped`)
    else logInfo(since)
  }
  if (rest.length > 0) pipeOutput(rest.join('\n'))
  outro()
  return 1
}

async function runValidate(
  kind: string,
  record: string | undefined,
  opts: ValidateCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!isRecordKind(kind)) {
    return report(
      {
        ok: false,
        reason: 'unknown-kind',
        message: `Not a record kind: ${kind}. Expected one of: ${RECORD_KINDS.join(', ')}.`,
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())

  // A plan named with or without its extension is one record, so both read the bare stem.
  const stem = record?.replace(/\.md$/, '')

  return report(await validateWithStacks(root, kind, stem), emitJson, root)
}

/** The session this command runs in, whose transcript says which pages it was shown. */
function callingSession(): CallingSession {
  const { sessionId } = callerIdentity()
  return {
    id: sessionId,
    transcript:
      sessionId === null
        ? null
        : (locateTranscript(sessionId)?.transcript ?? null),
  }
}

/**
 * Appends the plans findings that read across files. They sit in the command
 * layer because `src/records/` sits below `src/tasks/`.
 */
async function validateWithStacks(
  root: string,
  kind: RecordKind,
  record: string | undefined,
): Promise<ValidateOutcome> {
  const outcome = await validateRecords(root, kind, record, callingSession())
  if (!outcome.ok || kind !== 'plans') return outcome

  const live = await readLivePlans(root)
  const across = [...stackFindings(live), ...fanInFindings(live)]

  return {
    ...outcome,
    findings: [
      ...outcome.findings,
      ...(record === undefined
        ? across
        : across.filter((found) => found.record === `${record}.md`)),
    ],
  }
}

function report(
  outcome: ValidateOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    // The bare write keeps JSON mode from reporting the reason on stdout alone.
    if (emitJson) {
      process.stderr.write(`${outcome.message}\n`)
      process.stdout.write(
        `${JSON.stringify({
          ok: false,
          reason: outcome.reason,
          message: outcome.message,
        })}\n`,
      )
      return 1
    }

    intro('canon records validate')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        kind: outcome.kind,
        records: outcome.records,
        findings: outcome.findings,
        structure: outcome.structure,
        ...(outcome.evidence && { evidence: outcome.evidence }),
        ...(outcome.coverage && { coverage: outcome.coverage }),
        ...(outcome.unread && { unread: outcome.unread }),
        ...(outcome.length && { length: outcome.length }),
      })}\n`,
    )
  } else {
    intro('canon records validate')
    logStep(outcome.kind)
    logInfo(`${outcome.records} record(s) read`)

    logStep(outcome.findings.length === 0 ? 'Clean' : 'Findings')
    if (outcome.findings.length === 0) {
      logInfo('every record matches the shape its standard fixes')
    } else {
      for (const found of outcome.findings) logWarn(describe(found))
    }

    if (outcome.structure.length > 0) {
      logStep('Structure, reported and never in the exit')
      for (const entry of outcome.structure) logInfo(describeStructure(entry))
    }

    if (outcome.evidence && outcome.evidence.length > 0) {
      logStep('Evidence, reported and never in the exit')
      for (const found of outcome.evidence) logInfo(describe(found))
    }

    if (outcome.coverage && outcome.coverage.length > 0) {
      logStep('Coverage, reported and never in the exit')
      for (const found of outcome.coverage) logInfo(describe(found))
    }

    if (outcome.unread && outcome.unread.length > 0) {
      logStep('Unread, reported and never in the exit')
      for (const line of describeUnread(outcome.unread)) logInfo(line)
    }

    if (outcome.length) {
      logStep('Length, reported and never in the exit')
      for (const entry of outcome.length) {
        const log = entry.over ? logWarn : logInfo
        log(describeLength(entry))
      }
    }
    outro()
  }

  return outcome.findings.length > 0 ? EXIT_FINDINGS : 0
}

function describe(found: Finding): string {
  const scope = found.record === found.subject ? '' : `${found.record}: `
  return `${scope}${found.subject} ${found.message}`
}

/**
 * One line per unread page, and one per reason nothing was compared, since a
 * run over the whole folder meets the same reason on nearly every plan.
 */
function describeUnread(unread: readonly Finding[]): string[] {
  const gaps = Map.groupBy(
    unread.filter((found) => found.kind === 'context-uncompared'),
    (found) => found.message,
  )

  return [
    ...unread.filter((found) => found.kind === 'context-unread').map(describe),
    ...[...gaps.values()].map((plans) =>
      plans.length === 1
        ? describe(plans[0])
        : `${plans.length} plans: ${plans[0].subject} ${plans[0].message}`,
    ),
  ]
}

function describeLength(entry: RecordLength): string {
  const verdict = entry.over ? 'over the cap' : 'within the cap'
  return `${entry.record}: ${entry.words} of ${entry.cap} words, ${verdict}`
}

function describeStructure(entry: StructureFinding): string {
  const scope = entry.record === entry.subject ? '' : `${entry.record}/`
  return `${entry.criterion} ${scope}${entry.subject}:${entry.line} ${entry.message}`
}

async function runOrdinal(
  kind: string,
  slug: string,
  opts: OrdinalCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!isOrdinalKind(kind)) {
    return reportRefusal(
      'canon records ordinal',
      {
        reason: 'unknown-kind',
        message: `Not an ordinal-bearing kind: ${kind}. Expected one of: ${ORDINAL_KINDS.join(', ')}.`,
      },
      emitJson,
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const claim = opts.claim ?? false

  if (!claim) {
    const next = String((await highestOrdinal(root)) + 1).padStart(2, '0')

    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, root, kind, slug, ordinal: next, claimed: false })}\n`,
      )
    } else {
      intro('canon records ordinal')
      logStep('Next')
      logInfo(`${next}-${slug} (report only, pass --claim to create it)`)
      outro()
    }

    return 0
  }

  return reportOrdinal(root, await claimOrdinal(root, kind, slug), emitJson)
}

function reportOrdinal(
  root: string,
  outcome: ClaimOutcome,
  emitJson: boolean,
): number {
  if (!outcome.ok) {
    if (emitJson) {
      process.stderr.write(`${outcome.message}\n`)
      process.stdout.write(
        `${JSON.stringify({
          ok: false,
          reason: outcome.reason,
          message: outcome.message,
          lastOrdinal: outcome.lastOrdinal,
        })}\n`,
      )
      return EXIT_CONTENDED
    }

    intro('canon records ordinal')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return EXIT_CONTENDED
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, ...outcome, claimed: true })}\n`,
    )
  } else {
    intro('canon records ordinal')
    logStep('Claimed')
    logInfo(outcome.path)
    outro()
  }

  return 0
}
