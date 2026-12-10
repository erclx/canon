// Reports worker, pull request, and hand-launch transitions as they happen,
// reading only. A crashed worker vanishes from the roster, which a watch on
// pull requests alone misses. A failed read never ends the hours-long loop.
import type { OpenPull } from '@/commands/pr/list'
import type { ListedPrompt } from '@/dispatch/prompts'
import type { ResolvedSession } from '@/sessions/resolve'

// Seconds between passes. A pass costs two cheap reads and the transitions it
// watches take minutes, so the number trades staleness against little. Raise it
// in a project whose workers run long.
export const INTERVAL_S = 60

// "waiting" never resolves on its own, unlike "busy" and "idle". The number sits
// well above INTERVAL_S, so several passes confirm a row, and well inside the
// ten-to-thirty-minute span a dispatched build ordinarily runs.
export const STALL_THRESHOLD_S = 300

export type Read<T> = { isOk: false } | { isOk: true; value: T }

export interface Worker {
  branch: string
  dwellMs: number
  id: string
  name: string
  status: string
}

/** A worker row the hand-launch queue holds, by the branch its plan derives. */
export interface QueuedWorker {
  branch: string
  label: string
}

export interface WatchState {
  /** Queued rows already reported launched, so a launch prints once. */
  launched: ReadonlySet<string>
  /** Names currently reported as stalled, so a stall prints once. */
  stalled: ReadonlySet<string>
  /** Null until a read succeeds, so each source keeps its own baseline flag. */
  pulls: null | readonly string[]
  workers: null | readonly Worker[]
}

export const initialState = (): WatchState => ({
  launched: new Set(),
  pulls: null,
  stalled: new Set(),
  workers: null,
})

// `sort` orders by byte, so a title with a non-ASCII first character prints in
// the order it always did rather than in UTF-16 code unit order.
const byBytes = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a), Buffer.from(b))

const rowOf = (worker: Worker): string =>
  [worker.name, worker.branch, worker.status, String(worker.dwellMs)].join('\t')

// Identity leaves the dwell out. It grows every second, so keying on it
// reported every worker as new on every pass.
const identityOf = (worker: Worker): string =>
  JSON.stringify([worker.name, worker.branch, worker.status])

const unseen = <T>(
  current: readonly T[],
  previous: readonly T[],
  key: (item: T) => string,
): T[] => {
  const known = new Set(previous.map(key))

  return current.filter((item) => !known.has(key(item)))
}

const stallLines = (
  workers: readonly Worker[],
  previous: ReadonlySet<string>,
  thresholdS: number,
): { lines: string[]; stalled: Set<string> } => {
  const stalled = new Set(previous)
  const lines: string[] = []

  for (const worker of workers) {
    if (worker.name === '') continue

    if (worker.status !== 'waiting') {
      stalled.delete(worker.name)
      continue
    }

    if (worker.dwellMs === -1) {
      if (!stalled.has(worker.name)) {
        lines.push(`WORKER-UNMEASURABLE ${worker.name} ${worker.branch}`)
        stalled.add(worker.name)
      }
      continue
    }

    const dwellS = Math.trunc(worker.dwellMs / 1000)
    if (dwellS < thresholdS) {
      stalled.delete(worker.name)
    } else if (!stalled.has(worker.name)) {
      lines.push(`WORKER-STOPPED ${worker.name} ${worker.branch} ${dwellS}s`)
      stalled.add(worker.name)
    }
  }

  return { lines, stalled }
}

const launchKey = (queued: QueuedWorker): string =>
  `${queued.label}\t${queued.branch}`

// A key leaves the set once its row leaves the queue, so a row queued again
// after a failed launch reports its next launch too.
const launchLines = (
  queue: readonly QueuedWorker[],
  workers: readonly Worker[],
  previous: ReadonlySet<string>,
): { launched: Set<string>; lines: string[] } => {
  const launched = new Set<string>()
  const lines: string[] = []

  const ordered = [...queue].sort((a, b) => byBytes(launchKey(a), launchKey(b)))
  for (const queued of ordered) {
    const key = launchKey(queued)
    if (previous.has(key)) {
      launched.add(key)
      continue
    }

    const holder = workers.find((worker) => worker.branch === queued.branch)
    if (holder === undefined) continue

    lines.push(`LAUNCHED ${queued.label} -> ${holder.name} [${holder.id}]`)
    launched.add(key)
  }

  return { launched, lines }
}

/**
 * One pass over three reads. A failed read is reported and the previous baseline
 * kept, since reading an empty result as the current state would report every
 * worker gone and every pull request new on the pass after.
 */
