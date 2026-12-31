import { relative } from 'node:path'
import { type Command } from 'commander'
import {
  type ArchiveOutcome,
  archiveTask,
  type DeclineOutcome,
  declineTask,
  deciderFor,
  type InboundRelink,
  type PlanMove,
  type RelinkFailure,
} from '@/tasks/archive'
import { type FoldOutcome, foldTask } from '@/tasks/fold'
import { groupToken } from '@/tasks/validate'
import {
  intro,
  logAdd,
  logError,
  logInfo,
  logRemove,
  logStep,
  logWarn,
  outro,
  pipeOutput,
} from '@/cli/ui'
import { mainWorktreeRoot } from '@/git/worktree'

interface ArchiveCommandOptions {
  readonly json?: boolean
  readonly pullRequest?: string
  readonly root?: string
}

interface DeclineCommandOptions {
  readonly by?: string
  readonly json?: boolean
  readonly reason?: string
  readonly root?: string
}

interface FoldCommandOptions {
  readonly into?: string
  readonly json?: boolean
  readonly root?: string
}

async function runArchive(
  task: string | undefined,
  opts: ArchiveCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (task && opts.pullRequest) {
    return report(
      {
        ok: false,
        reason: 'bad-input',
        message: 'Name a task or a pull request, not both.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  if (!task && !opts.pullRequest) {
    return report(
      {
        ok: false,
        reason: 'bad-input',
        message:
          'No task named. Pass a filename stem or --pull-request <number>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())

  if (opts.pullRequest && !/^\d+$/.test(opts.pullRequest)) {
    return report(
      {
        ok: false,
        reason: 'bad-input',
        message: `Not a pull request number: ${opts.pullRequest}`,
        detail: [],
      },
      emitJson,
      root,
    )
  }

  const outcome = await archiveTask(
    root,
    task
      ? { kind: 'stem', stem: task }
      : { kind: 'pull-request', number: Number(opts.pullRequest) },
  )

  return report(outcome, emitJson, root)
}

function report(
  outcome: ArchiveOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (emitJson) {
    process.stdout.write(`${JSON.stringify(recordFor(outcome, root))}\n`)
    return outcome.ok ? 0 : 1
  }

  intro('canon tasks archive')

  if (!outcome.ok) {
    logStep('Refused')
    logError(outcome.message)
    if (outcome.detail.length > 0) pipeOutput(outcome.detail.join('\n'))
    if (outcome.slice) {
      logStep('Slice plan archived')
      logPlanMoves([outcome.slice], root)
    }
    outro()
    return 1
  }

  logStep('Archived')
  logRemove(relative(root, outcome.from))
  logAdd(relative(root, outcome.to))
  logPlanMoves(outcome.plans, root)
  if (outcome.ready) {
    logRemove(relative(root, outcome.ready.from))
    logAdd(relative(root, outcome.ready.to))
    logInfo('retargeted the Ready: line')
  }
  if (outcome.priorityRowRemoved) logInfo('cleared the ordering row')
  if (outcome.backlogRowRemoved) logInfo('cleared the backlog row')
  logRelinked(outcome.relinked, outcome.relinkFailed, root)
  if (outcome.indexRegenerated) logInfo('regenerated index.md')
  if (outcome.cut > 0) logInfo(`${outcome.cut} outcome(s) cut`)
  for (const check of outcome.operatorChecks) logInfo(check)
  outro()

  return 0
}

function logPlanMoves(plans: readonly PlanMove[], root: string): void {
  for (const plan of plans) {
    logRemove(relative(root, plan.from))
    logAdd(relative(root, plan.to))
  }
  if (plans.length > 0) logInfo('retargeted the Plan: line')
}

function logRelinked(
  relinked: readonly InboundRelink[],
  failed: readonly RelinkFailure[],
  root: string,
): void {
  if (relinked.length > 0) {
    const links = relinked.reduce((sum, entry) => sum + entry.links, 0)
    logInfo(`repointed ${links} link(s) in ${relinked.length} file(s)`)
  }

  for (const failure of failed) {
    logWarn(
      `could not repoint ${relative(root, failure.file)}: ${failure.message}`,
    )
  }
}

function relinkFailedFor(
  failed: readonly RelinkFailure[],
  root: string,
): readonly { readonly file: string; readonly message: string }[] {
  return failed.map((failure) => ({
    file: relative(root, failure.file),
    message: failure.message,
  }))
}

function relinkedFor(
  relinked: readonly InboundRelink[],
  root: string,
): readonly { readonly file: string; readonly links: number }[] {
  return relinked.map((entry) => ({
    file: relative(root, entry.file),
    links: entry.links,
  }))
}

function planMovesFor(
  plans: readonly PlanMove[],
  root: string,
): readonly { readonly from: string; readonly to: string }[] {
  return plans.map((plan) => ({
    from: relative(root, plan.from),
    to: relative(root, plan.to),
  }))
}

function recordFor(
  outcome: ArchiveOutcome,
  root: string,
): Record<string, unknown> {
  if (!outcome.ok) {
    return {
      ok: false,
      reason: outcome.reason,
      message: outcome.message,
      detail: outcome.detail,
      ...(outcome.slice
        ? { slice: planMovesFor([outcome.slice], root)[0] }
        : {}),
    }
  }

  return {
    ok: true,
    task: outcome.stem,
    from: relative(root, outcome.from),
    to: relative(root, outcome.to),
    priorityRowRemoved: outcome.priorityRowRemoved,
    backlogRowRemoved: outcome.backlogRowRemoved,
    indexRegenerated: outcome.indexRegenerated,
    plans: planMovesFor(outcome.plans, root),
    ready: outcome.ready
      ? {
          from: relative(root, outcome.ready.from),
          to: relative(root, outcome.ready.to),
        }
      : null,
    closed: outcome.closed,
    cut: outcome.cut,
    operatorChecks: outcome.operatorChecks,
    relinked: relinkedFor(outcome.relinked, root),
    relinkFailed: relinkFailedFor(outcome.relinkFailed, root),
  }
}

async function runDecline(
  task: string,
  opts: DeclineCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!opts.reason) {
    return reportDecline(
      {
        ok: false,
        reason: 'bad-input',
        message: 'No reason named. Pass --reason <text>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const by = deciderFor(opts.by)

  if (!by) {
    return reportDecline(
      {
        ok: false,
        reason: 'bad-input',
        message:
          'Empty decider. Pass --by <name> or omit it to record operator.',
        detail: [],
      },
      emitJson,
      root,
    )
  }

  const outcome = await declineTask(root, task, opts.reason, by)

  return reportDecline(outcome, emitJson, root)
}

function reportDecline(
  outcome: DeclineOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (emitJson) {
    process.stdout.write(`${JSON.stringify(declineRecordFor(outcome, root))}\n`)
    return outcome.ok ? 0 : 1
  }

  intro('canon tasks decline')

  if (!outcome.ok) {
    logStep('Refused')
    logError(outcome.message)
    if (outcome.detail.length > 0) pipeOutput(outcome.detail.join('\n'))
    outro()
    return 1
  }

  logStep('Declined')
  logRemove(relative(root, outcome.from))
  logAdd(relative(root, outcome.to))
  logPlanMoves(outcome.plans, root)
  if (outcome.priorityRowRemoved) logInfo('cleared the ordering row')
  if (outcome.backlogRowRemoved) logInfo('cleared the backlog row')
  logRelinked(outcome.relinked, outcome.relinkFailed, root)
  if (outcome.indexRegenerated) logInfo('regenerated index.md')
  outro()

  return 0
}

function declineRecordFor(
  outcome: DeclineOutcome,
  root: string,
): Record<string, unknown> {
  if (!outcome.ok) {
    return {
      ok: false,
      reason: outcome.reason,
      message: outcome.message,
      detail: outcome.detail,
    }
  }

  return {
    ok: true,
    task: outcome.stem,
    from: relative(root, outcome.from),
    to: relative(root, outcome.to),
    priorityRowRemoved: outcome.priorityRowRemoved,
    backlogRowRemoved: outcome.backlogRowRemoved,
    indexRegenerated: outcome.indexRegenerated,
    plans: planMovesFor(outcome.plans, root),
    relinked: relinkedFor(outcome.relinked, root),
    relinkFailed: relinkFailedFor(outcome.relinkFailed, root),
  }
}

async function runFold(
  task: string,
  opts: FoldCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false

  if (!opts.into) {
    return reportFold(
      {
        ok: false,
        reason: 'bad-input',
        message: 'No lead named. Pass --into <task>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())

  return reportFold(await foldTask(root, task, opts.into), emitJson, root)
}

function reportFold(
  outcome: FoldOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (emitJson) {
    if (outcome.ok) warnAfterFold(outcome, root)
    process.stdout.write(`${JSON.stringify(foldRecordFor(outcome, root))}\n`)
    return outcome.ok ? 0 : 1
  }

  intro('canon tasks fold')

  if (!outcome.ok) {
    logStep('Refused')
    logError(outcome.message)
    if (outcome.detail.length > 0) pipeOutput(outcome.detail.join('\n'))
    outro()
    return 1
  }

  logStep(`Folded into ${outcome.into}`)
  logRemove(relative(root, outcome.declined.from))
  logAdd(relative(root, outcome.declined.to))
  for (const body of outcome.outcomes) logInfo(`added ${body}`)
  for (const body of outcome.alreadyPresent) logInfo(`already there: ${body}`)
  for (const issue of outcome.issues) logInfo(`added issue #${issue}`)
  for (const plan of outcome.plans) logInfo(`linked plan ${plan}`)
  for (const session of outcome.sessions) logInfo(`added session ${session}`)
  if (outcome.findings) logInfo('copied the findings')
  logInfo(
    `lead row ${outcome.board.moved ? '' : 'not moved, '}${outcome.board.note}`,
  )
  warnAfterFold(outcome, root)
  outro()

  return 0
}

/** What a person still has to act on, on stderr in both modes. */
function warnAfterFold(
  outcome: Extract<FoldOutcome, { ok: true }>,
  root: string,
): void {
  for (const stem of outcome.waiting) {
    logWarn(
      `${stem} still waits on ${outcome.stem}. Reword it with: canon tasks block ${stem} "<what it waits on now>"`,
    )
  }
  if (outcome.waitedOn && !outcome.board.next) {
    const reword =
      outcome.board.from === 'In flight'
        ? 'It is in flight, where a row has no Waiting on cell.'
        : `If it now waits on that too, run: canon tasks block ${outcome.into} "<what it waits on now>"`
    logWarn(
      `${outcome.stem} was waiting on "${outcome.waitedOn}", which ${outcome.into} does not say. ${reword}`,
    )
  }
  if (outcome.board.next) {
    logWarn(
      `${outcome.into} has no row on the board, so place it with: ${outcome.board.next}`,
    )
  }
  for (const failure of outcome.declined.relinkFailed) {
    logWarn(
      `could not repoint ${relative(root, failure.file)}: ${failure.message}`,
    )
  }
}

function foldRecordFor(
  outcome: FoldOutcome,
  root: string,
): Record<string, unknown> {
  if (!outcome.ok) {
    return {
      ok: false,
      reason: outcome.reason,
      message: outcome.message,
      detail: outcome.detail,
    }
  }

  const { board, declined } = outcome
  return {
    ok: true,
    task: outcome.stem,
    into: outcome.into,
    path: relative(root, outcome.path),
    outcomes: outcome.outcomes,
    alreadyPresent: outcome.alreadyPresent,
    issues: outcome.issues,
    plans: outcome.plans,
    sessions: outcome.sessions,
    findings: outcome.findings,
    waiting: outcome.waiting,
    waitedOn: outcome.waitedOn ?? null,
    board: {
      ...board,
      from: board.from === undefined ? null : groupToken(board.from),
    },
    declined: declineRecordFor(declined, root),
  }
}

export function registerArchive(tasks: Command): void {
  tasks
    .command('archive')
    .description(
      'Move a shipped task and its plan out of the board and clear its ordering',
    )
    .argument('[task]', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--pull-request <number>',
      'Select the task naming this pull request',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It takes a task from .canon/tasks/ or from .canon/tasks/backlog/, and',
        '`backlogRowRemoved` is true when the task left the backlog.',
        '',
        'The task carries each plan its Plan: line links when no other live',
        'task cites that plan, and the archived task keeps a working pointer',
        'at each new path. A plan several tasks share stays where it is.',
        '',
        'The ready folder the task names moves to .canon/ready/archive/ with its',
        'plan, and the Ready: line and the plan path to it are retargeted. A',
        'folder that does not resolve, or a destination already taken, moves',
        'nothing and refuses nothing.',
        '',
        'With --pull-request, it refuses earlier-slice when a later number is',
        'listed, and pending-branch while a Pending branch: line names a branch',
        'whose own pull request is not recorded yet. A stem skips both.',
        '',
        'On an earlier-slice or open-outcomes refusal from --pull-request, the',
        'slice plan whose derived branch is the pull request head, read through',
        'gh, moves to the plans archive and the task stays open. The record',
        'names it under `slice`.',
        '',
        'Refusals, read off `reason`:',
        '  no-board        the repository holds no `.canon/tasks/` board',
        '  no-match        no task matches the selector, and none in the archive',
        '                  still has a row, which this would finish clearing',
        '  ambiguous       more than one task matches the selector',
        '  no-outcomes     the task carries no outcomes to check',
        '  open-outcomes   an outcome is still unchecked',
        '  earlier-slice   `--pull-request` names a number that is not the last on',
        '                  the task',
        '  pending-branch  a `Pending branch:` line names a branch whose pull',
        '                  request is not recorded yet',
        '  bad-input       a malformed selector',
        '',
        'Exit codes:',
        '  0  the task was archived',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon tasks archive v28.1-trigger-escalation',
        '  canon tasks archive --pull-request 673 --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: ArchiveCommandOptions) => {
      process.exitCode = await runArchive(task, opts)
    })

  tasks
    .command('decline')
    .description(
      'Move a task decided against into .canon/tasks/declined/, recording why',
    )
    .argument('<task>', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--reason <text>', 'Why the task was decided against')
    .option('--by <name>', 'Who decided, defaulting to operator')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Unlike archive, decline carries no outcome-state gate: a task can be',
        'decided against at any outcome state, and the two never share a',
        'refusal set since they answer different questions. A parked task is',
        'declined straight from .canon/tasks/backlog/.',
        '',
        'Refusals, read off `reason`:',
        '  no-board   the repository holds no `.canon/tasks/` board',
        '  no-match   no task matches the selector',
        '  ambiguous  more than one task matches the selector',
        '  bad-input  a missing `--reason`, or a blank `--by`',
        '',
        'Exit codes:',
        '  0  the task was declined',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon tasks decline v28.1-trigger-escalation --reason "superseded by v30.2" # canon-allow-reference: illustrates the stem-selection form, not a citation of a real task',
        '  canon tasks decline v28.1-trigger-escalation --reason "no longer needed" --by Alex --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string, opts: DeclineCommandOptions) => {
      process.exitCode = await runDecline(task, opts)
    })

  tasks
    .command('fold')
    .description('Move what a row holds onto a lead row, then retire the row')
    .argument('<task>', 'Stem of the row to fold, as in v28.2-trigger-copy')
    .helpOption('-h, --help', 'Show this help message')
    .option('--into <task>', 'Stem of the lead row that takes it over')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'The lead gains each open outcome, the findings, the issue numbers, the',
        'plan link, and the recorded sessions, skipping what it already holds.',
        'The row is then declined with the reason "Folded into <lead>".',
        '',
        'Struck outcomes, the opening text, and any Groundwork: or Intake: line',
        'stay on the retired row. The lead row is refreshed, and moves to',
        '## Up next when it sat under ## Needs a plan and now links a plan.',
        '',
        'The lead is written first. After a stop halfway, run the same command',
        'again to finish the move.',
        '',
        'The record names each row whose Waiting on cell blocks on the folded',
        "one under `waiting`, and the folded row's own cell under `waitedOn`",
        'when the lead does not hold the same. No cell is reworded. A lead with',
        'no row gets the command that places it under `board.next`.',
        '',
        'Refusals, read off `reason`, each writing nothing:',
        '  no-board         the repository holds no `.canon/tasks/` board',
        '  no-match         either task is not live on the board',
        '  ambiguous        more than one task matches a name',
        '  bad-input        a missing `--into`, or a row folded into itself',
        '  started          the row is in flight, or holds a branch, a pull',
        '                   request, or a ticked outcome',
        '  plans-differ     the two rows link different plans',
        '  no-outcomes      the lead has no `## Outcomes` section to add to',
        '  unreadable-line  an outcome, Issue:, or Sessions: line would not',
        '                   carry whole',
        '  unreadable-row   priority.md holds a line no command can place',
        '  board-busy       another board command holds the lock',
        '',
        'Exit codes:',
        '  0  the row was folded',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon tasks fold v28.2-trigger-copy --into v28.1-trigger-escalation # canon-allow-reference: illustrates the stem-selection form, not a citation of a real task',
        '',
      ].join('\n'),
    )
    .action(async (task: string, opts: FoldCommandOptions) => {
      process.exitCode = await runFold(task, opts)
    })
}
