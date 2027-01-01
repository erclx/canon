import type { Command } from 'commander'
import {
  type AddInput,
  type AddOutcome,
  addPrompt,
  type ListOutcome,
  listPrompts,
  PROMPT_ROLES,
  type PromptRow,
  type RefreshOutcome,
  refreshPrompts,
  type RemoveOutcome,
  removePrompts,
  type UnreadDrift,
} from '@/dispatch/prompts'
import {
  type BuildersOutcome,
  startBuilders,
  type StartedBuilder,
} from '@/dispatch/builders'
import type { DriftUnread } from '@/dispatch/plan-drift'
import { type LinesOutcome, listSavedLines } from '@/dispatch/lines'
import {
  type HandoverDeps,
  type HandoverOutcome,
  type HandoverPull,
  prepareHandover,
} from '@/dispatch/handover'
import {
  type LaunchedOutcome,
  type LaunchedRow,
  type LaunchMatch,
  recordLaunched,
} from '@/dispatch/launched'
import { projectRoster } from '@/dispatch/roster'
import { type StartOutcome, startReviewer } from '@/dispatch/start'
import { intro, logError, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import { readEvidenceGate } from '@/commands/pr/gates'
import { openPullOf } from '@/commands/pr/list'
import {
  everyTouchedPath,
  listPullFiles,
  pullRefusalMessage,
  readPages,
  readPull,
} from '@/commands/pr/pull'
import { mainWorktreeRoot } from '@/git/worktree'

interface RootOptions {
  readonly json?: boolean
  readonly root?: string
}

interface AddOptions extends RootOptions {
  readonly role: string
  readonly model: string
  readonly effort: string
  readonly controller: string
  readonly pr?: readonly string[]
  readonly wave?: string
  readonly shared?: boolean
  readonly topic?: string
  readonly table?: string
  readonly log?: string
  readonly for?: string
  readonly plan?: string
  readonly planFirst?: boolean
  readonly anySize?: boolean
  readonly line?: readonly string[]
  readonly mergeOrder?: string
}

interface StartOptions extends RootOptions {
  readonly wave: string
  readonly role: string
  readonly model: string
  readonly effort: string
  readonly controller: string
  readonly another?: boolean
}

interface HandoverOptions extends RootOptions {
  readonly role: string
}

interface LinesOptions extends RootOptions {
  readonly role: string
}

interface RemoveOptions extends RootOptions {
  readonly wave?: string
  readonly shared?: boolean
  readonly topic?: string
  readonly pr?: string
  readonly role?: string
  readonly plan?: string
}

const REFUSALS_HELP = [
  'Refusals:',
  '  bad-input  a flag carries a value the queue cannot hold, --plan-first or',
  '             --any-size off a worker row, --any-size without --plan-first,',
  '             --plan-first on a task that already links a plan, or --plan',
  '             off a plain worker row, a reviewer row with neither --pr nor',
  '             --wave, --wave beside a task, --pr, or another role, or',
  '             --shared beside a task, --wave, --pr, or a role but planner,',
  '             --role judge with no --topic or no --table, --topic holding a',
  '             space or a slash, or --topic, --table, --log, or --for on',
  '             another role, or --role fixer with no --pr, one --pr twice, or',
  '             several --pr on another role',
  '  no-task    no live task under .canon/tasks/ matches the argument',
  '  no-plan    a plain worker row whose task links no plan file, links several',
  '             with no --plan naming one, or does not link the one named',
  '  claimed    a worker row whose branch a session, worktree, or ref holds',
  '  overlap    a queued fixer row already names one of the pull requests, so',
  '             remove that row or queue the numbers it lacks',
  '  malformed  a hand edit broke the prompts file, which is left as it is',
  '  malformed-launch',
  '             text under "## In every prompt" in launch.md is no one-line',
  '             list item, so nothing was written',
]

const EXIT_HELP = [
  'Exit codes:',
  '  0  the queue was read or written',
  '  1  refused, with the reason on stderr or in the JSON record',
]

function collect(value: string, previous: readonly string[] = []): string[] {
  return [...previous, value]
}

function report(
  command: string,
  outcome:
    | AddOutcome
    | ListOutcome
    | RemoveOutcome
    | RefreshOutcome
    | StartOutcome
    | BuildersOutcome
    | HandoverOutcome
    | LaunchedOutcome,
  emitJson: boolean,
  describe: () => void,
): number {
  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    if (!outcome.ok) console.error(outcome.message)
    return outcome.ok ? 0 : 1
  }

  intro(command)
  if (!outcome.ok) {
    reportRefusal(outcome)
    outro()
    return 1
  }

  describe()
  outro()

  return 0
}