export const pass = (
  state: WatchState,
  pulls: Read<string[]>,
  workers: Read<Worker[]>,
  queue: Read<QueuedWorker[]> = { isOk: true, value: [] },
  thresholdS = STALL_THRESHOLD_S,
): { lines: string[]; state: WatchState } => {
  const lines: string[] = []

  if (!pulls.isOk) {
    lines.push(
      'watch: the open pull request list failed to load, so none is classified this pass',
    )
  }
  if (!workers.isOk) {
    lines.push(
      'watch: the session roster failed to load, so no worker is classified this pass',
    )
  }
  if (!queue.isOk) {
    lines.push(
      'watch: the dispatch queue failed to load, so no hand launch is matched this pass',
    )
  }

  if (pulls.isOk && state.pulls !== null) {
    lines.push(
      ...unseen(pulls.value, state.pulls, (line) => line).sort(byBytes),
    )
  }

  let launched = state.launched
  let stalled = state.stalled
  if (workers.isOk) {
    const sorted = [...workers.value].sort((a, b) =>
      byBytes(rowOf(a), rowOf(b)),
    )
    if (state.workers !== null) {
      const changed = unseen(sorted, state.workers, identityOf)
      lines.push(...changed.map((worker) => `WORKER ${rowOf(worker)}`))

      const names = new Set(sorted.map((worker) => worker.name))
      const gone = [...new Set(state.workers.map((worker) => worker.name))]
        .filter((name) => !names.has(name))
        .sort(byBytes)
      lines.push(...gone.map((name) => `WORKER-GONE ${name}`))
    }

    const stalls = stallLines(sorted, stalled, thresholdS)
    lines.push(...stalls.lines)
    stalled = stalls.stalled

    if (queue.isOk && queue.value.length === 0) {
      launched = new Set()
    } else if (queue.isOk) {
      const launches = launchLines(queue.value, sorted, launched)
      lines.push(...launches.lines)
      launched = launches.launched
    }
  }

  return {
    lines,
    state: {
      launched,
      pulls: pulls.isOk ? pulls.value : state.pulls,
      stalled,
      workers: workers.isOk ? workers.value : state.workers,
    },
  }
}

/** The `PR-OPEN` line for each open pull request, in the order given. */
export const pullLines = (pulls: readonly OpenPull[]): string[] =>
  pulls.map((pull) => `PR-OPEN #${pull.number} ${pull.headRef} ${pull.title}`)

/**
 * Every session holding a non-base branch in this repository is a worker, since
 * an `orchestrator-` prefix match misses every hand-launched one. The name stays
 * whole, since one the client writes carries spaces.
 */
export const workersOf = (
  sessions: readonly ResolvedSession[],
  repository: string,
  base: string,
): Worker[] =>
  sessions.flatMap((session) =>
    session.repository !== repository ||
    session.branch === null ||
    session.branch === base
      ? []
      : [
          {
            branch: session.branch,
            dwellMs: session.statusDwellMs ?? -1,
            id: session.sessionId ?? '',
            name: session.name,
            status: session.status,
          },
        ],
  )

/**
 * The worker rows the hand-launch queue holds. Planner and reviewer rows stay
 * on the operator's word, since neither takes a branch of its own.
 */
export const queuedWorkers = (
  prompts: readonly ListedPrompt[],
): QueuedWorker[] =>
  prompts.flatMap((prompt) =>
    prompt.role === 'worker' && prompt.branch !== undefined
      ? [{ branch: prompt.branch, label: prompt.label }]
      : [],
  )

/** The three sources a pass reads, each answering a failed read rather than throwing. */
export interface WatchReads {
  readonly pulls: () => Promise<Read<string[]>>
  readonly workers: () => Promise<Read<Worker[]>>
  readonly queue: () => Promise<Read<QueuedWorker[]>>
}

export interface WatchIo {
  readonly out: (line: string) => void
  readonly sleep: (ms: number) => Promise<void>
}

/**
 * Passes every `intervalS` seconds until the signal aborts, which only a test
 * sends, so the verb runs until it is killed.
 */
export const runWatch = async (
  reads: WatchReads,
  io: WatchIo,
  intervalS: number = INTERVAL_S,
  signal?: AbortSignal,
): Promise<void> => {
  let state = initialState()

  while (signal?.aborted !== true) {
    const [pulls, workers, queue] = await Promise.all([
      reads.pulls(),
      reads.workers(),
      reads.queue(),
    ])
    const result = pass(state, pulls, workers, queue)
    for (const line of result.lines) io.out(line)
    state = result.state
    await io.sleep(intervalS * 1000)
  }
}
