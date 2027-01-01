import { relative } from 'node:path'
import { type Command } from 'commander'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { type BoardRefused, PLANNED_WAITING } from '@/tasks/board'
import { type ClosureOutcome, readClosure } from '@/tasks/closes'
import type { FileRefused } from '@/tasks/file'
import type { FindingRefused } from '@/tasks/finding'
import {
  type CloseOutcome,
  closeOutcomes,
  OUTCOME_PREFIX_PATTERN,
  type PlanOutcome,
  type PullRequestOutcome,
  recordPlan,
  type RecordRefused,
  type RecordSelector,
  recordPullRequest,
  recordSession,
  resolveSessionId,
  type RosterRow,
  type SessionOutcome,
} from '@/tasks/record'
import {
  type SplitOutcome,
  type SplitRefused,
  type SplitSuccess,
  splitTask,
} from '@/tasks/split'
import { lineWarning } from '@/tasks/list-line'
import { resolveSessions } from '@/sessions/resolve'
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
import { groupToken } from '@/tasks/validate'

/** Matches `trunk.ts`'s bound on a git subprocess this verb also shells out to. */
const GIT_TIMEOUT_MS = 10_000
const GH_TIMEOUT_MS = 10_000

const TRUNK_BRANCHES: readonly string[] = ['main', 'master']

interface PullRequestCommandOptions {
  readonly json?: boolean
  readonly plan?: string
  readonly root?: string
}

interface SessionCommandOptions {
  readonly json?: boolean
  readonly plan?: string
  readonly name?: string
  readonly root?: string
}

interface SplitCommandOptions {
  readonly keep?: string
  readonly json?: boolean
  readonly root?: string
}

interface PlanLinkCommandOptions {
  readonly add?: boolean
  readonly replace?: boolean
  readonly waiting?: string
  readonly json?: boolean
  readonly root?: string
}

interface OutcomeCommandOptions {
  readonly close?: readonly string[]
  readonly cut?: readonly string[]
  readonly add?: readonly string[]
  readonly addCheck?: readonly string[]
  readonly reword?: readonly string[]
  readonly reason?: string
  readonly json?: boolean
  readonly plan?: string
  readonly root?: string
}

interface ClosesCommandOptions {
  readonly branch?: string
  readonly json?: boolean
  readonly plan?: string
  readonly root?: string
}

/**
 * A comma list is a second spelling of a repeated flag, split here so every
 * check below sees one value per position. An empty segment is kept, so the
 * position check refuses it rather than closing what remains.
 */
function collectPosition(value: string, previous: string[]): string[] {
  return [...previous, ...value.split(',').map((segment) => segment.trim())]
}

/** An outcome text keeps its commas, so a repeat is the only way to name two. */
export function collectText(value: string, previous: string[]): string[] {
  return [...previous, value]
}

/**
 * Each added text becomes one outcome line under the prefix its flag names, so
 * an empty text or one spanning lines is refused rather than written as given.
 */
function additionsFor(
  outcomes: readonly string[],
  checks: readonly string[],
): readonly string[] | RecordRefused {
  const texts = [...outcomes, ...checks]
  const invalid = texts.filter(
    (text) => text.trim() === '' || /[\r\n]/.test(text),
  )

  if (invalid.length > 0) {
    return {
      ok: false,
      reason: 'bad-input',
      message:
        'An added outcome is one non-empty line. Pass its text to --add or --add-check.',
      detail: invalid,
    }
  }

  return [
    ...outcomes.map((text) => `Outcome: ${text.trim()}`),
    ...checks.map((text) => `Operator check: ${text.trim()}`),
  ]
}

/**
 * Each reword is `<position>=<text>`, split at the first `=` so the text keeps
 * any it holds. A bad position, a text empty once a prefix is dropped, or one
 * spanning lines is refused rather than written, the way an added text is.
 */
function rewordsFor(
  values: readonly string[],
): ReadonlyMap<number, string> | RecordRefused {
  const parsed = values.map((value) => {
    const at = value.indexOf('=')
    return at === -1
      ? { value, position: '', text: '' }
      : {
          value,
          position: value.slice(0, at).trim(),
          text: value.slice(at + 1),
        }
  })
  const invalid = parsed.filter(
    ({ position, text }) =>
      !/^\d+$/.test(position) ||
      text.trim().replace(OUTCOME_PREFIX_PATTERN, '') === '' ||
      /[\r\n]/.test(text),
  )

  if (invalid.length > 0) {
    return {
      ok: false,
      reason: 'bad-input',
      message:
        'A reword is <position>=<text>, with the text on one non-empty line. Pass it to --reword.',
      detail: invalid.map(({ value }) => value),
    }
  }

  return new Map(parsed.map(({ position, text }) => [Number(position), text]))
}

/**
 * Both record verbs name a task one of two ways, and naming it neither way or
 * both is the same refusal in each. It is `bad-input` rather than `ambiguous` or
 * `no-match`, since those describe the board and this the command line.
 */
