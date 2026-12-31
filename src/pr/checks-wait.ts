import { CHECKS_POLL_MS, nextPollMs, quotaSleepMs } from '@/pr/lift'

/** A check run or commit status on the tip. */
export interface CheckJob {
  readonly name: string
  readonly isDone: boolean
  /** The Actions workflow run it belongs to, absent on any other check. */
  readonly run?: string
}

/** What the earlier runs of one workflow say about the run now on the tip. */
export interface PriorRun {
  /** Jobs whose log shows no Playwright, so waiting on one finds no retried test. */
  readonly withoutPlaywright: ReadonlySet<string>
  /** Every other job the workflow has, which must be listed before a wait ends past a running one. */
  readonly awaited: readonly string[]
}

/** Keyed on the workflow run. A run left out has nothing settled. */
export type PriorRuns = ReadonlyMap<string, PriorRun>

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
  /**
   * Called at most once, on the first reading with a job to wait for. Without
   * it every job left in is waited for.
   */
  readPrior?(reading: T): Promise<PriorRuns>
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
      readonly prior: PriorRuns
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

/** Whether earlier runs show this job runs no Playwright, so its log can list no retried test. */
export function isWithoutPlaywright(
  { name, run }: CheckJob,
  prior: PriorRuns,
): boolean {
  if (run === undefined) return false
  return prior.get(run)?.withoutPlaywright.has(name) ?? false
}

const EXPRESSION = /\$\{\{.*?\}\}/

/**
 * Whether an earlier run's job name covers this one. GitHub lists a matrix job
 * it skipped under the unexpanded name, such as `E2E ${{ matrix.group }}`.
 */
export function matchesJob(listed: string, name: string): boolean {
  const literals = listed
    .split(EXPRESSION)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${literals.join('.*')}$`, 's').test(name)
}

/** Whether an unfinished run has yet to list a job whose log could matter. */
function hasUnlistedJob(jobs: readonly CheckJob[], prior: PriorRuns): boolean {
  return [...prior].some(([run, { awaited }]) => {
    const listed = jobs.filter((job) => job.run === run)
    const isFinished = listed.length > 0 && listed.every(({ isDone }) => isDone)
    return (
      !isFinished &&
      awaited.some((name) => !listed.some((job) => matchesJob(name, job.name)))
    )
  })
}

/**
 * The jobs of a listing with nothing left to wait for and whether each is done,
 * or undefined. One holding only skipped jobs is not finished, since the rest
 * have yet to start.
 */
function finishedJobs(
  { jobs, isPartial }: JobsReading,
  skip: readonly string[],
  prior: PriorRuns,
): string | undefined {
  const waited = jobs.filter(({ name }) => !isSkipped(name, skip))
  if (isPartial || waited.length === 0) return undefined
  const going = waited.filter(({ isDone }) => !isDone)
  if (going.some((job) => !isWithoutPlaywright(job, prior))) return undefined
  if (going.length > 0 && hasUnlistedJob(jobs, prior)) return undefined
  return JSON.stringify(
    waited.map(({ name, isDone }) => `${name} ${isDone}`).sort(),
  )
}

/**
 * Holds until every job is done on two reads in a row, bar the skipped ones and
 * any earlier runs show to run no Playwright, or until the branch conflicts or
 * the deadline. A failed job ends nothing, since the caller reads the logs of
 * the jobs beside it.
 */
export async function waitForJobs<T extends JobsReading>(
  api: ChecksWaitApi<T>,
  { waitSeconds, skip }: ChecksWaitOptions,
): Promise<ChecksWait<T>> {
  const started = api.now()
  const deadline = started + waitSeconds * 1000
  let gap = CHECKS_POLL_MS
  let before: string | undefined
  let prior: PriorRuns | undefined

  for (;;) {
    const reading = await api.read()
    const waitedSeconds = Math.round((api.now() - started) / 1000)
    if (reading === undefined) return { kind: 'refused', waitedSeconds }

    const jobs = sortJobs(reading.jobs, skip)
    const end = (
      reason: 'finished' | 'timeout' | 'conflicted',
    ): ChecksWait<T> => ({
      kind: 'read',
      reason,
      reading,
      jobs,
      prior: prior ?? new Map(),
      waitedSeconds,
    })
    if (reading.isConflicted) return end('conflicted')

    if (prior === undefined && jobs.unfinished.length > 0) {
      prior = await api.readPrior?.(reading)
    }
    const finished = finishedJobs(reading, skip, prior ?? new Map())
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
