import { relative } from 'node:path'
import type { Command } from 'commander'
import {
  type AgreeWritten,
  type Agreement,
  type NamedItems,
  recordAgreement,
} from '@/intake/agree'
import {
  type AnswerOutcome,
  answerItems,
  type IntakeRefused,
  type ListOutcome,
  listFolders,
  type ReadOutcome,
  readFolder,
  refuse,
  type Selection,
} from '@/intake/folder'
import {
  type BaselineOutcome,
  type CheckOutcome,
  checkDrive,
  type DriveFindings,
  type DriveRefused,
  recordBaseline,
  type UnrunScenario,
} from '@/intake/drive-check'
import { type IssuesRead, readFolderIssues } from '@/intake/issues'
import { isUnread } from '@/intake/items'
import { type OverviewWritten, writeOverview } from '@/intake/overview'
import {
  intro,
  logAdd,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  pipeOutput,
} from '@/cli/ui'
import { mainWorktreeRoot } from '@/git/worktree'
import { isReach } from '@/tasks/approval'

/**
 * A selection as the command line spells it, splitting on the first `=`. The
 * label accepts a letter suffix, and everything after the separator is the
 * answer, so one carrying its own `=` survives intact.
 */
const SELECTION = /^(\d+[a-z]*)=([\s\S]*)$/i

interface ListCommandOptions {
  readonly json?: boolean
  readonly unread?: boolean
  readonly root?: string
}

interface FolderCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

interface AgreeCommandOptions extends FolderCommandOptions {
  readonly group?: string
  readonly apart?: boolean
  readonly item?: readonly string[]
  readonly reach?: string
}

interface DriveCheckCommandOptions {
  readonly baseline?: boolean
  readonly json?: boolean
  readonly root?: string
}

interface AnswerCommandOptions {
  readonly cluster?: string
  readonly json?: boolean
  readonly root?: string
  readonly set?: readonly string[]
  readonly decided?: readonly string[]
}

const LABEL = /^\d+[a-z]*$/i

/** Items as `agree` spells them, a cluster file and its labels, such as `01-forms.md=1,3a`. */
const NAMED_ITEMS = /^(\d+-[\w.-]+)=(\d+[a-z]*(?:\s*,\s*\d+[a-z]*)*)$/i

/** A name a `Bundle <name>:` row can carry and a reader can take back out. */
const GROUP_NAME = /^[^:\r\n]*\S[^:\r\n]*$/