function selectorFor(
  task: string | undefined,
  plan: string | undefined,
): RecordSelector | RecordRefused {
  if (task && plan) {
    return {
      ok: false,
      reason: 'bad-input',
      message: 'Name a task or a plan, not both.',
      detail: [],
    }
  }

  if (task) return { kind: 'stem', stem: task }
  if (plan) return { kind: 'plan', plan }

  return {
    ok: false,
    reason: 'bad-input',
    message: 'No task named. Pass a filename stem or --plan <slug>.',
    detail: [],
  }
}

async function runPullRequest(
  number: string,
  task: string | undefined,
  opts: PullRequestCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const selector = selectorFor(task, opts.plan)

  if ('ok' in selector) {
    return reportRecord(
      'canon tasks pull-request',
      selector,
      emitJson,
      process.cwd(),
    )
  }

  if (!/^\d+$/.test(number)) {
    return reportRecord(
      'canon tasks pull-request',
      {
        ok: false,
        reason: 'bad-input',
        message: `Not a pull request number: ${number}`,
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const branch = await workingBranch()
  const outcome = await recordPullRequest(
    root,
    selector,
    Number(number),
    branch ? [branch, ...(await formerNames(branch))] : [],
  )

  return reportPullRequest(outcome, emitJson, root)
}

async function runSession(
  sessionId: string,
  task: string | undefined,
  opts: SessionCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const selector = selectorFor(task, opts.plan)

  if ('ok' in selector) {
    return reportRecord(
      'canon tasks session',
      selector,
      emitJson,
      process.cwd(),
    )
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const resolved = await resolveSessionId(sessionId, liveRoster, {
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  })
  if (!resolved.ok) {
    return reportRecord('canon tasks session', resolved, emitJson, root)
  }

  const outcome = await recordSession(
    root,
    selector,
    resolved.sessionId,
    opts.name ?? resolved.name,
  )

  return reportSession(outcome, emitJson, root)
}

/** The live roster, empty when no session has registered yet. */
async function liveRoster(): Promise<readonly RosterRow[]> {
  const report = await resolveSessions()
  return report.kind === 'absent' ? [] : report.sessions
}

function reportSession(
  outcome: SessionOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks session', outcome, emitJson, root)
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        task: outcome.stem,
        path: relative(root, outcome.path),
        sessionId: outcome.sessionId,
        name: outcome.name,
        action: outcome.action,
        replaced: outcome.replaced,
        unwritten: outcome.unwritten,
      })}\n`,
    )
    return 0
  }

  intro('canon tasks session')
  logStep(outcome.action === 'unchanged' ? 'Already recorded' : 'Recorded')
  logInfo(`${outcome.stem} names ${outcome.name} (${outcome.sessionId})`)
  if (outcome.replaced !== undefined) logInfo(`was ${outcome.replaced}`)
  if (outcome.unwritten !== undefined) {
    logWarn(
      `kept that name over ${outcome.unwritten}, which would change the row's builder or sits on a line that does not parse`,
    )
  }
  if (outcome.action !== 'unchanged') logAdd(relative(root, outcome.path))
  outro()

  return 0
}

const RENAME_PATTERN = /^Branch: renamed refs\/heads\/(.+) to refs\/heads\//

/**
 * Names the branch carried before each `git branch -m`, read off its reflog,
 * which moves with a rename and records every earlier one. A marker written
 * under an old name is otherwise one nothing ever clears.
 */
async function formerNames(branch: string): Promise<readonly string[]> {
  const result = await execa(
    'git',
    [
      '-C',
      process.cwd(),
      'reflog',
      'show',
      '--format=%gs',
      `refs/heads/${branch}`,
    ],
    { reject: false, timeout: GIT_TIMEOUT_MS, env: gitEnv(), extendEnv: false },
  )
  if (result.exitCode !== 0) return []

  return result.stdout
    .split('\n')
    .map((line) => RENAME_PATTERN.exec(line)?.[1])
    .filter((name): name is string => name !== undefined)
}

/**
 * The branch checked out where the command runs, which is where the work is,
 * rather than the board root's. Undefined on trunk, a detached HEAD, or a
 * failed read, where no slice is in flight to hold the task open.
 */
async function workingBranch(): Promise<string | undefined> {
  const result = await execa(
    'git',
    ['-C', process.cwd(), 'branch', '--show-current'],
    { reject: false, timeout: GIT_TIMEOUT_MS, env: gitEnv(), extendEnv: false },
  )

  const branch = result.exitCode === 0 ? result.stdout.trim() : ''
  if (branch.length === 0 || TRUNK_BRANCHES.includes(branch)) return undefined

  return branch
}

/**
 * The pull request numbers whose head is `branch`, open or not. A failed run,
 * an unreadable answer, or no `gh` at all returns an empty list, which writes
 * the marker, the direction that holds a task open rather than archiving it.
 */
