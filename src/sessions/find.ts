import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { typedText } from '@/sessions/conversation'
import { repositoryOf, type SessionReport } from '@/sessions/resolve'
import { isToolResult, launchCwd, stringOf } from '@/sessions/said'
import {
  entryMessage,
  parseEntry,
  readHead,
  readTail,
  type TranscriptTail,
} from '@/sessions/tail'
import { encodeProjectPath, locateTranscript } from '@/sessions/transcript'

/** The app a session was started in, whichever one it was resumed in later. */
export type SessionApp = 'terminal' | 'desktop' | 'unknown'

export interface SessionRow {
  readonly sessionId: string
  /** What the session is called now, or null where nothing ever named it. */
  readonly name: string | null
  readonly app: SessionApp
  /** Null where the roster cannot say, which a caller reads as still running. */
  readonly live: boolean | null
  /** Whether this is the session making the call. */
  readonly self: boolean
  readonly lastAt: string
  /** How the first prompt opens, to tell unnamed sessions apart. */
  readonly firstWords: string | null
}

export type FindOutcome =
  | {
      readonly state: 'found'
      readonly session: SessionRow
      readonly transcript: string
    }
  /** Nothing matched, with the newest few of the project, newest first. */
  | { readonly state: 'none'; readonly sessions: readonly SessionRow[] }
  /** More than one matched, every one of them listed, newest first. */
  | { readonly state: 'several'; readonly sessions: readonly SessionRow[] }
  /** The id names a session launched in another project. */
  | { readonly state: 'elsewhere' }

export interface FindOptions {
  /** The folder holding one subfolder of logs per project. */
  readonly projects: string
  /** The shared git directory a session must belong to. */
  readonly repository: string
  /** The main checkout and each linked worktree. */
  readonly roots: readonly string[]
  readonly roster: SessionReport
  /** The id of the session making the call, or null outside one. */
  readonly ownId: string | null
}

interface Log {
  readonly sessionId: string
  readonly transcript: string
  readonly name: string | null
  readonly lastAt: string
}

const NEWEST = 5
const FIRST_WORDS = 100

/** Covers the few logs whose name sits further back than the usual tail read. */
const WIDE_WINDOW_BYTES = 64 * 1024 * 1024

const APPS: Readonly<Record<string, SessionApp>> = {
  cli: 'terminal',
  'claude-desktop': 'desktop',
}

/**
 * A log outlives the worktree its session ran in, and git answers nothing for a
 * directory that is gone, so the nearest one still standing speaks for it.
 */
export function nearestExisting(path: string): string {
  let at = resolve(path)
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at)
  return at
}

/** The last value an entry type wrote, since a rename appends a new entry. */
function lastValue(
  lines: readonly string[],
  type: string,
  key: string,
): string | null {
  const mark = `"${type}"`
  for (const line of lines.toReversed()) {
    if (!line.includes(mark)) continue
    const entry = parseEntry(line)
    if (entry?.type === type) return stringOf(entry[key])
  }
  return null
}

function lastStamp(lines: readonly string[]): string | null {
  for (const line of lines.toReversed()) {
    const at = stringOf(parseEntry(line)?.timestamp)
    if (at !== null) return at
  }
  return null
}

function linesOf(tail: TranscriptTail): readonly string[] {
  const lines = tail.text.split('\n')
  return tail.cut ? lines.slice(1) : lines
}

