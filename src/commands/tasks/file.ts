import { readFileSync } from 'node:fs'
import { type Command } from 'commander'
import { intro, logAdd, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import { collectText, reportRecord } from '@/commands/tasks/record'
import { mainWorktreeRoot } from '@/git/worktree'
import { day } from '@/records/size'
import { callerIdentity, resolveSessions, selfOf } from '@/sessions/resolve'
import { tasksDir } from '@/tasks/archive'
import { type FileOptions, type FileOutcome, fileNewTask } from '@/tasks/file'
import { addFinding, type FindingOutcome } from '@/tasks/finding'
import { lineWarning, refreshCommand } from '@/tasks/list-line'

interface FileCommandOptions extends Omit<FileOptions, 'outcomes' | 'checks'> {
  readonly outcome: readonly string[]
  readonly check: readonly string[]
  readonly json?: boolean
  readonly root?: string
}

interface FindingCommandOptions {
  readonly from?: string
  readonly json?: boolean
  readonly root?: string
}

/** A `-` with a terminal on stdin reads as no words rather than waiting. */
function textFrom(argument: string): string {
  if (argument !== '-') return argument
  return process.stdin.isTTY ? '' : readFileSync(0, 'utf8')
}

/** This session's roster name, undefined outside a session the roster lists. */
async function callerName(): Promise<string | undefined> {
  const roster = await resolveSessions()
  const own = selfOf(
    roster.kind === 'absent' ? [] : roster.sessions,
    callerIdentity(),
  )
  return own.kind === 'self' ? own.session.name : undefined
}

async function runFile(opts: FileCommandOptions): Promise<number> {
  const { json, root: given, outcome, check, problem, ...options } = opts
  const root = given ?? (await mainWorktreeRoot())
  const filed = await fileNewTask(
    root,
    {
      ...options,
      problem: textFrom(problem),
      outcomes: outcome,
      checks: check,
    },
    day(Date.now()),
  )

  return reportFile(filed, json ?? false, root)
}

function reportFile(
  outcome: FileOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks file', outcome, emitJson, root)
  }

  const stale = `The task list could not be refreshed. Read why with: ${refreshCommand(root, tasksDir(root))}`
  const faulty =
    outcome.lineFaults && lineWarning(root, outcome.path, outcome.lineFaults)
  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    if (faulty) process.stderr.write(`${faulty}\n`)
    if (!outcome.indexed) process.stderr.write(`${stale}\n`)
    return 0
  }

  intro('canon tasks file')
  logStep(outcome.stem)
  logAdd(outcome.path)
  logInfo(`task list line: ${outcome.line}`)
  for (const body of outcome.outcomes) logInfo(body)
  if (outcome.position !== null) {
    logInfo(`sits at ${outcome.position} under ${outcome.group}`)
  } else if (outcome.group !== null) {
    logInfo('sits on the backlog')
  }
  if (faulty) logWarn(faulty)
  if (outcome.next) logWarn(`It has no row yet. Place it with: ${outcome.next}`)
  if (!outcome.indexed) logWarn(stale)
  outro()
  return 0
}

async function runFinding(
  task: string,
  argument: string,
  opts: FindingCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await addFinding(root, task, textFrom(argument), {
    source: opts.from ?? (await callerName()),
    date: day(Date.now()),
  })

  return reportFinding(outcome, opts.json ?? false, root)
}

function reportFinding(
  outcome: FindingOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks finding', outcome, emitJson, root)
  }
  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return 0
  }

  intro('canon tasks finding')
  logStep(outcome.stem)
  if (outcome.action === 'unchanged') logInfo('already carries this line.')
  else logAdd(outcome.path)
  logInfo(outcome.line)
  outro()
  return 0
}