async function branchPullNumbers(
  branch: string | undefined,
): Promise<readonly number[]> {
  if (branch === undefined) return []

  const result = await execa(
    'gh',
    ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number'],
    {
      cwd: process.cwd(),
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  if (result.exitCode !== 0) return []

  try {
    const rows: unknown = JSON.parse(result.stdout)
    if (!Array.isArray(rows)) return []

    return rows
      .map((row: unknown) =>
        typeof row === 'object' && row !== null && 'number' in row
          ? row.number
          : undefined,
      )
      .filter((number): number is number => Number.isInteger(number))
  } catch {
    return []
  }
}

/**
 * The pull request numbers whose head is `branch`, read over REST, and null on
 * a failed read where `branchPullNumbers` returns an empty list, so the closing
 * decision never reads a failure as a branch with no pull request.
 */
async function branchPullNumbersRest(
  branch: string | undefined,
): Promise<readonly number[] | null> {
  if (branch === undefined) return []

  const owner = await execa(
    'gh',
    ['api', 'repos/{owner}/{repo}', '--jq', '.owner.login'],
    {
      cwd: process.cwd(),
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  if (owner.exitCode !== 0 || owner.stdout.trim() === '') return null

  const result = await execa(
    'gh',
    [
      'api',
      '-X',
      'GET',
      'repos/{owner}/{repo}/pulls',
      '-f',
      `head=${owner.stdout.trim()}:${branch}`,
      '-f',
      'state=all',
      '--jq',
      '[.[].number]',
    ],
    {
      cwd: process.cwd(),
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  if (result.exitCode !== 0) return null

  try {
    const numbers: unknown = JSON.parse(result.stdout)
    if (!Array.isArray(numbers)) return null

    return numbers.every((number) => Number.isInteger(number))
      ? (numbers as number[])
      : null
  } catch {
    return null
  }
}

async function runPlanLink(
  task: string,
  plan: string,
  opts: PlanLinkCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())

  if (opts.add && opts.replace) {
    return reportRecord(
      'canon tasks plan-link',
      {
        ok: false,
        reason: 'bad-input',
        message:
          '--add keeps every link and --replace drops them, so pass one or the other.',
        detail: [],
      },
      emitJson,
      root,
    )
  }

  const outcome = await recordPlan(
    root,
    task,
    plan,
    opts.replace ? 'replace' : opts.add ? 'add' : 'correct',
    opts.waiting,
  )

  return reportPlanLink(outcome, emitJson, root)
}

/**
 * A cut carries one reason for every position it names, and a position named
 * twice, whether by two flags or by one flag repeated, is refused before any
 * write, since the archive would read one line as both shipped and cut.
 */
function cutRefusal(
  close: readonly string[],
  cut: readonly string[],
  reason: string | undefined,
  reworded: readonly number[] = [],
): RecordRefused | undefined {
  const hasReason = (reason?.trim() ?? '') !== ''

  if (cut.length > 0 && !hasReason) {
    return {
      ok: false,
      reason: 'bad-input',
      message: 'A cut needs its reason. Pass --reason <text> with --cut.',
      detail: [],
    }
  }

  if (cut.length === 0 && reason !== undefined) {
    return {
      ok: false,
      reason: 'bad-input',
      message: '--reason applies only to --cut. Pass --cut <position>.',
      detail: [],
    }
  }

  const named = [...close, ...cut].map(Number).concat(reworded)
  const twice = [...new Set(named.filter((n, i) => named.indexOf(n) !== i))]

  if (twice.length > 0) {
    return {
      ok: false,
      reason: 'bad-input',
      message: `Position named more than once: ${twice.join(', ')}`,
      detail: twice.map(String),
    }
  }

  return undefined
}

async function runOutcome(
  task: string | undefined,
  opts: OutcomeCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const selector = selectorFor(task, opts.plan)

  if ('ok' in selector) {
    return reportRecord(
      'canon tasks outcome',
      selector,
      emitJson,
      process.cwd(),
    )
  }

  const raw = opts.close ?? []
  const cuts = opts.cut ?? []
  const additions = additionsFor(opts.add ?? [], opts.addCheck ?? [])

  if ('ok' in additions) {
    return reportRecord(
      'canon tasks outcome',
      additions,
      emitJson,
      process.cwd(),
    )
  }

  const rewordValues = opts.reword ?? []
  const rewords = rewordsFor(rewordValues)

  if ('ok' in rewords) {
    return reportRecord('canon tasks outcome', rewords, emitJson, process.cwd())
  }

  if (
    raw.length === 0 &&
    cuts.length === 0 &&
    additions.length === 0 &&
    rewordValues.length === 0
  ) {
    return reportRecord(
      'canon tasks outcome',
      {
        ok: false,
        reason: 'bad-input',
        message:
          'No outcome named. Pass --close <position>, --cut <position>, --reword <position>=<text>, --add <text>, or --add-check <text>.',
        detail: [],
      },
      emitJson,
      process.cwd(),
    )
  }

  const invalid = [...raw, ...cuts].filter((value) => !/^\d+$/.test(value))

  if (invalid.length > 0) {
    return reportRecord(
      'canon tasks outcome',
      {
        ok: false,
        reason: 'bad-input',
        message: `Not an outcome position: ${invalid
          .map((value) => (value === '' ? '(empty segment)' : value))
          .join(', ')}`,
        detail: invalid,
      },
      emitJson,
      process.cwd(),
    )
  }

  const rewordPositions = rewordValues.map((value) =>
    Number(value.slice(0, value.indexOf('=')).trim()),
  )
  const refusal = cutRefusal(raw, cuts, opts.reason, rewordPositions)

  if (refusal) {
    return reportRecord('canon tasks outcome', refusal, emitJson, process.cwd())
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const branch = await workingBranch()
  const outcome = await closeOutcomes(
    root,
    selector,
    raw.map(Number),
    branch,
    await branchPullNumbers(branch),
    { positions: cuts.map(Number), reason: opts.reason?.trim() ?? '' },
    additions,
    rewords,
  )

  return reportOutcome(outcome, emitJson, root)
}

export function reportRecord(
  title: string,
  refused:
    | RecordRefused
    | BoardRefused
    | SplitRefused
    | FindingRefused
    | FileRefused,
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

function reportPullRequest(
  outcome: PullRequestOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks pull-request', outcome, emitJson, root)
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        task: outcome.stem,
        path: relative(root, outcome.path),
        pullRequest: outcome.number,
        action: outcome.action,
        pending: outcome.pending,
      })}\n`,
    )
    return 0
  }

  intro('canon tasks pull-request')
  logStep(outcome.action === 'unchanged' ? 'Already recorded' : 'Recorded')
  logInfo(`${outcome.stem} names pull request #${outcome.number}`)
  if (outcome.pending.length > 0) {
    logInfo(`still pending on ${outcome.pending.join(', ')}`)
  }
  if (outcome.action !== 'unchanged') logAdd(relative(root, outcome.path))
  outro()

  return 0
}

function reportPlanLink(
  outcome: PlanOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks plan-link', outcome, emitJson, root)
  }

  const unplaced = outcome.board.next
    ? `${outcome.stem} has no row on the board, so place it with: ${outcome.board.next}`
    : undefined

  if (emitJson) {
    if (unplaced) logWarn(unplaced)
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        task: outcome.stem,
        path: relative(root, outcome.path),
        plan: outcome.plan,
        action: outcome.action,
        replaced: outcome.replaced,
        dropped: outcome.dropped,
        board: {
          ...outcome.board,
          from:
            outcome.board.from === undefined
              ? null
              : groupToken(outcome.board.from),
        },
      })}\n`,
    )
    return 0
  }

  intro('canon tasks plan-link')
  logStep(outcome.action === 'unchanged' ? 'Already recorded' : 'Recorded')
  logInfo(`${outcome.stem} names plan ${outcome.plan}`)
  if (outcome.replaced) logInfo(`replaced ${outcome.replaced}`)
  else for (const link of outcome.dropped) logInfo(`dropped ${link}`)
  if (outcome.action !== 'unchanged') logAdd(relative(root, outcome.path))
  logInfo(
    `board row ${outcome.board.moved ? '' : 'not moved, '}${outcome.board.note}`,
  )
  if (unplaced) logWarn(unplaced)
  outro()

  return 0
}

async function runSplit(
  task: string,
  opts: SplitCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await splitTask(root, task, { keep: opts.keep })

  return reportSplit(outcome, opts.json ?? false, root)
}

function reportSplit(
  outcome: SplitOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks split', outcome, emitJson, root)
  }

  if (emitJson) {
    warnAfterSplit(outcome, root)
    process.stdout.write(`${JSON.stringify(splitRecordFor(outcome, root))}\n`)
    return 0
  }

  intro('canon tasks split')
  logStep(`${outcome.stem} keeps ${outcome.kept}`)
  for (const body of outcome.added) logInfo(`added ${body}`)
  for (const row of outcome.rows) {
    logStep(
      row.action === 'filed'
        ? `Filed ${row.stem} from ${row.plan}`
        : `${row.stem} already holds ${row.plan}`,
    )
    if (row.action === 'filed') logAdd(relative(root, row.path))
    if (row.line) logInfo(`task list line: ${row.line}`)
    for (const body of row.outcomes) logInfo(body)
    logInfo(
      `board row ${row.board.placed ? '' : 'not placed, '}${row.board.note}`,
    )
  }
  warnAfterSplit(outcome, root)
  outro()

  return 0
}

/** What a person still has to act on, on stderr in both modes. */
function warnAfterSplit(outcome: SplitSuccess, root: string): void {
  const { stem } = outcome
  for (const body of outcome.unplaced) {
    logWarn(`${stem} keeps "${body}", which belongs to no single plan's row.`)
  }
  if (outcome.issues.length > 0) {
    const issues = outcome.issues.map((issue) => `#${issue}`).join(', ')
    logWarn(
      `${stem} still names ${issues}, so its merge closes that while other rows are open. Move the Issue: line to the row that merges last.`,
    )
  }
  for (const waiting of outcome.waiting) {
    logWarn(
      `${waiting} still waits on ${stem} alone. Reword it if it needs another row: canon tasks block ${waiting} "<what it waits on now>"`,
    )
  }
  for (const { stem: row, path, action, board, lineFaults } of outcome.rows) {
    if (lineFaults) logWarn(lineWarning(root, path, lineFaults))
    if (board.next)
      logWarn(
        `${row} has no row on the board. ${board.note} Place it with: ${board.next}`,
      )
    else if (action === 'filed') {
      logWarn(
        `${row} has no Launch cell. Write one with: canon tasks launch ${row} --role <role> --model <model> --effort <effort> --route <route>`,
      )
    }
  }
  if (outcome.board.next) {
    logWarn(
      `${stem} has no row on the board, so place it with: ${outcome.board.next}`,
    )
  }
}