export function register(program: Command): void {
  const intake = program
    .command('intake')
    .description('Read and answer intake folders in .canon/intake/')
    .helpOption('-h, --help', 'Show this help message')

  intake
    .command('list')
    .description('List intake folders, or the items one folder holds')
    .argument('[slug]', 'Intake folder name, as in toolkit-overview')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--unread',
      'Keep only what is unread, as folders carrying one or as empty slots',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Intake root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-intake       the project holds no intake folder',
        '  no-folder       no folder matches the slug',
        '  ambiguous-slug  a bare slug matches more than one ordinal-prefixed',
        '                  folder, all named in `detail`',
        '',
        'Exit codes:',
        '  0  the folders or items were listed',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'With no slug it reports per-folder counts. With one it reports every',
        'item grouped by the cluster file holding it. An empty answer slot',
        'means unread and never agreement, so a count is the report and no',
        'verb here decides one.',
        '',
        'An item carrying no answer slot is counted apart from both, since the',
        'answer verb cannot reach it and folding it into either count hides a',
        'file that needs fixing.',
        '',
        'An answer opening on the word "sketch" is a pending pick, reported as',
        '`pendingPick` on each item. It is answered and decides nothing.',
        '',
        'An item whose Fix or Worth it line names a rendered-surface file and',
        'whose Drawn line cites no path is reported as `undrawn`, which the',
        'answer verb refuses until the drawing is recorded.',
        '',
        'Examples:',
        '  canon intake list',
        '  canon intake list toolkit-overview --unread --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string | undefined, opts: ListCommandOptions) => {
      process.exitCode = await runList(slug, opts)
    })

  intake
    .command('answer')
    .description("Write selections into a cluster's answer slots")
    .argument('<slug>', 'Intake folder name, as in toolkit-overview')
    .helpOption('-h, --help', 'Show this help message')
    .option('--cluster <file>', 'Cluster file the items live in')
    .option(
      '--set <item=answer>',
      'Answer to land on an item, repeatable',
      collectSelection,
      [] as string[],
    )
    .option(
      '--decided <item>',
      "Accept the decision an item's Decided: field points at, repeatable",
      collectSelection,
      [] as string[],
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Intake root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-intake       the project holds no intake folder',
        '  no-folder       no folder matches the slug',
        '  ambiguous-slug  a bare slug matches more than one ordinal-prefixed',
        '                  folder, all named in `detail`',
        '  no-cluster      the cluster file named does not exist',
        '  no-item         the item number named does not exist in the cluster',
        '  answered        the item already carries an answer other than a',
        '                  pending pick',
        '  undecided       a --decided item carries no Decided: field, or its',
        "                  pointer reaches no decision in this folder's",
        '                  evidence/drive-log.md',
        '  undrawn         the item names a rendered-surface file in its Fix or',
        '                  Worth it line and its Drawn line cites no path, and',
        '                  the answer neither opens nor fills a pending pick',
        '  bad-input       a malformed command line, such as no selection, an empty',
        '                  answer, or two answers for one item, an item under',
        '                  both --set and --decided among them',
        '',
        'Exit codes:',
        '  0  every named item now carries its answer',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Items are numbered per cluster file, so a selection names the cluster',
        'and the number together. One call writes one cluster, which is what',
        'keeps a batch from racing on the file every selection shares.',
        '',
        'An item already carrying an answer is refused rather than overwritten.',
        'A filled slot is a decision already made. The exception is a pending',
        'pick, an answer opening on the word "sketch", which either flag fills.',
        '',
        '--decided writes "ok, as decided in drive-log finding <nn>", so the',
        'slot names the decision it accepts. Any refusal writes no slot.',
        '',
        'Examples:',
        '  canon intake answer toolkit-overview --cluster 05-coverage.md --set 3=ok',
        '  canon intake answer toolkit-overview --cluster 05-coverage.md --set 3=ok --set 4="not worth it" --json',
        '  canon intake answer app-drive-1-0 --cluster 02-forms.md --decided 1 --decided 2 --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string, opts: AnswerCommandOptions) => {
      process.exitCode = await runAnswer(slug, opts)
    })

  intake
    .command('overview')
    .description("Build a folder's overview from its items")
    .argument('<slug>', 'Intake folder name, as in toolkit-overview')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Intake root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Writes four sections of 00-overview.md and copies the rest through:',
        '  ## Clusters        the table of files, item counts, and open counts',
        '  ## Verdicts        the Suggested: and Answered: count lines',
        '  ## Ready           a row for each item to plan outside a bundle',
        '  ## Open questions  a link to each question still waiting',
        '',
        'Prose, headings, group rows, and reach lines inside those sections',
        'stay, and so do the Holds cell and the wording of a row or question',
        'that still applies. A row whose items are all settled or bundled, and a',
        'question already answered, are taken out and listed under `dropped`,',
        'as is the table row of a file that is gone and any words a person',
        'added to a count line. A file holding no item is left out.',
        '',
        'An item answered in words other than ok, plan, ask, later, or decline',
        'keeps the row it has and gets none of its own. One in no row is named',
        'under `unplaced`, for a person to place.',
        '',
        'A folder with no overview gets one, with its description and opening',
        'line left as <slots> to write. Its reach is never guessed at.',
        '',
        'Refusals, read off `reason`:',
        '  no-intake       the project holds no intake folder',
        '  no-folder       no folder matches the slug',
        '  ambiguous-slug  a bare slug matches more than one folder',
        '  no-item         the folder holds no item',
        '  unreadable      a section is one this command would lose text from,',
        '                  such as a table with other columns, a group row',
        '                  naming no item, or a section that appears twice',
        '  busy            another command held the overview throughout',
        '  changed         the overview was edited while this ran',
        '',
        'Exit codes:',
        '  0  the overview matches its items, with `written` false on no change',
        '  1  refused with nothing written, the reason on stderr or in the record',
        '',
        'Examples:',
        '  canon intake overview toolkit-overview',
        '  canon intake overview toolkit-overview --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string, opts: FolderCommandOptions) => {
      process.exitCode = await runOverview(slug, opts)
    })

  intake
    .command('agree')
    .description(
      'Record a group the operator agreed to, or how far their yes goes',
    )
    .argument('<slug>', 'Intake folder name, as in toolkit-overview')
    .helpOption('-h, --help', 'Show this help message')
    .option('--group <name>', 'Ship the named items together under this name')
    .option('--apart', 'Keep the named items as separate rows')
    .option(
      '--item <cluster=labels>',
      'Items the group holds, as in 01-forms.md=1,3a, repeatable',
      collectSelection,
      [] as string[],
    )
    .option('--reach <reach>', 'How far the yes goes: rows, plans, or builds')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Intake root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Writes under ## Ready in 00-overview.md, dated today. It writes only',
        'what it is passed, so pass the words the operator gave and never a',
        'grouping or a reach they did not.',
        '',
        '--group takes out the own row of each item it names. A bundle nobody',
        'agreed to gives way to --group and --apart alike, and an item left out',
        'of a group gets its own row. --apart keeps every own row. --reach',
        'counts every item in the folder and adds a line below any older one,',
        'and the newest line wins.',
        '',
        'Refusals, read off `reason`:',
        '  no-intake       the project holds no intake folder',
        '  no-folder       no folder matches the slug',
        '  ambiguous-slug  a bare slug matches more than one folder',
        '  no-overview     the folder has no 00-overview.md yet',
        '  no-item         an item named does not exist',
        '  unread          an item named, or any item under --reach, has no',
        '                  answer yet',
        '  undecided       an item named waits on a pick',
        '  declined        an item named was answered with a decline',
        '  grouped         an item named already sits in an agreed row',
        '  unreadable      ## Ready holds a group or reach line no reader can',
        '                  parse, or a reach dated later than today',
        '  busy            another command held the overview throughout',
        '  changed         the overview was edited while this ran',
        '  bad-input       a malformed command line, such as nothing to record,',
        '                  a group of one item, or a name already taken',
        '',
        'Exit codes:',
        '  0  recorded, with `written` false when the reach already stood',
        '  1  refused with nothing written, the reason on stderr or in the record',
        '',
        'Examples:',
        '  canon intake agree toolkit-overview --group forms --item 01-forms.md=1,3 --item 02-nav.md=2',
        '  canon intake agree toolkit-overview --apart --item 01-forms.md=4 --json',
        '  canon intake agree toolkit-overview --reach plans --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string, opts: AgreeCommandOptions) => {
      process.exitCode = await runAgree(slug, opts)
    })

  intake
    .command('issues')
    .description('List what still holds each GitHub issue in a folder open')
    .argument('<slug>', 'Intake folder name, as in toolkit-overview')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Intake root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Pairs each issue an item heading closes on, as in (#12), with that',
        "item's answer and with every task whose Issue: line carries it, live,",
        'archived, or declined. It reads the folder and the board alone and',
        'never asks GitHub, so an issue closed there still lists here.',
        '',
        'What holds an issue, read off `holds` on each item and task:',
        '  a live task citing it',
        '  an item unread, waiting on a pick, or answered ask or later',
        '  an accepted item, while fewer tasks cite the issue than its',
        '  accepted items need, an agreed group counting as one',
        '',
        'A task carrying no Issue: line is not seen, so an accepted item may',
        'already have shipped under one. Read the board before trusting a hold',
        'on an item alone.',
        '',
        'An issue nothing holds rests on that count too. Two tasks that both',
        'cover one item read as covering two, so match each accepted item to',
        'its own task before closing the issue.',
        '',
        'Refusals, read off `reason`:',
        '  no-intake       the project holds no intake folder',
        '  no-folder       no folder matches the slug',
        '  ambiguous-slug  a bare slug matches more than one folder',
        '',
        'Exit codes:',
        '  0  the issues were listed, held or not',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon intake issues feedback-triage',
        '  canon intake issues feedback-triage --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string, opts: FolderCommandOptions) => {
      process.exitCode = await runIssues(slug, opts)
    })

  intake
    .command('drive-check')
    .description(
      'Check an app drive against its goals, the checkout, and its evidence',
    )
    .argument('<slug>', 'Intake folder name, as in app-drive-1-0')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--baseline',
      'Record the main checkout status before the drive, rather than check',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Project root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'With --baseline it stores the main checkout status at',
        '.canon/tmp/app-drive/<slug>/baseline.json, any ordinal dropped from',
        'the slug, so it runs before the intake folder exists. Without it, it',
        'reads drive.json in the intake folder and fails the drive on:',
        '  unmapped         a ## Goals bullet the record carries no entry for',
        '  unreasoned       a goal marked not-driven with no reason',
        '  unknown          an entry naming no goal the requirements hold',
        '  unscripted       a script under [drive] in canon/config/app.toml',
        '                   that a persona did not run, or skipped with no',
        '                   reason, read for the target drive.json names from',
        '                   [drive.targets.<name>], or from app-drive.toml in',
        '                   a project that has not moved',
        '  changed          a checkout path that differs from the baseline',
        '  strayEvidence    an evidence path outside the folder evidence/',
        '  missingEvidence  an evidence path that holds no file',
        '  worktreeLeft     the drive worktree the record names, still on disk,',
        '                   where null records a drive of the live app',
        '  undrawn          a finding in evidence/drive-log.md, decided or not,',
        '                   with no Drawn path and no skipped reason, a passed',
        '                   entry aside',
        '  uncaptured       a drive whose log names a Board and draws a finding,',
        '                   with no evidence/baseline/00-current image',
        '  skippedVisible   a Drawn skip on a finding whose intake item names a',
        '                   rendered-surface file in its Fix or Worth it line',
        '  behavior         a ## Behavior row in canon/DESIGN.md with no',
        '                   behaviors entry, one not-driven with no reason, or',
        '                   an entry naming no row, each prefixed unmapped,',
        '                   unreasoned, or unknown',
        '',
        'A goal matches by its text with any bold label and trailing period',
        'dropped, and a Behavior row by its Surface and Behavior cells read the',
        'same way. A project with no design record or no Behavior section has',
        'no rows. A changed path is named and never reverted.',
        '',
        'A driven scripts entry states an unrun list, empty when every',
        'scenario ran, each scenario with a reason. The check lists each',
        'one under unrun, on a clean or a failed check, and fails none.',
        '',
        'Read `reason` off the record: `recorded` for a baseline, `clean` or',
        '`failed` for a check, and a refusal otherwise.',
        '',
        'Refusals, read off `reason`:',
        '  no-intake        the project holds no intake folder',
        '  no-folder        no folder matches the slug',
        '  ambiguous-slug   a bare slug matches more than one folder',
        '  bad-input        the slug could leave the scratch folder',
        '  no-record        the folder carries no drive.json',
        '  bad-record       drive.json does not parse or breaks its shape,',
        '                   such as a driven script with no unrun list or',
        '                   an unrun scenario with no reason, or names a',
        '                   target the config does not hold',
        '  bad-config       the [drive] config does not parse, or its',
        '                   scripts or personas is not a list of strings',
        '  no-requirements  the project carries no requirements record',
        '  no-baseline      no baseline was recorded for the slug',
        '  unreadable-tree  git cannot read the main checkout status',
        '',
        'Exit codes:',
        '  0  the baseline was recorded, or the drive is clean',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  the drive failed, with every finding in the record',
        '',
        'Examples:',
        '  canon intake drive-check app-drive-1-0 --baseline --json',
        '  canon intake drive-check app-drive-1-0 --json',
        '',
      ].join('\n'),
    )
    .action(async (slug: string, opts: DriveCheckCommandOptions) => {
      process.exitCode = await runDriveCheck(slug, opts)
    })
}