export function registerFile(tasks: Command): void {
  tasks
    .command('file')
    .description('File a task no plan describes yet and place it on the board')
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--title <text>', 'Task title, without its phase label')
    .requiredOption(
      '--problem <text>',
      'What is wrong or missing and who it affects, on one line, or - to read it on stdin. Its first sentence becomes the task list line',
    )
    .option(
      '--outcome <text>',
      'What done looks like, repeatable, defaulting to the title',
      collectText,
      [] as string[],
    )
    .option(
      '--check <text>',
      'An outcome only the operator can check, repeatable',
      collectText,
      [] as string[],
    )
    .option('--origin <words>', "The operator's words, kept as a finding")
    .option('--issue <numbers>', 'Issue numbers it closes, comma-separated')
    .option('--intake <folder>', 'Intake folder name it comes from')
    .option('--groundwork <folder>', 'Groundwork folder name it comes from')
    .option(
      '--group <group>',
      'needs-a-plan, last in the group, or backlog. Without it the task has no row',
    )
    .option('--waiting <text>', 'Waiting on cell, which needs-a-plan requires')
    .option('--slug <slug>', "File name words, defaulting to the title's")
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Claims a label, writes the task file, places it, and refreshes the task',
        'list. Name at least one of --origin, --issue, --intake, or --groundwork.',
        'File a task that has a plan with canon tasks from-plan.',
        '',
        'Beside other rows, --waiting says what the row ranks against, as in',
        "'Follows v28.1'. Move it afterwards with canon tasks move.",
        '',
        'The first sentence of --problem becomes the line the task list shows,',
        'so it has to say what is wrong on its own. One over 200 characters or',
        'naming two or more files is filed with a warning that says how to',
        'change it.',
        '',
        'With no --outcome the title stands in as one, and the outcomes of a',
        'later plan replace it. A refusal leaves no task file and no row behind,',
        'though the label it claimed may stay reserved.',
        '',
        'Pass - and a quoted heredoc for a problem holding a backtick or a $,',
        'since a shell expands both inside double quotes.',
        '',
        'Record fields: stem, path, outcomes as the task carries them, group',
        '(Needs a plan, backlog, or null), position (null off the board), indexed',
        '(false when the task list could not be refreshed), line (what the task',
        'list shows), lineFaults (long or file-names, absent when there is',
        'none), next (the command that places a task filed with no --group), and',
        'root.',
        '',
        'Refusals, read off `reason`:',
        '  no-origin        no origin named, or a folder that does not exist',
        '  bad-input        a text, --slug, --issue, --group, or --waiting that',
        '                   does not read',
        '  cell-long        --waiting renders wider than a board cell holds',
        '  unranked         --waiting names nothing the row ranks against',
        '  no-board         the project carries no .canon/tasks/',
        '  unreadable-row   priority.md holds a line no board command can place',
        '  board-busy       another board command holds the lock, so run it again',
        '  board-changed    priority.md changed during the call, so run it again',
        '  label-contended  five label claims lost, so run it again',
        '  write-failed     a file could not be written, with the error in message',
        '',
        'Exit codes:',
        '  0  the task is filed, and placed when --group was given',
        '  1  refused, with the reason on stderr and in the JSON record',
        '',
        'Examples:',
        "  canon tasks file --title 'Sort the rows' --problem 'Rows sit in file order.' --issue 412 --group backlog",
        "  canon tasks file --title 'Sort the rows' --problem - --origin 'sort these' --group needs-a-plan --waiting 'Follows v28.1' --json <<'TEXT'",
        '  `canon tasks list` prints rows in file order.',
        '  TEXT',
        '',
      ].join('\n'),
    )
    .action(async (opts: FileCommandOptions) => {
      process.exitCode = await runFile(opts)
    })

  tasks
    .command('finding')
    .description("Add one dated line under a task's Findings")
    .argument('<task>', 'Task file name without its extension')
    .argument('<text>', 'The finding on one line, or - to read it on stdin')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--from <source>',
      "Who saw it, defaulting to this session's roster name",
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Writes `- **<source>, <date>:** <text>` at the end of `## Findings`,',
        'making the section when the task has none. It finds the task on the',
        'board, in the backlog, or in the archive or declined folders. The same',
        'line added again writes nothing.',
        '',
        'Pass - and a quoted heredoc for text holding a backtick or a $, since',
        'a shell expands both inside double quotes.',
        '',
        'Record fields: action (added or unchanged), stem, path, line as the',
        'task carries it, and root.',
        '',
        'Refusals, read off `reason`:',
        '  no-board   the project carries no .canon/tasks/',
        '  no-match   no task has that full name',
        '  ambiguous  several tasks start with that name',
        '  bad-input  empty text, text over several lines, or a bad --from',
        '  no-source  no --from, and the roster does not list this session',
        '',
        'Exit codes:',
        '  0  the task carries the line',
        '  1  refused, with the reason on stderr and in the JSON record',
        '',
        'Examples:',
        "  canon tasks finding v28.1-trigger-escalation 'The hook fires twice'",
        "  canon tasks finding v28.1-trigger-escalation 'Keep both' --from operator",
        "  canon tasks finding v28.1-trigger-escalation - --json <<'TEXT'",
        '  `canon sync` drops $HOME from the path',
        '  TEXT',
        '',
      ].join('\n'),
    )
    .action(async (task: string, text: string, opts: FindingCommandOptions) => {
      process.exitCode = await runFinding(task, text, opts)
    })
}