function splitRecordFor(
  outcome: SplitSuccess,
  root: string,
): Record<string, unknown> {
  const { board } = outcome
  return {
    ok: true,
    root,
    task: outcome.stem,
    path: relative(root, outcome.path),
    kept: outcome.kept,
    rows: outcome.rows.map(({ stem, path, ...row }) => ({
      task: stem,
      path: relative(root, path),
      ...row,
    })),
    added: outcome.added,
    unplaced: outcome.unplaced,
    issues: outcome.issues,
    waiting: outcome.waiting,
    board: {
      ...board,
      from: board.from === undefined ? null : groupToken(board.from),
    },
  }
}

async function runCloses(
  task: string | undefined,
  opts: ClosesCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const branch = opts.branch ?? (await workingBranch())
  const branches = branch ? [branch, ...(await formerNames(branch))] : []
  const selector =
    !task && !opts.plan
      ? ({ kind: 'branch', branches } as const)
      : selectorFor(task, opts.plan)

  if ('ok' in selector) {
    return reportRecord('canon tasks closes', selector, emitJson, process.cwd())
  }

  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await readClosure(
    root,
    selector,
    branches,
    await branchPullNumbersRest(branch),
  )

  return reportCloses(outcome, emitJson, root)
}

function reportCloses(
  outcome: ClosureOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks closes', outcome, emitJson, root)
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        task: outcome.stem,
        path: relative(root, outcome.path),
        issues: outcome.issues,
        closing: outcome.closing,
        reason: outcome.reason,
        operatorChecks: outcome.operatorChecks ?? [],
      })}\n`,
    )
    return 0
  }

  intro('canon tasks closes')
  logStep(outcome.closing ? 'Closes' : 'Closes nothing')
  logInfo(
    outcome.issues.length > 0
      ? `${outcome.stem} names ${outcome.issues.map((n) => `#${n}`).join(', ')}, ${outcome.reason}`
      : `${outcome.stem} names no issue`,
  )
  for (const check of outcome.operatorChecks ?? []) {
    logInfo(`operator check: ${check}`)
  }
  outro()

  return 0
}

function reportOutcome(
  outcome: CloseOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    return reportRecord('canon tasks outcome', outcome, emitJson, root)
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        root,
        task: outcome.stem,
        path: relative(root, outcome.path),
        closed: outcome.closed,
        alreadyClosed: outcome.alreadyClosed,
        cut: outcome.cut,
        alreadyCut: outcome.alreadyCut,
        added: outcome.added,
        alreadyPresent: outcome.alreadyPresent,
        reworded: outcome.reworded,
        pending: outcome.pending,
      })}\n`,
    )
    return 0
  }

  const wrote =
    outcome.closed.length > 0 ||
    outcome.cut.length > 0 ||
    outcome.reworded.length > 0 ||
    outcome.added.length > 0

  intro('canon tasks outcome')
  logStep(wrote ? 'Updated' : 'Nothing to change')

  for (const closed of outcome.closed) logAdd(`${closed} (closed)`)
  for (const cut of outcome.cut) logAdd(`${cut} (cut)`)
  for (const reworded of outcome.reworded) logAdd(`${reworded} (reworded)`)
  for (const added of outcome.added) logAdd(`${added} (added)`)
  for (const present of outcome.alreadyPresent) {
    logInfo(`${present} (already present)`)
  }
  for (const already of outcome.alreadyClosed) logInfo(`${already} (already)`)
  for (const already of outcome.alreadyCut) {
    logInfo(`${already} (already cut)`)
  }
  if (outcome.pending.length > 0) {
    logInfo(`pending on ${outcome.pending.join(', ')}`)
  }

  if (wrote) logInfo(relative(root, outcome.path))
  outro()

  return 0
}