function collectSelection(value: string, previous: string[]): string[] {
  return [...previous, value]
}

async function runList(
  slug: string | undefined,
  opts: ListCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())

  if (slug === undefined) {
    return reportList(
      await listFolders(root),
      emitJson,
      root,
      opts.unread ?? false,
    )
  }

  return reportFolder(
    await readFolder(root, slug),
    emitJson,
    root,
    opts.unread ?? false,
  )
}

async function runAnswer(
  slug: string,
  opts: AnswerCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!opts.cluster) {
    return reportRefusal(
      'canon intake answer',
      {
        ok: false,
        reason: 'bad-input',
        message: 'No cluster named. Pass --cluster <file>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const raw = opts.set ?? []
  const decided = opts.decided ?? []

  if (raw.length === 0 && decided.length === 0) {
    return reportRefusal(
      'canon intake answer',
      {
        ok: false,
        reason: 'bad-input',
        message:
          'No selection given. Pass --set <item>=<answer> or --decided <item>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const selections: Selection[] = []
  const invalid: string[] = []

  for (const entry of raw) {
    const match = SELECTION.exec(entry)
    const answer = match?.[2].trim()

    if (!match || !answer) {
      invalid.push(entry)
      continue
    }

    selections.push({ label: match[1].toLowerCase(), answer })
  }

  for (const entry of decided) {
    if (!LABEL.test(entry)) invalid.push(entry)
  }

  if (invalid.length > 0) {
    return reportRefusal(
      'canon intake answer',
      {
        ok: false,
        reason: 'bad-input',
        message: `Not an item and answer: ${invalid.join(', ')}`,
        detail: invalid,
      },
      emitJson,
      process.cwd(),
    )
  }

  const accepted = decided.map((label) => label.toLowerCase())
  const duplicated = [
    ...selections.map((selection) => selection.label),
    ...accepted,
  ].filter((label, index, all) => all.indexOf(label) !== index)

  if (duplicated.length > 0) {
    return reportRefusal(
      'canon intake answer',
      {
        ok: false,
        reason: 'bad-input',
        message: `Two answers for item ${[...new Set(duplicated)].join(', ')}.`,
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await answerItems(
    root,
    slug,
    opts.cluster,
    selections,
    accepted,
  )

  return reportAnswer(outcome, emitJson, root)
}

/** The local day, since a record is stamped beside answers a person dates by their own clock. */
function today(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

async function runOverview(
  slug: string,
  opts: FolderCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await writeOverview(root, slug, today())

  return outcome.ok
    ? reportOverview(outcome, emitJson, root)
    : reportRefusal('canon intake overview', outcome, emitJson, root)
}

/** Reads the command line into an agreement, or says what is wrong with it. */
function readAgreement(opts: AgreeCommandOptions): Agreement | string {
  const { group, apart = false, item = [], reach } = opts

  if (group !== undefined && apart) return 'Pass --group or --apart, not both.'
  const grouping = group !== undefined || apart
  if (!grouping && reach === undefined) {
    return 'Nothing to record. Pass --group, --apart, or --reach.'
  }
  if (group !== undefined && !GROUP_NAME.test(group)) {
    return 'A group name is one line of text with no colon.'
  }
  if (reach !== undefined && !isReach(reach)) {
    return `Not a reach: ${reach}. Pass rows, plans, or builds.`
  }
  if (grouping !== item.length > 0) {
    return grouping
      ? 'No item named. Pass --item <cluster=labels>.'
      : 'An --item needs --group or --apart beside it.'
  }

  const items: NamedItems[] = []
  for (const entry of item) {
    const match = NAMED_ITEMS.exec(entry.trim())
    if (!match) return `Not a cluster and its items: ${entry}`
    items.push({
      file: match[1],
      labels: match[2].split(',').map((label) => label.trim()),
    })
  }

  return {
    ...(grouping ? { group: { name: group?.trim(), items } } : {}),
    ...(reach === undefined ? {} : { reach }),
  }
}

async function runAgree(
  slug: string,
  opts: AgreeCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())
  const agreement = readAgreement(opts)
  const outcome =
    typeof agreement === 'string'
      ? refuse('bad-input', agreement)
      : await recordAgreement(root, slug, agreement, today())

  return outcome.ok
    ? reportAgree(outcome, emitJson, root)
    : reportRefusal('canon intake agree', outcome, emitJson, root)
}

async function runIssues(
  slug: string,
  opts: FolderCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await readFolderIssues(root, slug)

  return outcome.ok
    ? reportIssues(outcome, emitJson, root)
    : reportRefusal('canon intake issues', outcome, emitJson, root)
}

async function runDriveCheck(
  slug: string,
  opts: DriveCheckCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())

  if (opts.baseline) {
    return reportBaseline(await recordBaseline(root, slug), emitJson, root)
  }

  return reportDriveCheck(await checkDrive(root, slug), emitJson, root)
}

function reportRefusal(
  title: string,
  refused: IntakeRefused | DriveRefused,
  emitJson: boolean,
  root: string,
): number {
  // The bare write keeps JSON mode from reporting the reason on stdout alone.
  if (emitJson) {
    process.stderr.write(`${refused.message}\n`)
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        root,
        reason: refused.reason,
        message: refused.message,
        detail: refused.detail,
      })}\n`,
    )
    return 1
  }

  intro(title)
  logStep('Refused')
  logError(refused.message)
  if (refused.detail.length > 0) pipeOutput(refused.detail.join('\n'))
  outro()

  return 1
}

function reportList(
  outcome: ListOutcome,
  emitJson: boolean,
  root: string,
  unreadOnly: boolean,
): number {
  if (!outcome.ok) {
    return reportRefusal('canon intake list', outcome, emitJson, root)
  }

  // Malformed items count over every folder, since an unanswerable item has no unread count.
  const listed = unreadOnly
    ? outcome.folders.filter((folder) => folder.unread > 0)
    : outcome.folders

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, root, folders: listed })}\n`,
    )
    return 0
  }

  intro('canon intake list')
  logStep(listed.length > 0 ? 'Folders' : 'No folders')

  for (const folder of listed) {
    logInfo(
      `${folder.slug}: ${folder.items} item(s), ${folder.open} open, ${folder.unread} unread`,
    )
  }

  const malformed = outcome.folders.filter((folder) => folder.malformed > 0)

  if (malformed.length > 0) {
    logStep('Carrying no answer slot')
    for (const folder of malformed) {
      logWarn(
        `${folder.slug}: ${folder.malformed} item(s), which none of these verbs can answer`,
      )
    }
  }

  outro()

  return 0
}

function reportFolder(
  outcome: ReadOutcome,
  emitJson: boolean,
  root: string,
  unreadOnly: boolean,
): number {
  if (!outcome.ok) {
    return reportRefusal('canon intake list', outcome, emitJson, root)
  }

  const clusters = outcome.clusters
    .map((cluster) => ({
      cluster: cluster.cluster,
      items: unreadOnly ? cluster.items.filter(isUnread) : cluster.items,
    }))
    .filter((cluster) => cluster.items.length > 0)

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, root, slug: outcome.slug, clusters })}\n`,
    )
    return 0
  }

  intro('canon intake list')

  for (const cluster of clusters) {
    logStep(cluster.cluster)
    for (const item of cluster.items) {
      const state = isUnread(item) ? 'unread' : (item.answer ?? 'no slot')
      const pending = item.pendingPick ? 'pending pick: ' : ''
      const undrawn = item.undrawn ? ', undrawn' : ''
      logInfo(`${item.label}. ${item.title} (${pending}${state}${undrawn})`)
    }
  }

  if (clusters.length === 0) {
    logStep(unreadOnly ? 'Nothing unread' : 'No items')
  }

  outro()

  return 0
}

function reportAnswer(
  outcome: AnswerOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRefusal('canon intake answer', outcome, emitJson, root)
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        slug: outcome.slug,
        cluster: outcome.cluster,
        path: relative(root, outcome.path),
        answered: outcome.answered,
      })}\n`,
    )
    return 0
  }

  intro('canon intake answer')
  logStep('Answered')

  for (const entry of outcome.answered) {
    logInfo(`${entry.label}. ${entry.answer}`)
  }

  logAdd(relative(root, outcome.path))
  outro()

  return 0
}

