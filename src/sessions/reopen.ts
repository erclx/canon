import { existsSync } from 'node:fs'
import { type ClientRun, printedId, runClient } from '@/sessions/client'
import { type RunsAt, runsAt } from '@/sessions/context'
import type { FindOutcome, SessionRow } from '@/sessions/find'
import { type ClientIds, parseClientIds } from '@/sessions/reap'
import { launchCwd } from '@/sessions/said'
import { readTail } from '@/sessions/tail'

/**
 * How a session was closed. Claude Code still lists a `stopped` one and keeps
 * its settings, and a `removed` one is off that list with its log alone left.
 */
export type Closed = 'stopped' | 'removed'

export interface ReopenRequest {
  /** What the session is told on its first turn back. */
  readonly instructions: string
  readonly model?: string
  readonly effort?: string
  /** Leaves the question tool on, for a session a person will talk to. */
  readonly talk?: boolean
}

/** What a closed session's own log says about starting it again. */
export interface ClosedLog {
  /** Where the session was launched, or null where the log does not say. */
  readonly folder: string | null
  readonly folderStands: boolean
  readonly ranAt: RunsAt
}

export type ReopenRefusal =
  | 'bad-input'
  | 'not-found'
  | 'several'
  | 'live'
  | 'maybe-live'
  | 'desktop'
  | 'folder-gone'
  | 'no-list'
  | 'keeps-settings'
  | 'no-settings'

export interface ReopenRefused {
  readonly state: 'refused'
  readonly reason: ReopenRefusal
  readonly message: string
  /** The sessions to pick from, where the name did not settle on one. */
  readonly sessions?: readonly SessionRow[]
}

export interface ReopenPlan {
  readonly state: 'planned'
  readonly sessionId: string
  readonly name: string | null
  readonly closed: Closed
  readonly folder: string
  /** The arguments `claude` takes, ending on the instructions whole. */
  readonly args: readonly string[]
  /** The short id a launch of this same session prints. */
  readonly clientId: string
}

export type Reopened =
  | { readonly state: 'reopened' }
  | {
      readonly state: 'failed'
      readonly reason: 'launch-failed'
      readonly message: string
    }
  | {
      readonly state: 'failed'
      readonly reason: 'copy-started'
      readonly message: string
      readonly copy: {
        readonly id: string
        /** False where the client still lists the copy, or could not say. */
        readonly closed: boolean
      }
    }

export interface ReopenEffects {
  /** Runs `claude` with these arguments and never throws. */
  readonly run: (args: readonly string[], cwd?: string) => Promise<ClientRun>
  readonly pause: (ms: number) => Promise<void>
}

/** A background launch returns once the session is handed over. */
const LAUNCH_TIMEOUT_MS = 60_000

const TALK_ENDING = '-talk'

const SHORT_ID_LENGTH = 8

const SETTLE_READS = 6
const SETTLE_PAUSE_MS = 500

export function reopenEffects(binary = 'claude'): ReopenEffects {
  return {
    run: (args, cwd) =>
      runClient(binary, args, { cwd, timeoutMs: LAUNCH_TIMEOUT_MS }),
    pause: (ms) => new Promise((done) => setTimeout(done, ms)),
  }
}

/** Every background session Claude Code keeps, or undefined where unread. */
export async function savedSessions({
  run,
}: ReopenEffects): Promise<ClientIds> {
  const listing = await run(['agents', '--json', '--all'])
  return listing.exitCode === 0 ? parseClientIds(listing.stdout) : undefined
}

export function readClosedLog(transcript: string): ClosedLog {
  const folder = launchCwd(transcript)
  return {
    folder,
    folderStands: folder !== null && existsSync(folder),
    ranAt: lastRanAt(transcript),
  }
}

function lastRanAt(transcript: string): RunsAt {
  try {
    return runsAt(readTail(transcript))
  } catch {
    return { model: null, effort: null }
  }
}

function refuse(
  reason: ReopenRefusal,
  message: string,
  sessions?: readonly SessionRow[],
): ReopenRefused {
  return { state: 'refused', reason, message, ...(sessions && { sessions }) }
}

/** What the request alone gets wrong, ahead of any search. */
export function checkRequest(
  name: string,
  { instructions, model, effort }: ReopenRequest,
): ReopenRefused | null {
  if (name.trim() === '') {
    return refuse('bad-input', 'No name to find a session by.')
  }
  if (instructions.trim() === '') {
    return refuse(
      'bad-input',
      'No instructions, and a session opened without them sits idle.',
    )
  }
  const isWord = (value?: string) => value === undefined || /^\S+$/.test(value)
  if (!isWord(model) || !isWord(effort)) {
    return refuse('bad-input', '--model and --effort each take one word.')
  }
  return null
}