export function registerRecord(tasks: Command): void {
  tasks
    .command('pull-request')
    .description('Record a pull request number on the task a branch closes')
    .argument('<number>', 'Pull request number, without the #')
    .argument('[task]', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--plan <slug>', 'Select the task whose Plan line names this plan')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-board   the repository holds no `.canon/tasks/` board',
        '  no-match   no task matches the selector',
        '  ambiguous  more than one task matches the selector',
        '  bad-input  a number that is not a pull request number',
        '',
        'Exit codes:',
        '  0  the line was added, appended to, corrected, or already correct',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'It adds Pull request: #NNN under the origin lines the task carries,',
        'and appends the number to the line when one exists, so a task shipped',
        'in slices lists every pull request. A line that does not read as a',
        'list is replaced. The board is shared scratch, so a linked worktree',
        'records against the same board.',
        '',
        'It also drops the current branch, and each name it was renamed from,',
        'from the Pending branch: line, even when the number was already',
        'listed, and removes the line once empty.',
        '',
        'Examples:',
        '  canon tasks pull-request 673 v28.1-trigger-escalation',
        '  canon tasks pull-request 673 --plan worktree-scratch-routing --json',
        '',
      ].join('\n'),
    )
    .action(
      async (
        number: string,
        task: string | undefined,
        opts: PullRequestCommandOptions,
      ) => {
        process.exitCode = await runPullRequest(number, task, opts)
      },
    )

  tasks
    .command('session')
    .description('Record a session that worked a task on its Sessions: line')
    .argument(
      '<sessionId>',
      'The 8-character id the launch printed, or the full sessionId canon sessions list --json carries',
    )
    .argument('[task]', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--plan <slug>', 'Select the task whose Plan line names this plan')
    .option(
      '--name <name>',
      'Name to record, read off the live roster when omitted',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-board   the repository holds no `.canon/tasks/` board',
        '  no-match   no task matches the selector',
        '  ambiguous  more than one task matches the selector',
        '  bad-input     an empty id, an id in neither form, or an empty name',
        '  no-name       the roster lists no live session with the full id,',
        '                and no --name was passed',
        '  unregistered  no live session starts with the 8-character id',
        '                after 15 seconds of waiting for it to register',
        '  ambiguous-id  two live sessions start with the 8-character id',
        '',
        'Exit codes:',
        '  0  the session was added, appended, corrected, or already listed',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'It writes Sessions: <name> (<sessionId>) below the origin, Pull',
        'request:, and Pending branch: lines, and appends to the line when one',
        'exists. The id is the key, so a session listed under an older name',
        'takes the new one, reported as `corrected` with the old name in',
        '`replaced`. Safe from a linked worktree, since it resolves the board',
        'root in-process.',
        '',
        'A rename never changes which session the row reads as its builder. A',
        'reviewer renamed to a name not opening on reviewer- moves ahead of',
        'the builder on the line, and with no builder there it keeps its old',
        'name, with the one it did not take in `unwritten`.',
        '',
        'An 8-character id resolves to the full id it prefixes on the live',
        'roster, polling each second for up to 15 seconds while a session',
        'just launched registers. The line always records the full id.',
        '',
        'Examples:',
        '  canon tasks session 0b1c2d3e v28.1-trigger-escalation',
        '  canon tasks session 0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0 v28.1-trigger-escalation',
        '  canon tasks session 0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0 --plan task-sessions-line --json',
        '',
      ].join('\n'),
    )
    .action(
      async (
        sessionId: string,
        task: string | undefined,
        opts: SessionCommandOptions,
      ) => {
        process.exitCode = await runSession(sessionId, task, opts)
      },
    )

  tasks
    .command('plan-link')
    .description("Write or correct a task's Plan: line to point at a plan")
    .argument('<task>', 'Task filename stem, as in v28.1-trigger-escalation')
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--add',
      'Append the plan to the line, for a task sliced over plans',
    )
    .option(
      '--replace',
      'Keep only this plan on the line, taking a sliced task back to one plan',
    )
    .option(
      '--waiting <text>',
      `The Waiting on cell a promoted row carries, "${PLANNED_WAITING}" when omitted`,
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-board       the repository holds no `.canon/tasks/` board',
        '  no-match       no task matches the selector',
        '  no-plan        the plan named does not exist',
        '  several-plans  the task line links more than one plan, and neither',
        '                 --add nor --replace was passed',
        '  bad-input      a malformed argument, or --add beside --replace',
        '',
        'Exit codes:',
        '  0  the line was added, appended to, corrected, or already correct',
        '  1  refused, including several-plans for a line linking more than one',
        '     plan, with the reason on stderr or in the JSON record',
        '',
        'It writes Plan: [<label>](<target>) right after the H1, corrects the',
        'target in place when the line exists and names the one it replaced,',
        'and resolves both a bare slug and a board-relative path the way canon',
        'tasks plan-answers does. Safe from a linked worktree, since it',
        'resolves the board root in-process.',
        '',
        'With --add it keeps every link in order and appends the plan, so a',
        'sliced task links one plan per slice. It reports unchanged when the',
        'plan is already listed and is allowed on a line holding several.',
        '',
        'With --replace it leaves the named plan as the only link, whether or',
        'not the line held it. `dropped` in the record lists every link the',
        'write removed, and `replaced` names the one a single-link line held.',
        '',
        'A row under Needs a plan moves to the bottom of Up next through the',
        'board verbs, and `board` in the record says whether it moved and why',
        'not. A row elsewhere stays where it is. A task with no row stays',
        'unplaced and ok stays true, but a warning on stderr and board.next',
        'in the record name the `canon tasks place` command that places it.',
        '',
        'Examples:',
        '  canon tasks plan-link v28.1-trigger-escalation dispatch-answer-gate',
        '  canon tasks plan-link v28.1-trigger-escalation second-slice --add',
        '  canon tasks plan-link v28.1-trigger-escalation second-slice --replace',
        '  canon tasks plan-link v28.1-trigger-escalation .canon/plans/feature-dispatch-answer-gate.md --json',
        '',
      ].join('\n'),
    )
    .action(
      async (task: string, plan: string, opts: PlanLinkCommandOptions) => {
        process.exitCode = await runPlanLink(task, plan, opts)
      },
    )

  tasks
    .command('split')
    .description('File each other plan a task links as a row of its own')
    .argument('<task>', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--keep <plan>',
      'Plan path or slug the task keeps, defaulting to the first it links',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Files a task for each plan but the kept one, places its row under the',
        "task's own with the same Waiting on cell, then trims the task to one",
        'plan. A new row has no Launch cell until canon tasks launch writes it.',
        '',
        'An outcome moves only when its words match a bullet under `## Outcomes`',
        'in one plan. One no plan states, or several do, stays on the task and',
        'is listed under `unplaced`. One the task has cut is left off every new',
        'row. The task also gains what its own plan states and it lacks, listed',
        'under `added`.',
        '',
        'The findings, the Issue: and other origin lines, and the sessions stay',
        'on the task. `issues` names each number left there, since the merge of',
        'that row closes it. Each new task links the one it came from.',
        '',
        'The first sentence of each plan becomes the line the task list shows for',
        'its new task, as `line` under `rows`. One over 200 characters or naming',
        'two or more files adds `lineFaults` and a warning that says how to',
        'change it.',
        '',
        'The task is trimmed last. After a stop halfway, run the same command',
        'again. A plan another live task links is not filed twice, and reads',
        '`action: held` under `rows`.',
        '',
        '`waiting` names each row whose Waiting on cell blocks on the task. A row',
        'the command could not place carries the call that does under its',
        '`board.next`, as does a task with no row.',
        '',
        'Refusals, read off `reason`, the first group writing nothing:',
        '  no-board         the repository holds no `.canon/tasks/` board',
        '  no-match         no task matches the name',
        '  ambiguous        more than one task starts with the name',
        '  not-several      the task links one plan or none',
        '  started          the row is in flight, or holds a branch, a pull',
        '                   request, or a ticked outcome',
        '  fan-in           a plan belongs to a fan-in set, which keeps one task',
        '  no-plan          a plan named does not exist',
        '  archived         a plan named sits in the plans archive',
        '  bad-input        `--keep` names a plan the task does not link, or a',
        '                   plan has no title',
        '  plan-held        another live task already links the plan to keep',
        '  no-outcomes      a plan leaves its row no outcome, being cut or stated',
        '                   by another plan, or the task has no `## Outcomes`',
        '                   section to add to',
        '  unreadable-line  a Plan:, Issue:, Sessions:, or outcome line would not',
        '                   carry whole',
        '  unreadable-row   priority.md holds a line no command can place',
        '',
        'These can leave new rows filed and the task still whole, so run again:',
        '  label-contended  other sessions took every label tried',
        '  task-changed     the task file changed while the rows were filed',
        '  board-busy       another board command holds the lock',
        '',
        'Exit codes:',
        '  0  the task was split',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon tasks split v28.1-trigger-escalation',
        '  canon tasks split v28.1-trigger-escalation --keep second-slice --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string, opts: SplitCommandOptions) => {
      process.exitCode = await runSplit(task, opts)
    })

  tasks
    .command('outcome')
    .description(
      'Mark outcomes closed, cut, or reworded on a task by their position, or add one',
    )
    .argument('[task]', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--close <position>',
      'Outcome shipped, marked [x], 1-based, repeatable or comma-separated',
      collectPosition,
      [] as string[],
    )
    .option(
      '--cut <position>',
      'Outcome decided against, struck with --reason, 1-based, repeatable or comma-separated',
      collectPosition,
      [] as string[],
    )
    .option(
      '--reason <text>',
      'Why the --cut outcomes were dropped, one per call',
    )
    .option(
      '--reword <position>=<text>',
      'Open outcome whose text changes in place, 1-based, repeatable',
      collectText,
      [] as string[],
    )
    .option(
      '--add <text>',
      'Append `- [ ] Outcome: <text>` after the last outcome, repeatable',
      collectText,
      [] as string[],
    )
    .option(
      '--add-check <text>',
      'Append `- [ ] Operator check: <text>` after the last outcome, repeatable',
      collectText,
      [] as string[],
    )
    .option('--plan <slug>', 'Select the task whose Plan line names this plan')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-board      the repository holds no `.canon/tasks/` board',
        '  no-match      no task matches the selector',
        '  ambiguous     more than one task matches the selector',
        '  no-outcomes   the task carries no outcomes, or an add finds no',
        '                `## Outcomes` section',
        '  out-of-range  a `--close`, `--cut`, or `--reword` position past the end',
        '                of the list',
        '  already-closed  a `--cut` or `--reword` position whose outcome is already',
        '                  ticked, which refuses the whole call and writes nothing',
        '  already-cut   a `--reword` position whose outcome is struck, which',
        '                refuses the whole call and writes nothing',
        '  bad-input     a malformed position, a position named twice, a',
        '                `--cut` without `--reason`, or an empty or multi-line',
        '                `--reword`, `--add`, or `--add-check` text',
        '',
        'Exit codes:',
        '  0  every named outcome is closed, cut, reworded, or added',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Positions count every outcome checkbox in file order, starting at 1.',
        'An outcome already closed is reported rather than refused, so a rerun',
        'against the same positions is safe.',
        '',
        '`--close` means shipped. `--cut` means the operator decided against the',
        'outcome, and writes `- [ ] ~~<outcome>~~ <reason>`, keeping the',
        'checkbox so no later position shifts. A cut outcome is never ticked and',
        'a shipped one is never struck, and each is reported as already done.',
        'One `--reason` covers every `--cut` in the call. A cut alone writes no',
        'Pending branch: line, since it ships nothing.',
        '',
        "`--reword <position>=<text>` replaces an open outcome's text and keeps",
        'its position, its `[ ]`, and its `Outcome:` or `Operator check:`',
        'prefix. The text runs from the first `=`, and a leading copy of the',
        "line's own prefix is dropped. A line with no prefix takes the text",
        'bare. A ticked or struck outcome is refused, and a reword to the text',
        'the line already holds writes nothing. A reword writes no Pending',
        'branch: line.',
        '',
        '`--add` and `--add-check` append after the last checkbox in',
        '`## Outcomes`, so no existing position shifts. Each text is written as',
        'given on one line. An identical open line already in the section is',
        'reported as already present rather than added twice, so a rerun is',
        'safe. In one call, closes, cuts, and rewords read their positions before',
        'the append, so none can name a line the same call adds. An add alone',
        'writes no Pending branch: line.',
        '',
        'Run from a branch other than main or master, a close that ticks a new',
        'box names that branch on a Pending branch: line, which holds the task',
        'against a merge-time archive until canon tasks pull-request records',
        "the branch's own number. The marker is skipped once gh lists a pull",
        "request for the branch whose number is already on the task's Pull",
        'request: line, and a failed gh lookup writes it.',
        '',
        'Examples:',
        '  canon tasks outcome v28.1-trigger-escalation --close 1 --close 3',
        '  canon tasks outcome v28.1-trigger-escalation --close 1,3',
        '  canon tasks outcome --plan worktree-scratch-routing --close 2 --json',
        "  canon tasks outcome v28.1-trigger-escalation --cut 2 --reason 'Superseded by v29.1'",
        "  canon tasks outcome --plan worktree-scratch-routing --add 'the verb reports X'",
        "  canon tasks outcome v28.1-trigger-escalation --add-check 'the page reads right'",
        "  canon tasks outcome --plan worktree-scratch-routing --reword '1=the verb reports X' --add 'the help lists it'",
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: OutcomeCommandOptions) => {
      process.exitCode = await runOutcome(task, opts)
    })

  tasks
    .command('closes')
    .description('Name the issues the branch pull request closes')
    .argument('[task]', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--plan <slug>', 'Select the task whose Plan line names this plan')
    .option(
      '--branch <name>',
      'Branch to treat as this pull request, defaulting to the checked-out one',
    )
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-board   the repository holds no `.canon/tasks/` board',
        '  no-match   no task matches the selector',
        '  ambiguous  more than one task matches the selector',
        '  bad-input  a task and a plan both named',
        '',
        'Exit codes:',
        '  0  the task is read, whether or not it closes',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'With no task or plan named, the task whose plan derives the branch is read,',
        'and a branch nothing owns is no-match.',
        '',
        'Reads the `Issue:` lines, each `#NNN` or a comma list, and reports',
        '`issues` and `closing`. The pull request closes them only when it is',
        "the task's last slice, the condition the merge-time archive applies:",
        'no open outcome and no other branch on `Pending branch:`. The branch',
        'and the names it carried before a rename count as this one. Read off',
        '`reason` when `closing` is false:',
        '  no-issues       the task carries no `Issue:` number',
        '  earlier-slice   this branch has a pull request on the task that is not',
        '                  the last listed, so a later number closes the issue',
        '  lookup-failed   the pull request lookup failed while the task already',
        '                  lists a pull request, so an earlier slice cannot be ruled out',
        '  open-outcomes   an outcome is still open, so a later slice closes it.',
        '                  A `- [ ] Operator check: <outcome>` line holds nothing open and',
        '                  is listed under `operatorChecks`',
        '  pending-branch  another branch is on `Pending branch:`',
        '  no-outcomes     the task carries no outcomes',
        '',
        'Examples:',
        '  canon tasks closes --plan closing-issue-references --json',
        '  canon tasks closes v28.1-trigger-escalation --branch feat/x',
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: ClosesCommandOptions) => {
      process.exitCode = await runCloses(task, opts)
    })
}