function reportOverview(
  outcome: OverviewWritten,
  emitJson: boolean,
  root: string,
): number {
  const path = relative(root, outcome.path)

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root, path })}\n`)
    return 0
  }

  intro('canon intake overview')
  logStep(outcome.written ? 'Built' : 'Already up to date')
  logInfo(
    `${outcome.items} item(s), ${outcome.open} open, ${outcome.unread} unread`,
  )
  for (const row of outcome.dropped) logWarn(`Taken out: ${row}`)
  for (const item of outcome.unplaced) {
    logWarn(`Answered in other words and listed in no row: ${item}`)
  }
  if (outcome.created) logWarn('Its description and opening line are unwritten')
  logAdd(path)
  outro()

  return 0
}

function reportAgree(
  outcome: AgreeWritten,
  emitJson: boolean,
  root: string,
): number {
  const path = relative(root, outcome.path)

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root, path })}\n`)
    return 0
  }

  intro('canon intake agree')
  logStep(outcome.written ? 'Recorded' : 'Already recorded')
  for (const row of outcome.added) logInfo(row)
  for (const row of outcome.removed) logWarn(`Taken out: ${row}`)
  logAdd(path)
  outro()

  return 0
}

function reportIssues(
  outcome: IssuesRead,
  emitJson: boolean,
  root: string,
): number {
  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return 0
  }

  intro('canon intake issues')
  if (outcome.issues.length === 0) logStep('No item heading cites an issue')

  for (const { issue, held, items, tasks } of outcome.issues) {
    logStep(`#${issue}, ${held ? 'still held' : 'nothing holds it'}`)
    for (const item of items) {
      const line = `${item.cluster} item ${item.label}: ${item.call}`
      const why =
        item.call === 'plan' || item.call === 'other'
          ? 'matched to no task'
          : 'holds it'
      if (item.holds) logWarn(`${line}, ${why}`)
      else logInfo(line)
    }
    for (const task of tasks) {
      const line = `${task.path}: ${task.state}`
      if (task.holds) logWarn(`${line}, holds it`)
      else logInfo(line)
    }
  }
  outro()

  return 0
}

