import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import {
  findTask,
  linkedPlans,
  type ListedPrompt,
  listPrompts,
  type PromptRefusal,
  removePrompts,
  sessionName,
  workerCommand,
} from '@/dispatch/prompts'
import {
  projectRoster,
  type RosterReader,
  type RosterSession,
} from '@/dispatch/roster'
import { type RunsAt, runsAt } from '@/sessions/context'
import { readConversation } from '@/sessions/conversation'
import { callerIdentity } from '@/sessions/resolve'
import { readSessionTail } from '@/sessions/tail'
import { locateTranscript, projectsDir } from '@/sessions/transcript'
import { type Board, parseBoard, promoteTask } from '@/tasks/board'
import { branchOfPlan, slugOf } from '@/tasks/branch'
import { readSessions } from '@/tasks/archive'
import { recordSession } from '@/tasks/record'
import { orderingPath } from '@/tasks/validate'

/** How a session was told to be a row's builder, tried in this order. */
const MATCHES = ['branch', 'name', 'command'] as const
export type LaunchMatch = (typeof MATCHES)[number]

/** The model and effort a row was meant to launch at. */
export interface Picked {
  readonly model: string
  readonly effort: string
}

export interface LaunchedSession {
  readonly name: string
  readonly sessionId: string
}

export interface LaunchedRow {
  readonly task: string
  readonly plan: string | null
  readonly session: LaunchedSession
  readonly by: LaunchMatch
  /** Null on a row the board holds no pick for. */
  readonly picked: Picked | null
  readonly runs: RunsAt
  /** Null when either side could not be read, as before a first reply. */
  readonly runsAsPicked: boolean | null
}

/** A row more than one live session matches, which is left as it was. */
export interface SeveralRow {
  readonly task: string
  readonly plan: string | null
  readonly by: LaunchMatch
  readonly sessions: readonly LaunchedSession[]
}

/** A queued prompt no live session runs. */
export interface WaitingRow {
  readonly task: string
  readonly plan: string | null
}

/** A row whose builder was found and could not be written down. */
export interface LeftRow {
  readonly task: string
  readonly session: LaunchedSession
  readonly message: string
}

interface Findings {
  readonly launched: readonly LaunchedRow[]
  readonly several: readonly SeveralRow[]
  readonly waiting: readonly WaitingRow[]
}

export type LaunchedOutcome =
  | ({ readonly ok: true } & Findings)
  | ({
      readonly ok: false
      readonly reason: 'unrecorded'
      readonly message: string
      readonly left: readonly LeftRow[]
    } & Findings)
  | {
      readonly ok: false
      readonly reason: PromptRefusal | 'no-roster' | 'no-board'
      readonly message: string
    }

export interface LaunchedDeps {
  readonly roster: RosterReader
  /** The command a session was launched on, null where its log names none. */
  readonly commandOf: (sessionId: string) => string | null
  readonly runsAt: (sessionId: string) => RunsAt
  /** The calling session, whose log holds commands it only passed on. */
  readonly ownId: string | null
}

const LAUNCH_COMMAND = /^\/canon:auto-ship \S.*$/

/**
 * The last build command the operator ran in a session. A log of an unknown
 * shape answers null, since a guess at it could name the wrong row.
 */
export function launchCommand(
  sessionId: string,
  dir: string = projectsDir(),
): string | null {
  const located = locateTranscript(sessionId, dir)
  if (located === null) return null
  const reading = readConversation(located.transcript, {
    all: true,
    maxChars: Number.POSITIVE_INFINITY,
  })
  if (reading.state === 'unread') return null

  const commands = reading.turns
    .filter((turn) => turn.from === 'operator' || turn.from === 'unknown')
    .flatMap((turn) => turn.text.split('\n').map((line) => line.trim()))
    .filter((line) => LAUNCH_COMMAND.test(line))

  return commands.at(-1) ?? null
}

function liveDeps(root: string): LaunchedDeps {
  return {
    roster: projectRoster(root),
    commandOf: launchCommand,
    runsAt: (sessionId) => runsAt(readSessionTail(sessionId)),
    ownId: callerIdentity().sessionId,
  }
}

/** One build the operator may have started by hand. */
interface HandRow {
  readonly task: string
  readonly plan: string | null
  readonly picked: Picked | null
  readonly isQueued: boolean
  /** The sessions a row in flight already names, none on any other row. */
  readonly known: ReadonlySet<string>
  /** What each match compares, absent where the row cannot be told that way. */
  readonly expects: Readonly<Partial<Record<LaunchMatch, string>>>
}

