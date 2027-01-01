import {
  type BackgroundDeps,
  backgroundDeps,
  launchBackground,
  liveSession,
} from '@/dispatch/background'
import {
  type LaunchedSession,
  type LeftRow,
  readBoardFile,
  settleRow,
} from '@/dispatch/launched'
import {
  type ClaimReader,
  claimReaderAt,
  findTask,
  isPlanFirst,
  labelOf,
  linkedPlans,
  type ListedPrompt,
  listPrompts,
  type PromptRefusal,
  refreshPrompts,
  sessionName,
  type TaskFile,
  type UnreadDrift,
} from '@/dispatch/prompts'
import type { RosterSession } from '@/dispatch/roster'
import { planAnswers } from '@/tasks/answers'
import { type Board, findRow } from '@/tasks/board'
import { slugOf } from '@/tasks/branch'
import { resolveSessionId } from '@/tasks/record'

/** One queued build, its plan null while its session has yet to write one. */
export interface BuilderRow {
  readonly task: string
  readonly plan: string | null
}

export interface StartedBuilder extends BuilderRow {
  readonly session: LaunchedSession
  /** False when the board holds no row for it, which only a plan-first build may lack. */
  readonly inFlight: boolean
}

export type HeldReason =
  | 'no-prompt'
  | 'no-plan'
  | 'open-plan'
  | 'no-row'
  | 'live'
  | 'claimed'
  | 'claim-unread'

export interface HeldRow extends BuilderRow {
  readonly reason: HeldReason
  readonly message: string
}

/** What came of the launches, once every row had passed its checks. */
type LaunchesOutcome =
  | { readonly ok: true; readonly started: readonly StartedBuilder[] }
  | {
      readonly ok: false
      readonly reason: 'launch-failed' | 'unrecorded'
      readonly message: string
      readonly started: readonly StartedBuilder[]
      /** Sessions that run and were not written down in full. */
      readonly left: readonly LeftRow[]
      /** Rows no session was started for, still queued. */
      readonly unstarted: readonly BuilderRow[]
    }

export type BuildersOutcome =
  | (LaunchesOutcome & {
      /** Plans of the rows named whose files could not be compared with main. */
      readonly driftUnread: readonly UnreadDrift[]
    })
  | {
      /** Nothing started, and every row that stopped the call is under `held`. */
      readonly ok: false
      readonly reason: 'held'
      readonly message: string
      readonly held: readonly HeldRow[]
    }
  | {
      readonly ok: false
      readonly reason: PromptRefusal | 'no-roster' | 'no-board'
      readonly message: string
    }

export interface BuildersDeps extends BackgroundDeps {
  readonly readClaim: ClaimReader
}

function liveDeps(root: string): BuildersDeps {
  return { ...backgroundDeps(root), readClaim: claimReaderAt(root) }
}

interface Build extends BuilderRow {
  readonly file: TaskFile
  readonly prompt: ListedPrompt
  readonly name: string
}

/** What every row is checked against, read once for the whole call. */
interface Readings {
  readonly board: Board
  readonly live: readonly RosterSession[]
  readonly readClaim: ClaimReader
}

/**
 * Starts the queued builders of the rows named. Every row is checked before
 * the first launch, since nothing takes a started session back, and a prompt
 * is cleared last, so `dispatch launched` can finish a record that failed.
 */
export async function startBuilders(
  root: string,
  tasks: readonly string[],
  deps: BuildersDeps = liveDeps(root),
): Promise<BuildersOutcome> {
  const files = new Map<string, TaskFile>()
  for (const reference of tasks) {
    const file = await findTask(root, reference)
    if ('ok' in file) return file
    files.set(file.stem, file)
  }
  const refreshed = await refreshPrompts(root)
  if (!refreshed.ok) return refreshed
  const listed = await listPrompts(root)
  if (!listed.ok) return listed
  const board = await readBoardFile(root)
  if (typeof board === 'string') {
    return { ok: false, reason: 'no-board', message: board }
  }
  const live = await deps.roster()
  if (live === null) {
    return {
      ok: false,
      reason: 'no-roster',
      message:
        'The live sessions could not be read, so a builder already running would go unseen.',
    }
  }

  const readings = { board, live, readClaim: deps.readClaim }
  const builds: Build[] = []
  const held: HeldRow[] = []
  for (const file of files.values()) {
    const queued = buildsOf(root, file, listed.prompts)
    if (queued.length === 0) held.push(unqueued(file))
    for (const build of queued) {
      const hold = await holdOn(root, build, readings)
      if (hold === null) builds.push(build)
      else held.push({ task: build.task, plan: build.plan, ...hold })
    }
  }
  if (held.length > 0) {
    return {
      ok: false,
      reason: 'held',
      message: `Nothing started. ${held.map(({ task, message }) => `${task}: ${message}`).join(' ')}`,
      held,
    }
  }

  const plans = new Set(builds.map((build) => build.plan))
  const driftUnread = refreshed.driftUnread.filter(({ plan }) =>
    plans.has(plan),
  )

  return { ...(await launchAll(root, builds, board, deps)), driftUnread }
}

function buildsOf(
  root: string,
  file: TaskFile,
  prompts: readonly ListedPrompt[],
): Build[] {
  return prompts
    .filter(
      (prompt) =>
        prompt.role === 'worker' && prompt.label === labelOf(file.stem),
    )
    .map((prompt) => {
      const plan = prompt.plan ?? null
      const slug = plan === null ? file.stem : slugOf(plan)
      const name = prompt.name ?? sessionName(root, 'worker', slug)

      return { task: file.stem, plan, file, prompt, name }
    })
}