function reportRefusal(outcome: {
  readonly reason: string
  readonly message: string
}): void {
  logStep(`Refused (${outcome.reason})`)
  logError(outcome.message)
}

function mergeLine(order: string | null, dropped: boolean): void {
  if (dropped) {
    logWarn(
      'No two queued worker plans share a file, so the merge order was dropped.',
    )
  } else if (order !== null) {
    logInfo(`Merge order: ${order}`)
  }
}

function refreshedLines(rows: readonly PromptRow[]): void {
  for (const row of rows) {
    const plan = row.plan === undefined ? '' : ` on ${row.plan}`
    logInfo(
      `Updated the lines in the ${row.role} prompt for ${row.label}${plan}.`,
    )
  }
}

const DRIFT_UNREAD: Record<DriftUnread, string> = {
  'no-plan': 'the plan file is missing',
  'no-commit': 'it opens no line with "Measured against `<commit>`"',
  'git-failed': 'git could not compare its commit with main',
}

function unreadDrift(rows: readonly UnreadDrift[]): void {
  for (const { plan, reason } of rows) {
    logWarn(
      `What main changed since ${plan} was not read, since ${DRIFT_UNREAD[reason]}.`,
    )
  }
}

/** A reviewer reads one pull request, and a fixer takes the whole list. */
function pullsOf({ role, pr }: AddOptions): Pick<AddInput, 'pr' | 'prs'> {
  if (pr === undefined) return {}

  return role === 'fixer' || pr.length > 1 ? { prs: pr } : { pr: pr[0] }
}

async function runAdd(
  task: string | undefined,
  opts: AddOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await addPrompt(root, {
    task,
    wave: opts.wave,
    shared: opts.shared,
    topic: opts.topic,
    table: opts.table,
    log: opts.log,
    designSession: opts.for,
    role: opts.role,
    model: opts.model,
    effort: opts.effort,
    controller: opts.controller,
    ...pullsOf(opts),
    plan: opts.plan,
    planFirst: opts.planFirst,
    anySize: opts.anySize,
    lines: opts.line,
    mergeOrder: opts.mergeOrder,
  })

  return report(
    'canon dispatch prompts add',
    outcome,
    opts.json ?? false,
    () => {
      if (!outcome.ok) return
      logStep(outcome.path)
      logInfo(
        `${outcome.action === 'added' ? 'Queued' : 'Replaced'} the ${outcome.prompt.role} prompt for ${outcome.prompt.label}.`,
      )
      if (outcome.prompt.name !== undefined) {
        logInfo(`Name the session ${outcome.prompt.name}.`)
      }
      mergeLine(outcome.mergeOrder, outcome.mergeOrderDropped)
      refreshedLines(outcome.refreshed)
      unreadDrift(outcome.driftUnread)
      for (const entry of outcome.dropped) {
        logWarn(
          `Dropped the ${entry.role} prompt for ${entry.label}, since ${entry.branch} is claimed.`,
        )
      }
      for (const entry of outcome.claimUnread) {
        // A branch always carries its type segment, and a label never does.
        logWarn(
          entry.includes('/')
            ? `The claim on ${entry} could not be read, so its row stays queued.`
            : `${entry} has no branch until its plan links, so its row stays queued.`,
        )
      }
    },
  )
}

function removalTarget(task: string | undefined, opts: RemoveOptions): string {
  if (opts.shared) return 'the shared planner'
  if (opts.topic !== undefined) return `the judge for ${opts.topic}`
  if (opts.pr !== undefined) return `the review fixer for #${opts.pr}`

  return task ?? `wave-${opts.wave}`
}

async function runRemove(
  task: string | undefined,
  opts: RemoveOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await removePrompts(root, {
    task,
    wave: opts.wave,
    shared: opts.shared,
    topic: opts.topic,
    prs: opts.pr === undefined ? undefined : [opts.pr],
    role: opts.role,
    plan: opts.plan,
  })

  return report(
    'canon dispatch prompts rm',
    outcome,
    opts.json ?? false,
    () => {
      if (!outcome.ok) return
      logStep(outcome.path)
      if (outcome.removed.length === 0) {
        const plan = opts.plan === undefined ? '' : ` on ${opts.plan}`
        const target = removalTarget(task, opts)
        logInfo(`Nothing queued for ${target}${plan}, so nothing was removed.`)
      }
      for (const entry of outcome.removed) {
        const plan = entry.plan === undefined ? '' : ` on ${entry.plan}`
        logInfo(`Removed the ${entry.role} prompt for ${entry.label}${plan}.`)
      }
      mergeLine(outcome.mergeOrder, outcome.mergeOrderDropped)
    },
  )
}

