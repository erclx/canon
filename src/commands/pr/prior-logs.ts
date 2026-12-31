import {
  type CheckJob,
  isSkipped,
  matchesJob,
  type PriorRun,
  type PriorRuns,
} from '@/pr/checks-wait'
import type { RawWorkflowRun } from '@/pr/checks'
import { startedPlaywright } from '@/pr/retried'
import { mapPool } from '@/commands/pr/evidence'
import { readJson } from '@/commands/pr/gates'
import { everyTouchedPath, listPullFiles, readJobLog } from '@/commands/pr/pull'

/** The most logs read at once, since each can run to megabytes. */
export const LOG_READS = 6

/** How many earlier successful runs of a workflow are searched for a job. */
const HISTORY = 5

/** A change here can put Playwright in a job whose earlier log shows none. */
const CAN_ADD_PLAYWRIGHT =
  /^\.github\/workflows\/|(?:^|\/)(?:package\.json|playwright[^/]*\.config\.[^/]+)$/

export interface PriorLogsApi {
  /** One read under the repository's REST path, undefined when it failed. */
  json(path: string): Promise<unknown>
  /** One job's log, null when GitHub serves none. */
  log(job: number): Promise<string | null>
  /** Every path the pull request touches, undefined when unread. */
  changedPaths(): Promise<readonly string[] | undefined>
}

export function priorLogsApi(
  root: string,
  number: number | undefined,
): PriorLogsApi {
  return {
    json: (path) => readJson(root, path),
    log: (job) => readJobLog(root, job),
    changedPaths: async () => {
      const files =
        number === undefined ? undefined : await listPullFiles(root, number)
      return files && everyTouchedPath(files)
    },
  }
}

/** One row of `repos/{owner}/{repo}/actions/runs/<id>/jobs`. */
interface PriorJob {
  readonly id: number
  readonly name: string
  readonly conclusion: string | null
  readonly steps?: readonly { readonly conclusion?: string | null }[]
}

interface RunHistory {
  readonly run: string
  /** The jobs of its workflow's earlier successful runs, newest run first. */
  readonly jobs: readonly PriorJob[]
}

interface PriorQuery {
  readonly tip: string
  readonly jobs: readonly CheckJob[]
  readonly skip: readonly string[]
}

const NOTHING_SETTLED: PriorRuns = new Map()

/**
 * Sorts the jobs of each workflow still going on the tip by whether an earlier
 * log shows Playwright. Settles nothing when a listing is unread or the pull
 * request could have added Playwright to a job, so every job is waited for.
 */
export async function readPriorRuns(
  api: PriorLogsApi,
  { tip, jobs, skip }: PriorQuery,
): Promise<PriorRuns> {
  const changed = await api.changedPaths()
  if (changed === undefined) return NOTHING_SETTLED
  if (changed.some((path) => CAN_ADD_PLAYWRIGHT.test(path))) {
    return NOTHING_SETTLED
  }
  const histories = await readHistories(api, tip)
  if (histories === undefined) return NOTHING_SETTLED

  const isDone = (run: string, name: string): boolean =>
    jobs.some((job) => job.run === run && job.name === name && job.isDone)
  const wanted = histories.flatMap(({ run, jobs: earlier }) =>
    fullestJobs(earlier).filter(
      ({ name }) => !isSkipped(name, skip) && !isDone(run, name),
    ),
  )
  const reads = await mapPool(wanted, LOG_READS, async ({ id }) => {
    const log = await api.log(id)
    return log !== null && !startedPlaywright(log) ? [id] : []
  })
  const withoutPlaywright = new Set(reads.flat())
  return new Map(
    histories.map(({ run, jobs: earlier }) => [
      run,
      sortHistory(earlier, withoutPlaywright, skip),
    ]),
  )
}

/** The earlier jobs of each unfinished run on the tip, undefined when any listing went unread. */
async function readHistories(
  api: PriorLogsApi,
  tip: string,
): Promise<readonly RunHistory[] | undefined> {
  const runs = await readRuns(api, `actions/runs?head_sha=${tip}&per_page=100`)
  if (runs === undefined) return undefined
  const unfinished = runs.filter(({ status }) => status !== 'completed')
  const histories = await Promise.all(
    unfinished.map(async ({ id, workflow_id }) => {
      const earlier = await readRuns(
        api,
        `actions/workflows/${workflow_id}/runs?status=success&per_page=${HISTORY}`,
      )
      if (earlier === undefined) return undefined
      const jobs = await Promise.all(earlier.map((run) => readJobs(api, run)))
      return jobs.every((rows) => rows !== undefined)
        ? { run: String(id), jobs: jobs.flat() }
        : undefined
    }),
  )
  return histories.every((history) => history !== undefined)
    ? histories
    : undefined
}

async function readRuns(
  api: PriorLogsApi,
  path: string,
): Promise<readonly RawWorkflowRun[] | undefined> {
  const read = (await api.json(path)) as
    | { readonly workflow_runs?: readonly RawWorkflowRun[] }
    | undefined
  return Array.isArray(read?.workflow_runs) ? read.workflow_runs : undefined
}

/** One run's jobs, undefined when unread or longer than the page. */
async function readJobs(
  api: PriorLogsApi,
  { id }: RawWorkflowRun,
): Promise<readonly PriorJob[] | undefined> {
  const read = (await api.json(`actions/runs/${id}/jobs?per_page=100`)) as
    | { readonly total_count?: number; readonly jobs?: readonly PriorJob[] }
    | undefined
  if (!Array.isArray(read?.jobs)) return undefined
  return (read.total_count ?? 0) > read.jobs.length ? undefined : read.jobs
}

const skippedSteps = ({ steps = [] }: PriorJob): number =>
  steps.filter(({ conclusion }) => conclusion === 'skipped').length

/**
 * The one successful job per name whose log says most, being the newest of those
 * that skipped the fewest steps, since a skipped step may be the one that runs
 * Playwright.
 */
function fullestJobs(earlier: readonly PriorJob[]): readonly PriorJob[] {
  const fullest = new Map<string, PriorJob>()
  for (const job of earlier) {
    if (job.conclusion !== 'success') continue
    const held = fullest.get(job.name)
    if (held === undefined || skippedSteps(job) < skippedSteps(held)) {
      fullest.set(job.name, job)
    }
  }
  return [...fullest.values()]
}

function sortHistory(
  earlier: readonly PriorJob[],
  withoutPlaywright: ReadonlySet<number>,
  skip: readonly string[],
): PriorRun {
  const without = new Set(
    earlier.flatMap(({ id, name }) =>
      withoutPlaywright.has(id) ? [name] : [],
    ),
  )
  const ran = new Set(fullestJobs(earlier).map(({ name }) => name))
  // A matrix job lists its unexpanded name when skipped, which the names another run expanded stand in for.
  const isExpanded = (name: string): boolean =>
    !ran.has(name) && [...ran].some((other) => matchesJob(name, other))
  const names = [...new Set(earlier.map(({ name }) => name))]
  return {
    withoutPlaywright: without,
    awaited: names.filter(
      (name) =>
        !without.has(name) && !isSkipped(name, skip) && !isExpanded(name),
    ),
  }
}