function unqueued({ stem }: TaskFile): HeldRow {
  return {
    task: stem,
    plan: null,
    reason: 'no-prompt',
    message:
      'no builder is queued for it. Queue one with canon dispatch prompts add.',
  }
}

type Hold = Pick<HeldRow, 'reason' | 'message'>

/** What stops one build from starting, or null when nothing does. */
async function holdOn(
  root: string,
  build: Build,
  { board, live, readClaim }: Readings,
): Promise<Hold | null> {
  const { task, plan, file, prompt, name } = build
  const running = liveSession(name, live, [file.text])
  if (running !== undefined) {
    return {
      reason: 'live',
      message: `${running.name} (${running.sessionId}) already builds it. ${howToRecord(build, running.sessionId)}.`,
    }
  }

  const linked = linkedPlans(root, file)
  if (plan === null && linked.length === 0) return null
  if (plan === null || !linked.includes(plan)) {
    return {
      reason: 'no-plan',
      message:
        'its prompt and its Plan: line no longer name one plan. Queue it again.',
    }
  }

  const answers = await planAnswers(root, plan)
  if (!answers.ok) return { reason: 'no-plan', message: answers.message }
  if (!answers.launchable) {
    const open = answers.open.map(({ label, why }) => `${label} (${why})`)
    return {
      reason: 'open-plan',
      message: `${plan} still waits on ${open.join(', ')}.`,
    }
  }

  const canMove = [...board.groups['Up next'], ...board.groups['In flight']]
  if (!isPlanFirst(prompt) && !canMove.some((row) => row.stem === task)) {
    return {
      reason: 'no-row',
      message: 'it has no row under Up next or In flight. Place it first.',
    }
  }

  return claimOn(prompt.branch ?? '', readClaim)
}

async function claimOn(
  branch: string,
  readClaim: ClaimReader,
): Promise<Hold | null> {
  const claim = await readClaim(branch)
  if (claim.claimed) {
    return {
      reason: 'claimed',
      message: `${branch} is already held by a session, a worktree, or a ref.`,
    }
  }
  if (claim.readable) return null

  return {
    reason: 'claim-unread',
    message: `whether ${branch} is taken could not be read.`,
  }
}

/**
 * Launches in turn and stops at the first launch that fails, since the next
 * would likely fail too. A failed record stops nothing, as that session runs.
 */
async function launchAll(
  root: string,
  builds: readonly Build[],
  board: Board,
  deps: BuildersDeps,
): Promise<LaunchesOutcome> {
  // Only a plan-first build passes the checks from under Needs a plan.
  const waitingToMove = new Set(
    [...board.groups['Up next'], ...board.groups['Needs a plan']].map(
      (row) => row.stem,
    ),
  )
  const started: StartedBuilder[] = []
  const left: LeftRow[] = []
  const problems: string[] = []

  for (const [index, build] of builds.entries()) {
    const { task, plan, prompt, name } = build
    const { model, effort, lines } = prompt
    const launched = await launchBackground(
      { name, model, effort, prompt: lines.join('\n') },
      deps.launch,
    )
    if (!launched.ok) {
      return {
        ok: false,
        reason: 'launch-failed',
        message: [`${task}: ${launched.message}`, ...problems].join('\n'),
        started,
        left,
        unstarted: builds
          .slice(index)
          .map((each) => ({ task: each.task, plan: each.plan })),
      }
    }

    const inFlight = findRow(board, task) !== undefined
    const isMoving = waitingToMove.has(task)
    const settled = await recordBuild(root, build, launched.id, isMoving, deps)
    if ('message' in settled) {
      left.push(settled)
      problems.push(leftLine(build, settled))
      continue
    }
    waitingToMove.delete(task)
    started.push({ task, plan, session: settled.session, inFlight })
  }
  if (left.length === 0) return { ok: true, started }

  return {
    ok: false,
    reason: 'unrecorded',
    message: problems.join('\n'),
    started,
    left,
    unstarted: [],
  }
}

/**
 * `dispatch launched` matches a plan-first row by its branch alone, which a
 * session holds only once its plan is written, so that row is finished by hand.
 */
function howToRecord({ task, plan, prompt }: Build, sessionId: string): string {
  if (!isPlanFirst(prompt)) return 'Record it with canon dispatch launched'
  const which = plan === null ? '' : ` --plan ${plan}`

  return `Record it with canon tasks session ${sessionId} ${task}, move its row with canon tasks promote ${task}, then clear its prompt with canon dispatch prompts rm ${task} --role worker${which}`
}

function leftLine(build: Build, { session, message }: LeftRow): string {
  return `${session.name} (${session.sessionId}) builds ${build.task}, which was not settled. ${message} ${howToRecord(build, session.sessionId)}, rather than starting it again.`
}

/** Writes one running builder down, naming it in what comes back either way. */
async function recordBuild(
  root: string,
  { task, plan, name }: Build,
  id: string,
  isMoving: boolean,
  deps: BuildersDeps,
): Promise<{ readonly session: LaunchedSession } | LeftRow> {
  const resolved = await resolveSessionId(
    id,
    async () => (await deps.roster()) ?? [],
    deps,
  )
  const sessionId = resolved.ok ? resolved.sessionId : id
  const session = { name, sessionId }
  if (!resolved.ok) return { task, session, message: resolved.message }

  try {
    const message = await settleRow(
      root,
      { task, plan, isQueued: true },
      session,
      { isMoving, liveIds: new Set([sessionId]) },
    )
    return message === undefined ? { session } : { task, session, message }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { task, session, message }
  }
}