async function runRefresh(opts: RootOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await refreshPrompts(root)

  return report(
    'canon dispatch prompts refresh',
    outcome,
    opts.json ?? false,
    () => {
      if (!outcome.ok) return
      logStep(outcome.path)
      if (outcome.refreshed.length === 0) {
        logInfo('Every queued prompt already carries its current lines.')
      }
      refreshedLines(outcome.refreshed)
      unreadDrift(outcome.driftUnread)
      if (outcome.reordered) {
        logInfo('Moved the queued prompts back into the order of priority.md.')
      }
    },
  )
}

async function runList(opts: RootOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await listPrompts(root)

  return report(
    'canon dispatch prompts list',
    outcome,
    opts.json ?? false,
    () => {
      if (!outcome.ok) return
      logStep(outcome.path)
      if (outcome.prompts.length === 0) logInfo('No prompts waiting.')
      for (const prompt of outcome.prompts) {
        const branch = prompt.branch === undefined ? '' : ` on ${prompt.branch}`
        const name = prompt.name === undefined ? '' : ` as ${prompt.name}`
        const shared = prompt.shared === true ? ' (shared)' : ''
        logInfo(
          `${prompt.label} ${prompt.role}${shared}${branch}${name}: ${prompt.title}`,
        )
      }
      mergeLine(outcome.mergeOrder, false)
    },
  )
}

/** Prints the lines unframed, since a caller appends them to a prompt as is. */
function printLines(outcome: LinesOutcome, emitJson: boolean): number {
  if (emitJson) process.stdout.write(`${JSON.stringify(outcome)}\n`)
  if (outcome.ok) {
    if (!emitJson) {
      process.stdout.write(outcome.lines.map((line) => `${line}\n`).join(''))
    }
    return 0
  }

  if (emitJson) {
    console.error(outcome.message)
  } else {
    intro('canon dispatch lines')
    reportRefusal(outcome)
    outro()
  }

  return 1
}

async function runLines(opts: LinesOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())

  return printLines(await listSavedLines(root, opts.role), opts.json ?? false)
}

async function runStart(
  tasks: readonly string[],
  opts: StartOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const { wave, role, model, effort, controller, another } = opts
  const outcome = await startReviewer(root, {
    tasks,
    wave,
    role,
    model,
    effort,
    controller,
    another,
  })

  return report('canon dispatch start', outcome, opts.json ?? false, () => {
    if (!outcome.ok) return
    const { name, sessionId } = outcome.session
    logStep('Started')
    logInfo(`${name} (${sessionId})`)
    logInfo(`Recorded on ${outcome.recorded.join(', ')}.`)
  })
}

function startedRow({ task, session, inFlight }: StartedBuilder): void {
  logInfo(`${task} is built by ${session.name} (${session.sessionId}).`)
  if (!inFlight) {
    logInfo(`${task} has no row on the board, so nothing shows it in flight.`)
  }
}

async function runBuilders(
  tasks: readonly string[],
  opts: RootOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const emitJson = opts.json ?? false
  const outcome = await startBuilders(root, tasks)
  const code = report('canon dispatch builders', outcome, emitJson, () => {
    if (!outcome.ok) return
    logStep('Started')
    outcome.started.forEach(startedRow)
    unreadDrift(outcome.driftUnread)
  })
  if (!outcome.ok && 'started' in outcome && !emitJson) {
    outcome.started.forEach(startedRow)
    for (const { task } of outcome.unstarted) {
      logInfo(`${task} was not started, and stays queued.`)
    }
    unreadDrift(outcome.driftUnread)
  }

  return code
}

async function handoverPull(
  root: string,
  number: number,
): Promise<HandoverPull> {
  const read = await readPull(root, String(number))
  if (read.kind === 'refused') {
    const { reason } = read
    return { kind: 'refused', reason, message: pullRefusalMessage(read) }
  }

  return {
    kind: 'read',
    branch: read.row.head?.ref ?? '',
    state: read.row.state === 'open' ? 'open' : 'closed',
  }
}

function handoverDeps(root: string): HandoverDeps {
  return {
    pull: (number) => handoverPull(root, number),
    evidence: (number) => readEvidenceGate(root, String(number)),
    openPulls: async () => {
      const read = await readPages(
        root,
        'repos/{owner}/{repo}/pulls?state=open',
      )
      if (read.kind === 'refused') return undefined
      return read.rows
        .flatMap((row) => openPullOf(row) ?? [])
        .map(({ number, headRef }) => ({ number, branch: headRef }))
    },
    files: async (number) => {
      const files = await listPullFiles(root, number)
      return files === undefined ? undefined : everyTouchedPath(files)
    },
    roster: projectRoster(root),
  }
}

