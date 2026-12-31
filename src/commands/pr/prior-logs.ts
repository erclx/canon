import {
  type CheckJob,
  isSkipped,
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
  /^\.github\/(?:workflows|actions)\/|(?:^|\/)(?:package\.json|playwright[^/]*\.config\.[^/]+)$/

/** What the runner prints as a job ends, so a log without it was cut short. */
const LAST_LINE = 'Cleaning up orphan processes'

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
  /** The jobs of each earlier successful run of its workflow. */
  readonly earlier: readonly (readonly PriorJob[])[]
}

interface PriorQuery {
  readonly tip: string
  readonly jobs: readonly CheckJob[]
  readonly skip: readonly string[]
}

const NOTHING_SETTLED: PriorRuns = new Map()

/**
 * Sorts the jobs of each workflow still going on the tip by whether its earlier
 * logs show Playwright. Settles nothing when a listing is unread or the pull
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
  const wanted = histories.flatMap(({ run, earlier }) =>
    tellingJobs(earlier.flat()).filter(
      ({ name }) => !isSkipped(name, skip) && !isDone(run, name),
    ),
  )
  const reads = await mapPool(wanted, LOG_READS, async ({ id }) => {
    const log = await api.log(id)
    return log?.includes(LAST_LINE) && !startedPlaywright(log) ? [id] : []
  })
  const clean = new Set(reads.flat())
  return new Map(
    histories.map(({ run, earlier }) => [
      run,
      sortHistory(earlier, clean, skip),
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
        ? { run: String(id), earlier: jobs }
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

/** Whether every step ran, so the log would show Playwright if any step runs it. */
function ranEveryStep({ steps = [] }: PriorJob): boolean {
  return (
    steps.length > 0 &&
    steps.every(({ conclusion }) => conclusion !== 'skipped')
  )
}

/**
 * The successful jobs whose logs settle a name, being all of them once one ran
 * every step. A name that always skipped a step has none, since nothing says
 * which step that was.
 */
function tellingJobs(earlier: readonly PriorJob[]): readonly PriorJob[] {
  const successes = earlier.filter(({ conclusion }) => conclusion === 'success')
  const settleable = new Set(
    successes.filter(ranEveryStep).map(({ name }) => name),
  )
  return successes.filter(({ name }) => settleable.has(name))
}

const EXPRESSION = /\$\{\{.*?\}\}/

/** Whether a job name fits an unexpanded one, such as `E2E ${{ matrix.group }}`. */
function fitsTemplate(template: string, name: string): boolean {
  const literals = template
    .split(EXPRESSION)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${literals.join('.*')}$`, 's').test(name)
}

/** Sorts a workflow's job names, `clean` holding each job whose log shows no Playwright. */
function sortHistory(
  earlier: readonly (readonly PriorJob[])[],
  clean: ReadonlySet<number>,
  skip: readonly string[],
): PriorRun {
  const listings = earlier.map((jobs) => new Set(jobs.map(({ name }) => name)))
  const names = [
    ...new Set(listings.flatMap((listing) => [...listing])),
  ].filter((name) => !isSkipped(name, skip))
  const telling = tellingJobs(earlier.flat())
  const isSettled = (name: string): boolean => {
    const jobs = telling.filter((job) => job.name === name)
    return jobs.length > 0 && jobs.every(({ id }) => clean.has(id))
  }
  // GitHub lists a skipped matrix job under its unexpanded name, so a name listed beside it is another job.
  const isLegOf = (template: string, name: string): boolean =>
    EXPRESSION.test(template) &&
    fitsTemplate(template, name) &&
    !listings.some((listing) => listing.has(template) && listing.has(name))

  return {
    withoutPlaywright: new Set(names.filter(isSettled)),
    awaited: names
      .filter((name) => !isSettled(name))
      .filter((name) => !names.some((other) => isLegOf(name, other)))
      .map((name) => [name, ...names.filter((other) => isLegOf(other, name))]),
  }
}