/**
 * Finds the live session behind each build the operator starts by hand, names
 * it on the row's task, moves the row to In flight, and clears its prompt. A
 * second run finds nothing left to do.
 */
export async function recordLaunched(
  root: string,
  deps: LaunchedDeps = liveDeps(root),
): Promise<LaunchedOutcome> {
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
        'The live sessions could not be read, so no builder was looked for.',
    }
  }

  const queued = await queuedRows(root, listed.prompts)
  const rows = [...queued, ...(await unqueuedRows(root, board, queued))]
  const matched = matchRows(
    rows,
    live.filter((session) => session.sessionId !== deps.ownId),
    deps.commandOf,
  )
  const found = matched.found.filter(
    ({ row, session }) => !row.known.has(session.sessionId),
  )
  const several = matched.several.filter(
    ({ row, sessions }) =>
      !sessions.some((session) => row.known.has(session.sessionId)),
  )

  const launched: LaunchedRow[] = []
  const left: LeftRow[] = []
  const waitingToMove = new Set(
    board.groups['Up next'].map((entry) => entry.stem),
  )
  const liveIds = new Set(live.map((session) => session.sessionId))
  for (const { row, session, by } of found) {
    const problem = await settleRow(root, row, session, {
      isMoving: waitingToMove.has(row.task),
      liveIds,
    })
    const { name, sessionId } = session
    if (problem !== undefined) {
      left.push({
        task: row.task,
        session: { name, sessionId },
        message: problem,
      })
      continue
    }
    waitingToMove.delete(row.task)
    const runs = deps.runsAt(sessionId)
    launched.push({
      task: row.task,
      plan: row.plan,
      session: { name, sessionId },
      by,
      picked: row.picked,
      runs,
      runsAsPicked: isAsPicked(row.picked, runs),
    })
  }

  const settled = new Set([...found, ...several].map(({ row }) => row))
  const findings: Findings = {
    launched,
    several: several.map(({ row, by, sessions }) => ({
      task: row.task,
      plan: row.plan,
      by,
      sessions: sessions.map(({ name, sessionId }) => ({ name, sessionId })),
    })),
    waiting: queued
      .filter((row) => !settled.has(row))
      .map(({ task, plan }) => ({ task, plan })),
  }
  if (left.length === 0) return { ok: true, ...findings }

  return {
    ok: false,
    reason: 'unrecorded',
    message: left
      .map(
        ({ task, session, message }) =>
          `${session.name} (${session.sessionId}) builds ${task}, which was not settled. ${message}`,
      )
      .join('\n'),
    left,
    ...findings,
  }
}

/** The board, or what stopped it being read. */
export async function readBoardFile(root: string): Promise<Board | string> {
  const path = orderingPath(root)
  if (!existsSync(path)) return `No board at ${path}.`
  const parse = parseBoard(await readFile(path, 'utf8'))

  return parse.ok
    ? parse.board
    : `${path} could not be read at "${parse.line}", so no row can move.`
}

async function queuedRows(
  root: string,
  prompts: readonly ListedPrompt[],
): Promise<HandRow[]> {
  const rows = await Promise.all(
    prompts
      .filter((prompt) => prompt.role === 'worker')
      .map(async (prompt) => {
        const task = await findTask(root, prompt.label)
        const { plan = null, branch, name, model, effort } = prompt
        const command = prompt.lines[0] ?? ''
        // It may still stop on its plan's size, so only its branch says it builds.
        const isPlanFirst = command.includes(' --plan-first ')
        return {
          task: 'ok' in task ? prompt.label : task.stem,
          plan,
          picked: { model, effort },
          isQueued: true,
          known: new Set<string>(),
          expects: isPlanFirst ? { branch } : { branch, name, command },
        }
      }),
  )

  return rows
}

/**
 * The hand launches whose prompt `add` already dropped as claimed. A task split
 * into several plans moves to In flight with its first builder, so a row there
 * is read too, for the slices that start later.
 */