/** Null for a log that vanished or cannot be opened. */
function readLog(transcript: string, sessionId: string): Log | null {
  try {
    const tail = readTail(transcript)
    let lines = linesOf(tail)
    const lastAt =
      lastStamp(lines) ?? new Date(statSync(transcript).mtimeMs).toISOString()
    let name = lastValue(lines, 'custom-title', 'customTitle')
    if (name === null && tail.cut) {
      lines = linesOf(readTail(transcript, WIDE_WINDOW_BYTES))
      name = lastValue(lines, 'custom-title', 'customTitle')
    }
    name ??= lastValue(lines, 'ai-title', 'aiTitle')
    return { sessionId, transcript, name, lastAt }
  } catch {
    return null
  }
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

/**
 * Reads the logs filed under this project's folders. The folder name is lossy,
 * so a sibling project can share a prefix and `isOurs` decides on each log.
 */
function readLogs({ projects, roots }: FindOptions): Log[] {
  const prefixes = roots.map(encodeProjectPath)
  const folders = namesIn(projects).filter((name) =>
    prefixes.some((prefix) => name === prefix || name.startsWith(`${prefix}-`)),
  )
  return folders.flatMap((folder) =>
    namesIn(join(projects, folder))
      .filter((file) => file.endsWith('.jsonl'))
      .flatMap((file) => {
        const transcript = join(projects, folder, file)
        return readLog(transcript, file.slice(0, -'.jsonl'.length)) ?? []
      }),
  )
}

/** The app and the first words, both of which the top of a log carries. */
function readOpening(
  transcript: string,
): Pick<SessionRow, 'app' | 'firstWords'> {
  let app: SessionApp | undefined
  let firstWords: string | null = null
  for (const line of readHead(transcript).split('\n')) {
    const entry = parseEntry(line)
    if (entry === null) continue
    const entrypoint = stringOf(entry.entrypoint)
    if (entrypoint !== null) app ??= APPS[entrypoint] ?? 'unknown'
    if (entry.type !== 'user' || entry.isMeta === true) continue

    const { content } = entryMessage(entry)
    if (isToolResult(content)) continue
    const words = typedText(content)?.replace(/\s+/g, ' ').trim()
    if (!words) continue
    firstWords = words.slice(0, FIRST_WORDS)
    break
  }
  return { app: app ?? 'unknown', firstWords }
}

/**
 * Null where the roster is missing, could not check this session's record, or
 * holds a record of something running that does not say which session it is.
 */
function isLive(sessionId: string, roster: SessionReport): boolean | null {
  if (roster.kind === 'absent') return null
  if (roster.sessions.some((row) => row.sessionId === sessionId)) return true
  const doubtful = [
    ...roster.sessions.filter((row) => row.sessionId === null),
    ...(roster.foreign ?? []),
    ...(roster.unplaced ?? []),
  ]
  const isDoubtful = doubtful.some(
    (row) => row.sessionId === null || row.sessionId === sessionId,
  )
  return isDoubtful ? null : false
}

function rowOf(log: Log, { roster, ownId }: FindOptions): SessionRow {
  const { sessionId, transcript, name, lastAt } = log
  return {
    sessionId,
    name,
    ...readOpening(transcript),
    live: isLive(sessionId, roster),
    self: sessionId === ownId,
    lastAt,
  }
}

/** A running session's name is the roster's, which a rename reaches first. */
function named(log: Log, roster: SessionReport): Log {
  if (roster.kind === 'absent') return log
  const row = roster.sessions.find(
    (session) => session.sessionId === log.sessionId,
  )
  return row === undefined ? log : { ...log, name: row.name }
}

async function isOurs(log: Log, repository: string): Promise<boolean> {
  const cwd = launchCwd(log.transcript)
  if (cwd === null) return false
  return (await repositoryOf(nearestExisting(cwd))) === repository
}

/** Takes the first `limit` logs of this project, reading no further than that. */
async function takeOurs(
  logs: readonly Log[],
  repository: string,
  limit: number,
): Promise<Log[]> {
  const ours: Log[] = []
  for (const log of logs) {
    if (ours.length === limit) break
    if (await isOurs(log, repository)) ours.push(log)
  }
  return ours
}

function normalized(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Finds one session of this project by name or id, live or ended. It never
 * guesses: two sessions under one name are both listed, and a name nothing
 * holds lists the newest few instead.
 */
export async function findSession(
  query: string,
  options: FindOptions,
): Promise<FindOutcome> {
  const { projects, repository, roster } = options
  const located = locateTranscript(query.trim(), projects)
  if (located !== null) {
    const log = readLog(located.transcript, query.trim())
    if (log !== null) {
      if (!(await isOurs(log, repository))) return { state: 'elsewhere' }
      return {
        state: 'found',
        session: rowOf(named(log, roster), options),
        transcript: log.transcript,
      }
    }
  }

  const logs = readLogs(options)
    .map((log) => named(log, roster))
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
  const matches = await takeOurs(
    logs.filter(
      ({ name }) => name !== null && normalized(name) === normalized(query),
    ),
    repository,
    Infinity,
  )

  const [only, ...rest] = matches
  if (only === undefined) {
    const newest = await takeOurs(logs, repository, NEWEST)
    return { state: 'none', sessions: newest.map((log) => rowOf(log, options)) }
  }
  if (rest.length > 0) {
    return {
      state: 'several',
      sessions: matches.map((log) => rowOf(log, options)),
    }
  }
  return {
    state: 'found',
    session: rowOf(only, options),
    transcript: only.transcript,
  }
}