/** Settles a name on one session that is surely closed, or says why not. */
export function settleClosed(
  name: string,
  outcome: Exclude<FindOutcome, { state: 'elsewhere' }>,
): Extract<FindOutcome, { state: 'found' }> | ReopenRefused {
  if (outcome.state === 'none') {
    return refuse(
      'not-found',
      `No session of this project is named ${name}.`,
      outcome.sessions,
    )
  }
  if (outcome.state === 'several') {
    return refuse(
      'several',
      `${outcome.sessions.length} sessions are named ${name}. Pass the id of the one you mean.`,
      outcome.sessions,
    )
  }

  const { session } = outcome
  const { sessionId } = session
  if (session.live === null) {
    return refuse(
      'maybe-live',
      `The roster cannot say whether ${name} still runs, so starting it could make a second copy. Look for ${sessionId} in claude agents.`,
    )
  }
  if (session.live) {
    return refuse(
      'live',
      `${name} is still running, or waiting on a usage limit. Send ${sessionId} a message, or open it with claude attach.`,
    )
  }
  if (session.app === 'desktop') {
    return refuse(
      'desktop',
      `${name} was started in the desktop app, which reopens it itself.`,
    )
  }
  return outcome
}

/**
 * Picks the way back that fits how the session was closed. A stopped one takes
 * no option at all, since Claude Code answers any with a copy under a new id,
 * and a removed one has lost its settings and its name, so both are passed.
 */
export function planReopen(
  session: SessionRow,
  log: ClosedLog,
  saved: ClientIds,
  request: ReopenRequest,
): ReopenPlan | ReopenRefused {
  const { sessionId, name } = session
  const label = name ?? sessionId
  if (log.folder === null || !log.folderStands) {
    return refuse(
      'folder-gone',
      `${label} was launched in ${log.folder ?? 'a folder its log does not name'}, which is gone.`,
    )
  }
  if (saved === undefined) {
    return refuse(
      'no-list',
      'claude agents could not be read, so a stopped session and a removed one cannot be told apart.',
    )
  }

  const base = ['--bg', '--resume', sessionId]
  const prompt = ['--', request.instructions]
  const plan = {
    state: 'planned',
    sessionId,
    name,
    folder: log.folder,
  } as const

  const savedId = saved.get(sessionId)
  if (savedId !== undefined) {
    if (request.model || request.effort || request.talk) {
      return refuse(
        'keeps-settings',
        `${label} was stopped, so it keeps its own settings, and passing any starts a copy. Leave out --model, --effort, and --talk.`,
      )
    }
    return {
      ...plan,
      closed: 'stopped',
      args: [...base, ...prompt],
      clientId: savedId,
    }
  }

  const model = request.model ?? log.ranAt.model
  const effort = request.effort ?? log.ranAt.effort
  if (model === null || effort === null) {
    return refuse(
      'no-settings',
      `The log of ${label} does not say what it ran at. Pass both --model and --effort.`,
    )
  }
  const asks = request.talk || name?.endsWith(TALK_ENDING)
  return {
    ...plan,
    closed: 'removed',
    args: [
      ...base,
      '--model',
      model,
      '--effort',
      effort,
      ...(asks ? [] : ['--disallowedTools', 'AskUserQuestion']),
      ...(name === null ? [] : ['-n', name]),
      ...prompt,
    ],
    clientId: sessionId.slice(0, SHORT_ID_LENGTH),
  }
}

/**
 * Starts the planned session and trusts only the id the launch printed, since
 * Claude Code answers a resume it will not continue with a copy and exits 0.
 */
export async function launchReopen(
  plan: ReopenPlan,
  effects: ReopenEffects,
): Promise<Reopened> {
  const launch = await effects.run(plan.args, plan.folder)
  const id = printedId(launch.stdout)
  if (id === undefined) {
    const said = launch.output.trim()
    return {
      state: 'failed',
      reason: 'launch-failed',
      message: `claude named no session it started${said ? ` (${said})` : ''}. Check canon sessions list for ${plan.sessionId} before trying again.`,
    }
  }
  if (id === plan.clientId) return { state: 'reopened' }

  const closed = await closeCopy(id, effects)
  return {
    state: 'failed',
    reason: 'copy-started',
    message: closed
      ? `A copy started as ${id} in place of ${plan.sessionId}, and was closed. Nothing was reopened.`
      : `A copy started as ${id} in place of ${plan.sessionId}, and could not be closed. Run claude stop ${id}, then claude rm ${id}.`,
    copy: { id, closed },
  }
}

/** Judged by a fresh listing, since the client's own exit is unreliable. */
async function closeCopy(id: string, effects: ReopenEffects): Promise<boolean> {
  await effects.run(['stop', id])
  await effects.run(['rm', id])
  for (let read = 0; read < SETTLE_READS; read++) {
    if (read > 0) await effects.pause(SETTLE_PAUSE_MS)
    const saved = await savedSessions(effects)
    if (saved !== undefined && ![...saved.values()].includes(id)) return true
  }
  return false
}