async function unqueuedRows(
  root: string,
  board: Board,
  queued: readonly HandRow[],
): Promise<HandRow[]> {
  const held = new Set(queued.map((row) => row.plan))
  const byHand = board.groups['Up next'].flatMap(({ stem, launch }) =>
    launch?.route === 'hand' && launch.role === 'worker'
      ? [{ stem, picked: launch, isInFlight: false }]
      : [],
  )
  const inFlight = board.groups['In flight'].map(({ stem, pick }) => ({
    stem,
    picked: pick ?? null,
    isInFlight: true,
  }))

  const rows = await Promise.all(
    [...byHand, ...inFlight].map(async ({ stem, picked, isInFlight }) => {
      const task = await findTask(root, stem)
      if ('ok' in task) return []
      const plans = linkedPlans(root, task)
      if (isInFlight && plans.length < 2) return []
      const named = isInFlight ? readSessions(task.text) : []

      return plans
        .filter((plan) => !held.has(plan))
        .map((plan) => ({
          task: task.stem,
          plan,
          picked: picked && { model: picked.model, effort: picked.effort },
          isQueued: false,
          known: new Set(named.map((entry) => entry.sessionId)),
          expects: {
            branch: branchOfPlan(plan),
            name: sessionName(root, 'worker', slugOf(plan)),
            command: workerCommand(plan),
          },
        }))
    }),
  )

  return rows.flat()
}

interface Matched {
  readonly found: readonly {
    readonly row: HandRow
    readonly session: RosterSession
    readonly by: LaunchMatch
  }[]
  readonly several: readonly {
    readonly row: HandRow
    readonly sessions: readonly RosterSession[]
    readonly by: LaunchMatch
  }[]
}

/**
 * Tries the surest match over every row before the next, and drops a session
 * once it is matched, so a weaker match never moves it to another row.
 */
function matchRows(
  rows: readonly HandRow[],
  live: readonly RosterSession[],
  commandOf: LaunchedDeps['commandOf'],
): Matched {
  const read: Record<LaunchMatch, (session: RosterSession) => string | null> = {
    branch: (session) => session.branch,
    name: (session) => session.name,
    command: (session) => commandOf(session.sessionId),
  }
  const found: Matched['found'][number][] = []
  const several: Matched['several'][number][] = []
  let open = rows
  let free = live

  for (const by of MATCHES) {
    const expecting = open.filter((row) => row.expects[by] !== undefined)
    // Reading a log is slow, so none is opened for a row already matched.
    if (expecting.length === 0) continue
    const values = free.map((session) => ({
      session,
      value: read[by](session),
    }))

    for (const row of expecting) {
      const sessions = values
        .filter(({ value }) => value === row.expects[by])
        .map(({ session }) => session)
      if (sessions.length === 1) found.push({ row, session: sessions[0], by })
      else if (sessions.length > 1) several.push({ row, sessions, by })
    }

    const matched = new Set([
      ...found.map(({ session }) => session),
      ...several.flatMap(({ sessions }) => sessions),
    ])
    const settled = new Set([...found, ...several].map(({ row }) => row))
    open = open.filter((row) => !settled.has(row))
    free = free.filter((session) => !matched.has(session))
  }

  return { found, several }
}

/**
 * Writes one builder down, clearing the prompt last so a failed write leaves
 * the row for the next run. Answers what stopped it, or undefined.
 */
export async function settleRow(
  root: string,
  row: Pick<HandRow, 'task' | 'plan' | 'isQueued'>,
  session: LaunchedSession,
  board: {
    readonly isMoving: boolean
    readonly liveIds: ReadonlySet<string>
  },
): Promise<string | undefined> {
  const recorded = await recordSession(
    root,
    { kind: 'stem', stem: row.task },
    session.sessionId,
    session.name,
  )
  if (!recorded.ok) return recorded.message

  if (board.isMoving) {
    const promoted = await promoteTask(root, row.task, {
      roster: async () => board.liveIds,
    })
    if (!promoted.ok) return promoted.message
  }
  if (!row.isQueued) return undefined

  const removed = await removePrompts(root, {
    task: row.task,
    role: 'worker',
    plan: row.plan ?? undefined,
  })

  return removed.ok ? undefined : removed.message
}

/** A pick names a model family, so `opus` matches any version of it. */
function isAsPicked(picked: Picked | null, runs: RunsAt): boolean | null {
  if (picked === null) return null
  const checks = [
    runs.model === null ? null : runs.model.split('-').includes(picked.model),
    runs.effort === null ? null : runs.effort === picked.effort,
  ]
  if (checks.includes(false)) return false

  return checks.includes(null) ? null : true
}
