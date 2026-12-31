import { readFileSync } from 'node:fs'
import { type Command } from 'commander'
import { intro, logAdd, logInfo, logStep, outro } from '@/cli/ui'
import { reportRecord } from '@/commands/tasks/record'
import { mainWorktreeRoot } from '@/git/worktree'
import { day } from '@/records/size'
import { callerIdentity, resolveSessions, selfOf } from '@/sessions/resolve'
import { addFinding, type FindingOutcome } from '@/tasks/finding'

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
