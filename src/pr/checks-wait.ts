import { CHECKS_POLL_MS, nextPollMs, quotaSleepMs } from '@/pr/lift'

/** A check run or commit status on the tip. */
export interface CheckJob {
  readonly name: string
  readonly isDone: boolean
}

export interface JobsReading {
  readonly jobs: readonly CheckJob[]
  /** The listing left rows out, so a job may be going that it does not name. */
  readonly isPartial: boolean
  /** The branch conflicts with its base, so no job will start. */
  readonly isConflicted: boolean
}

/** One listing sorted by what the caller asked to leave out, each name once. */
export interface SortedJobs {
  readonly skipped: readonly string[]
  readonly unfinished: readonly string[]
  /** Each skip matching no job, so a typing mistake never reads as a skip. */
  readonly unmatchedSkips: readonly string[]
}

export interface ChecksWaitApi<T extends JobsReading> {
  /** Undefined when a read failed, which ends the wait. */
  read(): Promise<T | undefined>
  sleep(ms: number): Promise<void>
  now(): number
  readQuotaShare?(): Promise<number | undefined>
}

export interface ChecksWaitOptions {
  readonly waitSeconds: number
  readonly skip: readonly string[]
}

export type ChecksWait<T extends JobsReading> =
  | {
      readonly kind: 'read'
      readonly reason: 'finished' | 'timeout' | 'conflicted'
      readonly reading: T
      readonly jobs: SortedJobs
      readonly waitedSeconds: number
    }
  | { readonly kind: 'refused'; readonly waitedSeconds: number }

/**
 * How long a finished listing has to hold. GitHub lists a job only once the
 * jobs it needs are done, so for a moment nothing is going and more is to come.
 */
const CONFIRM_MS = 10_000

/** Whether a skip names this job, by any part of its name in either case. */
export function isSkipped(name: string, skip: readonly string[]): boolean {
  const lower = name.toLowerCase()
  return skip.some((part) => lower.includes(part.toLowerCase()))
}

export function sortJobs(
  jobs: readonly CheckJob[],
  skip: readonly string[],
): SortedJobs {
  const names = (rows: readonly CheckJob[]): string[] => [
    ...new Set(rows.map(({ name }) => name)),
  ]
  return {
    skipped: names(jobs.filter(({ name }) => isSkipped(name, skip))),
    unfinished: names(
      jobs.filter(({ name, isDone }) => !isDone && !isSkipped(name, skip)),
    ),
    unmatchedSkips: skip.filter(
      (part) => !jobs.some(({ name }) => isSkipped(name, [part])),
    ),
  }
}

/**
 * The names of a listing with nothing left to wait for, or undefined. One
 * holding only skipped jobs is not finished, since the rest have yet to start.
 */
function finishedNames(
  { jobs, isPartial }: JobsReading,
  skip: readonly string[],
): string | undefined {
  const waited = jobs.filter(({ name }) => !isSkipped(name, skip))
  if (isPartial || waited.length === 0) return undefined
  if (waited.some(({ isDone }) => !isDone)) return undefined
  return JSON.stringify(waited.map(({ name }) => name).sort())
}

/**
 * Holds until every job but the skipped ones is done on two reads in a row, the
 * branch conflicts, or the deadline. A failed job ends nothing, since the
 * caller reads the logs of the jobs beside it.
 */
export async function waitForJobs<T extends JobsReading>(
  api: ChecksWaitApi<T>,
  { waitSeconds, skip }: ChecksWaitOptions,
): Promise<ChecksWait<T>> {
  const started = api.now()
  const deadline = started + waitSeconds * 1000
  let gap = CHECKS_POLL_MS
  let before: string | undefined

  for (;;) {
    const reading = await api.read()
    const waitedSeconds = Math.round((api.now() - started) / 1000)
    if (reading === undefined) return { kind: 'refused', waitedSeconds }

    const end = (
      reason: 'finished' | 'timeout' | 'conflicted',
    ): ChecksWait<T> => ({
      kind: 'read',
      reason,
      reading,
      jobs: sortJobs(reading.jobs, skip),
      waitedSeconds,
    })
    if (reading.isConflicted) return end('conflicted')

    const finished = finishedNames(reading, skip)
    const left = deadline - api.now()
    if (finished !== undefined && (finished === before || left <= 0)) {
      return end('finished')
    }
    if (left <= 0) return end('timeout')
    before = finished

    if (finished !== undefined) {
      await api.sleep(Math.min(CONFIRM_MS, left))
      continue
    }
    const share = await api.readQuotaShare?.()
    await api.sleep(Math.min(quotaSleepMs(gap, share), left))
    gap = nextPollMs(gap)
  }
}