/** The message goes out bare, since the caller sends it as it is. */
async function runHandover(
  number: string,
  opts: HandoverOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const emitJson = opts.json ?? false
  const outcome = await prepareHandover(
    root,
    { number, role: opts.role },
    handoverDeps(root),
  )
  const code = report('canon dispatch handover', outcome, emitJson, () => {
    if (!outcome.ok) return
    const { reviewer, task } = outcome
    logStep(`#${outcome.pullRequest}, ${task}`)
    if (reviewer === null) {
      logWarn(`No live reviewer is recorded on ${task}, so start one first.`)
    } else {
      logInfo(`Send this to ${reviewer.name} (${reviewer.sessionId}).`)
    }
  })
  if (outcome.ok && !emitJson) process.stdout.write(`${outcome.message}\n`)

  return code
}

const MATCHED_BY: Record<LaunchMatch, string> = {
  branch: 'its branch',
  name: 'its queued name',
  command: 'the command in its log',
}

function launchedRow(row: LaunchedRow): void {
  const { task, session, picked, runs, runsAsPicked } = row
  logInfo(
    `${task} is built by ${session.name} (${session.sessionId}), told by ${MATCHED_BY[row.by]}.`,
  )
  const pick =
    picked === null
      ? 'the board holds no pick'
      : `${picked.model} at ${picked.effort} was picked`
  if (runsAsPicked === false) {
    logWarn(
      `${session.name} runs ${runs.model ?? 'an unread model'} at ${runs.effort ?? 'an unread effort'}, and ${pick}.`,
    )
  } else if (runsAsPicked === null) {
    logWarn(
      `What ${session.name} runs at could not be read in full, and ${pick}.`,
    )
  }
}

async function runLaunched(opts: RootOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await recordLaunched(root)

  return report('canon dispatch launched', outcome, opts.json ?? false, () => {
    if (!outcome.ok) return
    const { launched, several, waiting } = outcome
    logStep('Launched')
    if (launched.length === 0) logInfo('No new builder was found.')
    launched.forEach(launchedRow)
    for (const { task, sessions } of several) {
      const names = sessions
        .map(({ name, sessionId }) => `${name} (${sessionId})`)
        .join(', ')
      logWarn(`${task} was left alone, since several match it: ${names}.`)
    }
    for (const { task } of waiting) {
      logInfo(`${task} stays queued, since no live session runs it.`)
    }
  })
}