function reportBaseline(
  outcome: BaselineOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRefusal('canon intake drive-check', outcome, emitJson, root)
  }

  const path = relative(root, outcome.path)

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        slug: outcome.slug,
        reason: 'recorded',
        baseline: path,
        entries: outcome.entries,
      })}\n`,
    )
    return 0
  }

  intro('canon intake drive-check')
  logStep('Baseline')
  logInfo(`Recorded ${outcome.entries} status line(s).`)
  logAdd(path)
  outro()

  return 0
}

const FINDING_LABELS: Record<keyof DriveFindings, string> = {
  unmapped: 'Goals with no entry',
  unreasoned: 'Goals not driven, with no reason',
  unknown: 'Entries naming no goal',
  unscripted: 'Scripts a persona did not run, with no reason',
  changed: 'Changed in the checkout',
  strayEvidence: 'Evidence outside evidence/',
  missingEvidence: 'Evidence holding no file',
  worktreeLeft: 'Drive worktree still on disk',
  undrawn: 'Findings with nothing drawn',
  uncaptured: 'Board drive with no current-page capture',
  skippedVisible: 'Drawing skipped on a visible change',
  behavior: 'Behavior rows not driven',
}

/** Names each scenario a script could not reach, which never fails the check. */
function reportUnrun(unrun: readonly UnrunScenario[]): void {
  if (unrun.length === 0) return
  logStep('Scenarios not run')
  for (const { script, persona, scenario, reason } of unrun) {
    logWarn(`${script} (${persona}): ${scenario}. ${reason}`)
  }
}

function reportDriveCheck(
  outcome: CheckOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRefusal('canon intake drive-check', outcome, emitJson, root)
  }

  const code = outcome.reason === 'clean' ? 0 : 2

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        slug: outcome.slug,
        reason: outcome.reason,
        goals: outcome.goals,
        behaviors: outcome.behaviors,
        findings: outcome.findings,
        unrun: outcome.unrun,
      })}\n`,
    )
    return code
  }

  intro('canon intake drive-check')

  if (outcome.reason === 'clean') {
    logStep('Clean')
    logInfo(
      `${outcome.goals} goal(s) and ${outcome.behaviors} behavior row(s) mapped, the checkout untouched, the evidence in place, every finding drawn.`,
    )
    reportUnrun(outcome.unrun)
    outro()
    return code
  }

  for (const [key, label] of Object.entries(FINDING_LABELS)) {
    const list = outcome.findings[key as keyof DriveFindings]
    if (list.length === 0) continue
    logStep(label)
    for (const entry of list) logError(entry)
  }
  reportUnrun(outcome.unrun)
  outro()

  return code
}