export function register(program: Command): void {
  const dispatch = program
    .command('dispatch')
    .description(
      "Start a wave's builders and reviewer, hand it pull requests, record builders started by hand, and manage the prompt queue and saved lines in .canon/dispatch/",
    )
    .helpOption('-h, --help', 'Show this help message')

  dispatch
    .command('lines')
    .description('Print the saved lines every prompt for one role ends with')
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--role <role>', `One of ${PROMPT_ROLES.join(', ')}`)
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It reads the list under "## In every prompt" in .canon/dispatch/launch.md',
        'and never writes. Append what it prints to a prompt started in the',
        'background, since a queued one already carries it. An item opening on',
        'Builders, Planner, Code reviewer, UI reviewer, Judge, or Review fixer and',
        'a colon reaches that role alone, without the name, and any other item',
        'reaches every role. A missing file or an empty list prints nothing and exits 0.',
        '',
        'Refusals:',
        '  bad-input         --role names no role',
        '  malformed-launch  text under the heading is no one-line list item, or a',
        '                    list item elsewhere in the file states no route',
        '',
        'Exit codes:',
        '  0  the lines were read, none included',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon dispatch lines --role worker',
        '  canon dispatch lines --role ui-reviewer --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: LinesOptions) => {
      process.exitCode = await runLines(opts)
    })

  dispatch
    .command('start')
    .description(
      "Start a wave's shared reviewer in the background and record it on every row",
    )
    .argument('<task...>', 'Each row of the wave, by task stem or label')
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--wave <n>', 'Wave the reviewer serves')
    .requiredOption('--role <role>', 'reviewer or ui-reviewer')
    .requiredOption('--model <model>', 'Model the session runs on')
    .requiredOption('--effort <effort>', 'Effort the session runs at')
    .requiredOption(
      '--controller <sessionId>',
      'Full sessionId of the controlling session',
    )
    .option(
      '--another',
      'Start a second reviewer beside a live one that is nearly full',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It runs claude --bg with the question tool off and the prompt a queued',
        '--wave row carries, saved lines included, under the name',
        'reviewer-<project>-wave<n> or reviewer-ui-<project>-wave<n>. Then it adds',
        "the session to each named row's Sessions: line. Record a row joining later",
        'with canon tasks session.',
        '',
        'The record carries session, with its name and sessionId, and recorded, the',
        'stems now naming it.',
        '',
        'Refusals, every one but the last two before anything starts:',
        '  bad-input         a flag carries a value no launch takes',
        '  no-task           no live task under .canon/tasks/ matches a row',
        '  malformed-launch  launch.md cannot be read, as canon dispatch lines says',
        '  no-roster         the live sessions could not be read',
        '  live              the wave has a live reviewer, named under session',
        '  launch-failed     claude printed no session id, so look for the name in',
        '                    canon sessions list before trying again',
        '  unrecorded        the session runs and is named under session, but the',
        '                    rows under left do not name it. Record each with canon',
        '                    tasks session, and never start it again',
        '',
        'Exit codes:',
        '  0  the reviewer started and every row names it',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon dispatch start v245.7 v245.8 --wave 10 --role reviewer \\',
        '    --model opus --effort high --controller <sessionId> --json',
        '  canon dispatch start v245.7 --wave 10 --role ui-reviewer --another \\',
        '    --model sonnet --effort high --controller <sessionId> --json',
        '',
      ].join('\n'),
    )
    .action(async (tasks: string[], opts: StartOptions) => {
      process.exitCode = await runStart(tasks, opts)
    })

  dispatch
    .command('builders')
    .description(
      'Start the queued builders of the rows named in the background and record each',
    )
    .argument('<task...>', 'Each row to start, by task stem or label')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Queue each row first with canon dispatch prompts add --role worker. This',
        'runs claude --bg with the question tool off on the model, effort, name, and',
        'prompt queued, with the lines launch.md saves brought up to date. A split',
        'task starts every plan it has queued.',
        '',
        'Every row is checked before anything starts, and one held row stops them',
        'all. It does not read whether two rows conflict or wait on each other.',
        '',
        "Each session goes on its task's Sessions: line, its row moves to In flight,",
        'and its prompt leaves the queue. A --plan-first row moves the same way and',
        'reads planning until its session links the plan it writes.',
        '',
        'The record carries started, each with task, plan, session, and inFlight,',
        'which is false on a plan-first row the board does not hold. A plan it could',
        'not compare with main is named under driftUnread, and its builder still',
        'starts.',
        '',
        'Refusals before anything starts:',
        '  held           rows that cannot start, each under held with a reason:',
        '                   no-prompt     no builder is queued for it',
        '                   no-plan       its plan is missing, archived, or changed',
        '                   open-plan     its plan still waits on the operator',
        '                   no-row        it is not under Up next or In flight',
        '                   live          a session of its name already runs',
        '                   claimed       its branch is already held',
        '                   claim-unread  whether it is held could not be read',
        '  no-task        no live task under .canon/tasks/ matches a row',
        '  no-board       priority.md is missing or could not be read',
        '  no-roster      the live sessions could not be read',
        '  malformed, malformed-launch',
        '                 a hand edit broke the prompts file or launch.md',
        '',
        'Refusals after a launch, with what did start under started:',
        '  launch-failed  claude printed no session id. That row and the ones after',
        '                 it are under unstarted, still queued. Look for its name in',
        '                 canon sessions list before trying again',
        '  unrecorded     the sessions under left run and were not written down in',
        '                 full. Run canon dispatch launched, or the commands the',
        '                 message names on a plan-first row, and never start them',
        '                 again',
        '',
        'Exit codes:',
        '  0  every builder started and was recorded',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon dispatch builders v251.3 v251.4 --json',
        '',
      ].join('\n'),
    )
    .action(async (tasks: string[], opts: RootOptions) => {
      process.exitCode = await runBuilders(tasks, opts)
    })

  dispatch
    .command('handover')
    .description(
      'Check a pull request and print the message that hands it to its reviewer',
    )
    .argument('<pr>', 'Pull request number')
    .helpOption('-h, --help', 'Show this help message')
    .option('--role <role>', 'reviewer or ui-reviewer', 'reviewer')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It writes nothing and sends nothing. The session that ran it sends the',
        'message to the reviewer named, adding what only that session knows.',
        '',
        'The row is the one task recording the number, or else linking the plan the',
        'branch builds. The worker is the live session holding the branch. The',
        'reviewer is the last one on the Sessions: line still alive, or null.',
        '',
        'The message for a reviewer names the row, the worker, the plan, a high',
        "risk with the plan's reason, the uncaptured paths, and the files other",
        'open pull requests also change. A ui-reviewer gets the row and the worker',
        'alone, since that pass reads no code.',
        '',
        'The record carries pullRequest, role, task, plan, branch, worker, reviewer,',
        'uncaptured, shared, and message. isEvidenceRead and isSharedRead read false',
        'when a check could not be made, which the message says too.',
        '',
        'Refusals:',
        '  bad-input         no pull request number, or --role reviews nothing',
        '  closed            the pull request is no longer open',
        '  no-task           no one task names it or the plan its branch builds',
        '  no-roster         the live sessions could not be read',
        '  evidence-owed     it owes its evidence comment, so send it back to the',
        '                    session under worker, null when none holds the branch',
        '  nothing-to-drive  --role ui-reviewer, and no box for a driver to run',
        '  no-pull, gh-failed',
        '                    GitHub holds no such number, or could not answer',
        '',
        'Exit codes:',
        '  0  the message was written',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon dispatch handover 4024 --json',
        '  canon dispatch handover 4024 --role ui-reviewer --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: HandoverOptions) => {
      process.exitCode = await runHandover(number, opts)
    })

  dispatch
    .command('launched')
    .description(
      'Record each builder the operator started by hand and move its row',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It reads every queued worker prompt, every row under Up next marked for a',
        'hand launch whose prompt an add already dropped, and every row In flight',
        'whose task links several plans, for a builder its Sessions: line lacks.',
        '',
        'Each is matched to a live session of this project by the branch it holds,',
        'then by its queued name, then by the launch command in its log. A plan-first',
        'row is matched by its branch alone, and the calling session never matches.',
        '',
        "A match goes on the task's Sessions: line, moves the row from Up next to In",
        'flight, and clears the queued prompt. Run it again at any time.',
        '',
        'The record carries three lists:',
        '  launched  each builder recorded, with task, plan, session, by, picked, and',
        '            runs. runsAsPicked is false on another model or effort, and null',
        '            when either could not be read, as before a first reply.',
        '            picked is null on a row the board holds no pick for',
        '  several   rows two or more live sessions match, left as they were',
        '  waiting   queued rows no live session runs, which stay queued',
        '',
        'Refusals:',
        '  malformed   a hand edit broke the prompts file',
        '  no-board    priority.md is missing or could not be read',
        '  no-roster   the live sessions could not be read',
        '  unrecorded  a builder was found and not written down, named under left with',
        '              the cause. The lists above still say what was done',
        '',
        'Exit codes:',
        '  0  every builder found was recorded, none included',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon dispatch launched',
        '  canon dispatch launched --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RootOptions) => {
      process.exitCode = await runLaunched(opts)
    })

  const prompts = dispatch
    .command('prompts')
    .description(
      'Queue, drop, refresh, and list the prompts an operator pastes by hand',
    )
    .helpOption('-h, --help', 'Show this help message')

  prompts
    .command('add')
    .description('Queue one session prompt for a task, replacing a queued one')
    .argument(
      '[task]',
      'Task stem or label, as in v199.6-dispatch-prompts-verb or v199.6, left out with --wave, --topic, --shared, or --role fixer',
    )
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--role <role>', `One of ${PROMPT_ROLES.join(', ')}`)
    .requiredOption(
      '--model <model>',
      'Model the operator launches the session on',
    )
    .requiredOption(
      '--effort <effort>',
      'Effort the operator launches the session at',
    )
    .requiredOption(
      '--controller <sessionId>',
      'Full sessionId of the controlling session',
    )
    .option(
      '--pr <number>',
      'Pull request a reviewer or ui-reviewer row reviews, required without --wave, or one a fixer row answers the review of, repeatable there',
      collect,
    )
    .option(
      '--wave <n>',
      'Queue one reviewer or ui-reviewer shared by a wave, in place of the task and --pr',
    )
    .option(
      '--shared',
      'Queue the one planner kept open for every row, in place of the task, with --role planner',
    )
    .option(
      '--topic <topic>',
      'Topic of the design session a judge row serves, in place of the task, with --role judge',
    )
    .option(
      '--table <path>',
      'Verdict file a judge row writes, required with --role judge',
    )
    .option(
      '--log <path>',
      'Drive log a judge row reads first, left out when there is none',
    )
    .option(
      '--for <sessionId>',
      'Full sessionId of a design session already running, which a judge row joins',
    )
    .option(
      '--plan <path>',
      'Linked plan a worker row builds, by path or slug, required when a task links several',
    )
    .option(
      '--plan-first',
      'Worker row that writes the task plan, then builds it, for a task with no plan',
    )
    .option(
      '--any-size',
      'Pass --any-size to a plan-first build, past its file bound and weight stop',
    )
    .option(
      '--line <text>',
      'One context line the plan does not carry, repeatable',
      collect,
    )
    .option(
      '--merge-order <text>',
      'Order the queued rows merge in, kept only while two worker plans share a file',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'A worker row runs /canon:auto-ship on the plan the task links, a planner',
        'row runs plan-change on the task, a reviewer row runs review-pr on --pr,',
        'and a ui-reviewer row runs review-ui on it. With --wave either reviewer',
        'row names no task and no pull request, sits under its own wave-<n>',
        'heading, and waits for the controller to message each number, so it can',
        'be queued before the first one opens.',
        '',
        'With --shared a planner row names no task and sits under "## planner:',
        'Shared planner". The session tells the controller it is ready, then',
        'plans each task the controller messages it and stays open. A second',
        '--shared replaces the first.',
        '',
        'A judge row names no task and sits under its own judge-<topic> heading.',
        'It runs role-judge on the rounds a design session sends it and writes its',
        'verdicts to --table. Pass --for when that session already runs, so the',
        'prompt names it.',
        '',
        'A fixer row names no task either and sits under its own fix-<number>',
        'heading. It runs review-address on each --pr in the order given, in the',
        'worktree its builder left. A second row on the same numbers replaces it.',
        '',
        'A worker row with --plan-first runs /canon:auto-ship --plan-first on the',
        'task instead, and takes its branch from the plan the task links once that',
        'session writes one, naming the row by label under claimUnread until then.',
        'Each fence carries the command, then Controller:, then each --line, then',
        'the lines saved under "## In every prompt" in .canon/dispatch/launch.md',
        'for its role. A saved line matching a --line appears once.',
        '',
        'A worker row whose plan opens a line with "Measured against `<commit>`"',
        'also names, after Controller:, each file the plan lists that main changed',
        'since that commit. It reads main as last fetched. A plan it could not',
        'compare is named under driftUnread, with no-commit, no-plan, or',
        'git-failed. Every add updates this line and the saved ones in the rows',
        'already queued, named under refreshed.',
        '',
        'A task and role already queued is replaced, so a retried call lands once,',
        'and so is a wave and role or a judge on one topic. A task split into',
        'several plans takes one worker row per plan, each queued with --plan, and',
        'a repeat replaces that plan alone.',
        '',
        'Rows follow the order of priority.md, and a row off the board goes last.',
        '',
        'Each row carries a Name: line and a name field, <role>-<project>-<slug>,',
        'the name a background launch passes to -n. The project is the root',
        'basename, the slug the plan slug for a worker, the task stem past its',
        'label for a planner or a plan-first worker, and the --pr number for a',
        'reviewer or wave<n> with --wave. A ui-reviewer row opens on reviewer-ui,',
        'a --shared planner takes the slug talk, and a judge takes its --topic. A',
        'fixer row opens on worker and takes the slug fix-<number>, every number in.',
        'The operator passes it to claude -n or /rename.',
        '',
        'Every add reads the claim on each worker branch, refusing a new row whose',
        'branch is held and dropping a queued one, named under dropped. A claim it',
        'cannot read keeps the row and names the branch under claimUnread.',
        '',
        ...REFUSALS_HELP,
        '',
        ...EXIT_HELP,
        '',
        'Examples:',
        '  canon dispatch prompts add v199.6 --role worker --model opus \\',
        '    --effort high --controller <sessionId> --json',
        '  canon dispatch prompts add v199.7 --role worker --plan-first \\',
        '    --model opus --effort high --controller <sessionId> --json',
        '  canon dispatch prompts add v199.8 --role worker --plan second-slice \\',
        '    --model opus --effort high --controller <sessionId> --json',
        '  canon dispatch prompts add v199.6 --role reviewer --pr 3230 \\',
        '    --model opus --effort high --controller <sessionId>',
        '  canon dispatch prompts add --wave 2 --role ui-reviewer \\',
        '    --model sonnet --effort high --controller <sessionId> --json',
        '  canon dispatch prompts add --shared --role planner \\',
        '    --model opus --effort high --controller <sessionId> --json',
        '  canon dispatch prompts add --role judge --topic logo \\',
        '    --table .canon/tmp/logo/judge.md --model opus --effort high \\',
        '    --controller <sessionId> --json',
        '  canon dispatch prompts add --role fixer --pr 3230 --pr 3231 \\',
        '    --model opus --effort medium --controller <sessionId> --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: AddOptions) => {
      process.exitCode = await runAdd(task, opts)
    })

  prompts
    .command('rm')
    .description("Drop a task's queued prompts once their sessions launched")
    .argument(
      '[task]',
      'Task stem or label, as in v199.6-dispatch-prompts-verb or v199.6, left out with --wave, --topic, --pr, or --shared',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--role <role>',
      `Drop one role alone, one of ${PROMPT_ROLES.join(', ')}`,
    )
    .option(
      '--wave <n>',
      "Drop a wave's shared reviewer rows, in place of the task",
    )
    .option('--shared', "Drop the shared planner's row, in place of the task")
    .option(
      '--topic <topic>',
      "Drop the judge's row for one topic, in place of the task",
    )
    .option(
      '--pr <number>',
      'Drop the fixer row naming one pull request, in place of the task',
    )
    .option(
      '--plan <path>',
      'Drop the worker row on one plan alone, by path or slug, for a split task',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'A task with nothing queued answers ok with an empty removed list. An',
        'emptied queue reads "No prompts waiting." with no lead line. Without',
        '--plan every worker row of a split task goes, so name the plan that',
        'launched to leave the other rows queued. The rows left follow the order',
        'of priority.md, and a row off the board goes last.',
        '',
        'Refusals:',
        '  bad-input  --role names no role, --plan off a worker row, none or more',
        '             than one of a task, --wave, --topic, --pr, and --shared,',
        '             --wave with a role but the two reviewers, --shared with a',
        '             role but planner, --topic with a role but judge, --topic',
        '             holding a space or a slash, --role judge with no --topic, or',
        '             --pr with a role but fixer, or --role fixer with no --pr',
        '  malformed  a hand edit broke the prompts file, which is left as it is',
        '',
        ...EXIT_HELP,
        '',
        'Examples:',
        '  canon dispatch prompts rm v199.6 --role worker',
        '  canon dispatch prompts rm v199.8 --role worker --plan second-slice',
        '  canon dispatch prompts rm --wave 2 --role reviewer',
        '  canon dispatch prompts rm --shared',
        '  canon dispatch prompts rm --topic logo',
        '  canon dispatch prompts rm --pr 3230',
        '  canon dispatch prompts rm v199.6 --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: RemoveOptions) => {
      process.exitCode = await runRemove(task, opts)
    })

  prompts
    .command('refresh')
    .description(
      'Update the saved lines and the changed-files line in every queued prompt',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Run it after a line under "## In every prompt" in',
        '.canon/dispatch/launch.md changes. Each fence ends on the lines its role',
        'takes, counted by the "Saved lines:" line above it, whose checksum refuses',
        'malformed on a fence edited by hand. Text a --line typed stays. The rows',
        'whose lines changed are named under refreshed.',
        '',
        'Run it after a merge too, since it rewrites the line naming the plan files',
        'main changed, or drops it once none did. It reads main as last fetched,',
        'and a plan it could not compare is named under driftUnread.',
        '',
        'Run it after a board move as well, since it puts the rows back in the order',
        'of priority.md and says so under reordered. A queue already up to date is',
        'left unwritten.',
        '',
        'Refusals:',
        '  malformed         a hand edit broke the prompts file',
        '  malformed-launch  text under the heading is no one-line list item',
        '',
        ...EXIT_HELP,
        '',
        'Examples:',
        '  canon dispatch prompts refresh',
        '  canon dispatch prompts refresh --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RootOptions) => {
      process.exitCode = await runRefresh(opts)
    })

  prompts
    .command('list')
    .description('Read the queued prompts, each worker row with its branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Repository root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'It reads and never writes. A missing file reads as an empty queue. Each',
        'worker row carries the plan and the branch its command derives, which',
        'the orchestrator watch matches against the session roster. A row carries',
        'its session name under name, absent on a row an older binary queued, and',
        'how many of its last lines were saved ones under savedLines. The shared',
        'planner row carries shared: true, and a judge row its topic. Rows read in',
        'the order of priority.md as of the last add, rm, or refresh.',
        '',
        'Refusals:',
        '  malformed  a hand edit broke the prompts file',
        '',
        ...EXIT_HELP,
        '',
        'Examples:',
        '  canon dispatch prompts list',
        '  canon dispatch prompts list --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RootOptions) => {
      process.exitCode = await runList(opts)
    })
}
