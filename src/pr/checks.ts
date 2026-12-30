import {
  type ChecksState,
  type RawCheck,
  rollup,
  rollupRequired,
} from '@/targets/pulls'

/** One row of `repos/{owner}/{repo}/commits/<sha>/check-runs`. */
export interface RawCheckRun {
  readonly head_sha?: string
  readonly status?: string
  readonly conclusion?: string | null
  readonly name?: string
  readonly id?: number
  /** The run's page, which a failing check is named with. */
  readonly details_url?: string
  /** The app that reported it. Only an Actions run keeps a job log. */
  readonly app?: { readonly slug?: string } | null
}

/** One row of `repos/{owner}/{repo}/commits/<sha>/status`, newest per context already. */
export interface RawStatus {
  readonly context?: string
  readonly state?: string
  /** The page the status links, which a failing status is named with. */
  readonly target_url?: string
}

/** A gating check that failed the tip, named so a reader need not find it by hand. */
export interface FailedCheck {
  /** The check-run name, or the commit status context. */
  readonly name: string
  /** As the API spells it, so `cancelled` tells a cancelled run from a real `failure`. */
  readonly conclusion: string
  /** The run or status page, absent when the API gave none. */
  readonly url?: string
  /** Why GitHub says it never started the job, present only on one it did not start. */
  readonly message?: string
}

/** What that endpoint returns, count and rows apart. */
export interface CheckRunListing {
  readonly total_count?: number
  readonly check_runs?: readonly RawCheckRun[]
}

export interface ChecksReading {
  readonly state: ChecksState
  /** The commit the answer describes. */
  readonly tip: string
  /** Runs the listing carried for the tip. */
  readonly matched: number
  /** Runs the listing carried for some other commit. */
  readonly foreign: number
  /** What the endpoint said it holds, which can exceed the rows it returned. */
  readonly reported: number
  /** Runs `matched` carried for a check name this reading already kept a newer run for. */
  readonly collapsed: number
  /**
   * Failing checks outside the required set, present only when a required set
   * was read, so a reading over every check keeps its old shape.
   */
  readonly advisory?: readonly string[]
  /** Checks outside the required set still going, present exactly when `advisory` is. */
  readonly running?: readonly string[]
  /** The gating checks that failed, sorted by name, present only on a `failing` state. */
  readonly failed?: readonly FailedCheck[]
}

/**
 * Reads the check names a base branch's rules require, from
 * `repos/{owner}/{repo}/rules/branches/<base>`. Undefined when the answer is not
 * a rule list, so the caller falls back to every check, as for classic protection.
 */
export function requiredChecks(
  rules: unknown,
): ReadonlySet<string> | undefined {
  if (!Array.isArray(rules)) return undefined

  const names = new Set<string>()
  for (const rule of rules as readonly RequiredRule[]) {
    if (rule?.type !== 'required_status_checks') continue
    for (const check of rule.parameters?.required_status_checks ?? []) {
      if (typeof check.context === 'string') names.add(check.context)
    }
  }
  return names
}

interface RequiredRule {
  readonly type?: string
  readonly parameters?: {
    readonly required_status_checks?: readonly { readonly context?: unknown }[]
  }
}

export interface ConflictedReading extends ChecksReading {
  /** The branch conflicts with its base, so no run will ever start for the tip. */
  readonly conflicted: boolean
  /** The pull request's `mergeStateStatus`, absent when the read carried none. */
  readonly mergeState?: string
}

/**
 * Tells a conflicted pull request from a tip whose runs have not started, since
 * a conflict gets no merge ref and an empty listing reads pending. Only `DIRTY`
 * separates them, and only while no run belongs to the tip; `UNKNOWN` is not one.
 */
export function withMergeState(
  mergeState: string | undefined,
  reading: ChecksReading,
): ConflictedReading {
  return {
    ...reading,
    conflicted: mergeState === 'DIRTY' && reading.matched === 0,
    ...(mergeState !== undefined && { mergeState }),
  }
}

/**
 * Puts a check-run row into the shape `rollup` reads. REST spells statuses
 * lowercase and `rollup` reads the GraphQL enum, so the vocabulary converts at
 * this boundary, and a null conclusion becomes absent, meaning not concluded.
 */
function adapt(run: RawCheckRun): RawCheck {
  return {
    ...(run.name !== undefined && { name: run.name }),
    ...(run.status !== undefined && { status: run.status.toUpperCase() }),
    ...(run.conclusion !== undefined &&
      run.conclusion !== null && {
        conclusion: run.conclusion.toUpperCase(),
      }),
  }
}

/**
 * Keeps the newest run per check name, so a re-triggered gate's stale run does
 * not outvote its rerun. A nameless run keys on its own position, a run with an
 * `id` outranks one without, and a tie keeps whichever occurs later.
 */
function newestPerCheck(runs: readonly RawCheckRun[]): {
  readonly kept: readonly RawCheckRun[]
  readonly collapsed: number
} {
  const bestByKey = new Map<string, RawCheckRun>()

  runs.forEach((run, index) => {
    const key = run.name !== undefined ? `name:${run.name}` : `pos:${index}`
    const existing = bestByKey.get(key)
    const keepCurrent =
      existing === undefined ||
      (existing.id === undefined && run.id === undefined) ||
      (run.id !== undefined &&
        (existing.id === undefined || run.id >= existing.id))
    if (keepCurrent) bestByKey.set(key, run)
  })

  const kept = [...bestByKey.values()]
  return { kept, collapsed: runs.length - kept.length }
}

/**
 * Collapses a check-run listing to one word about one commit. A sha is not
 * enough, since a count with an empty row list, or a run for another commit,
 * reads `pending` rather than a false `passing`, and the rollup reads kept rows.
 */
export function collapseChecks(
  tip: string,
  listing: CheckRunListing,
  required?: ReadonlySet<string>,
  statuses: readonly RawStatus[] | null = [],
): ChecksReading {
  const runs = listing.check_runs ?? []
  const matched = runs.filter((run) => run.head_sha === tip)
  const { kept, collapsed } = newestPerCheck(matched)
  const reading = {
    tip,
    matched: matched.length,
    foreign: runs.length - matched.length,
    reported: listing.total_count ?? runs.length,
    collapsed,
    ...(required !== undefined && { advisory: [], running: [] }),
  }

  if (reading.foreign > 0) return { ...reading, state: 'pending' }

  // A count above the rows returned is a partial listing, which could hide a failing run.
  if (reading.reported > runs.length) return { ...reading, state: 'pending' }

  const gatesByName = required !== undefined && required.size > 0
  // A required set reads an unread list as none, and nothing required holds a pass back on it.
  const statusRows: RawCheck[] = (statuses ?? []).map((status) => ({
    ...(status.context !== undefined && { name: status.context }),
    state: (status.state ?? '').toUpperCase(),
  }))
  const runRows = kept.map(adapt)
  const rows = [...runRows, ...statusRows]
  const named: FailedCheck[] = [
    ...kept.map((run) =>
      failedCheck(run.name, run.conclusion, run.details_url),
    ),
    ...(statuses ?? []).map((status) =>
      failedCheck(status.context, status.state, status.target_url),
    ),
  ]
  if (rows.length === 0) return { ...reading, state: 'pending' }
  // A status can land before any workflow is listed, which must not read as CI passing.
  if (!gatesByName && runRows.length === 0) {
    return { ...reading, state: 'pending' }
  }

  const { state, advisory, running, failed } = rollupRequired(rows, required)
  const unreadHolds = !gatesByName && statuses === null && state === 'passing'
  return {
    ...reading,
    state: unreadHolds ? 'pending' : (state ?? 'pending'),
    ...(required !== undefined && { advisory, running }),
    ...(state === 'failing' && {
      failed: failedRows(rows, named, new Set(failed)),
    }),
  }
}

function failedCheck(
  name: string | undefined,
  conclusion: string | null | undefined,
  url: string | undefined,
): FailedCheck {
  return {
    name: name ?? '',
    conclusion: (conclusion ?? '').toLowerCase(),
    ...(url !== undefined && url !== '' && { url }),
  }
}

/**
 * The rows the rollup named as failing the gate, each with its own conclusion
 * and link. A name is matched with the row's own failure, since a run and a
 * status can share one and only the failed side is named.
 */
function failedRows(
  rows: readonly RawCheck[],
  named: readonly FailedCheck[],
  names: ReadonlySet<string>,
): FailedCheck[] {
  return rows
    .flatMap((row, index) => {
      const check = named[index]
      return check !== undefined &&
        names.has(row.name ?? '') &&
        rollup([row]) === 'failing'
        ? [check]
        : []
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The fields of `repos/{owner}/{repo}/actions/jobs/<id>` that say whether it ran. */
export interface RawJob {
  readonly conclusion?: string | null
  readonly steps?: readonly unknown[]
  readonly runner_id?: number | null
  readonly runner_name?: string | null
}

/**
 * Whether GitHub failed a job without running it, read off the job's record and
 * never the message beside it, whose wording can change. A field left out proves
 * nothing, and a job canceled in the queue has no step or runner either.
 */
export function isNeverStarted(job: RawJob): boolean {
  return (
    job.conclusion === 'failure' &&
    job.steps?.length === 0 &&
    (job.runner_id === 0 || job.runner_id === null) &&
    !job.runner_name
  )
}

/**
 * The failed Actions runs worth a job read, being every failure that gates the
 * tip. Empty unless the tip would pass with those runs passing, so a check still
 * running, canceled, unread, or failed from another app leaves nothing to ask.
 */
export function unstartedCandidates(
  tip: string,
  listing: CheckRunListing,
  required: ReadonlySet<string> | undefined,
  statuses: readonly RawStatus[] | null = [],
): readonly (RawCheckRun & { readonly id: number })[] {
  const reading = collapseChecks(tip, listing, required, statuses)
  const failed = new Set(reading.failed?.map((check) => check.name))
  const { kept } = newestPerCheck(
    (listing.check_runs ?? []).filter((run) => run.head_sha === tip),
  )
  const candidates = kept.flatMap((run) =>
    run.id !== undefined &&
    run.conclusion === 'failure' &&
    run.app?.slug === 'github-actions' &&
    failed.has(run.name ?? '')
      ? [{ ...run, id: run.id }]
      : [],
  )
  const ids = new Set(candidates.map((run) => run.id))
  const others = collapseChecks(
    tip,
    {
      ...listing,
      check_runs: listing.check_runs?.map((run) =>
        run.id !== undefined && ids.has(run.id)
          ? { ...run, conclusion: 'success' }
          : run,
      ),
    },
    required,
    statuses,
  )
  return others.state === 'passing' ? candidates : []
}

/**
 * Every other failure that could gate the tip and no newer pass cleared, off a
 * `filter=all` listing. A rerun can skip a check that failed, under another name
 * for a matrix job, so each name counts. Undefined on a partial listing.
 */
export function unprovenFailures(
  tip: string,
  candidates: readonly RawCheckRun[],
  everyAttempt: CheckRunListing,
  required: ReadonlySet<string> | undefined,
): readonly RawCheckRun[] | undefined {
  const listed = everyAttempt.check_runs ?? []
  if ((everyAttempt.total_count ?? listed.length) > listed.length) {
    return undefined
  }

  const runs = listed.filter((run) => run.head_sha === tip)
  const gatesByName = required !== undefined && required.size > 0
  const ids = new Set(candidates.map((run) => run.id))
  const isCleared = (failure: RawCheckRun): boolean =>
    runs.some(
      (run) =>
        run.name === failure.name &&
        run.conclusion === 'success' &&
        (run.id ?? 0) > (failure.id ?? 0),
    )
  return runs.filter(
    (run) =>
      !ids.has(run.id) &&
      (!gatesByName || required.has(run.name ?? '')) &&
      run.conclusion !== 'cancelled' &&
      rollup([adapt(run)]) === 'failing' &&
      !isCleared(run),
  )
}

/** One row of `repos/{owner}/{repo}/actions/runs?head_sha=<sha>`. */
export interface RawWorkflowRun {
  readonly id?: number
  readonly workflow_id?: number
  readonly name?: string
  readonly event?: string
  readonly status?: string
  readonly head_sha?: string
  readonly created_at?: string
}

/** How long a run may sit queued with no job before it reads as stalled. */
export const STALL_SECONDS = 600

/**
 * Whether a gating check has no row on the tip, the only pending reading a
 * stalled run can explain. A non-empty required set gates by name, and an unread
 * or empty one by every check, so a stalled run nothing requires ends no wait.
 */
export function missesGatingCheck(
  tip: string,
  listing: CheckRunListing,
  required: ReadonlySet<string> | undefined,
  statuses: readonly RawStatus[] = [],
): boolean {
  const reported = new Set<string>()
  for (const run of listing.check_runs ?? []) {
    if (run.head_sha === tip && run.name !== undefined) reported.add(run.name)
  }
  if (required === undefined || required.size === 0) return reported.size === 0

  for (const status of statuses) {
    if (status.context !== undefined) reported.add(status.context)
  }
  return [...required].some((name) => !reported.has(name))
}

/** A run GitHub queued for the tip and never gave a job. */
export interface StalledRun {
  readonly id: number
  readonly workflow: string
  readonly queuedSeconds: number
}

/**
 * The newest run per workflow and event on the tip that has sat queued past the
 * bound. The key excludes a stuck run once a close and reopen replaces it, and
 * the event joins it since a `workflow_dispatch` run replaces nothing it gates.
 */
export function stallCandidates(
  tip: string,
  runs: readonly RawWorkflowRun[],
  now: number,
  boundSeconds: number,
): readonly StalledRun[] {
  const newest = new Map<string, RawWorkflowRun & { readonly id: number }>()
  for (const run of runs) {
    if (run.head_sha !== tip || run.id === undefined) continue
    const key = `${run.workflow_id ?? run.name}:${run.event}`
    const existing = newest.get(key)
    if (existing === undefined || run.id > existing.id) {
      newest.set(key, { ...run, id: run.id })
    }
  }

  const candidates: StalledRun[] = []
  for (const run of newest.values()) {
    if (run.status !== 'queued') continue
    const created = Date.parse(run.created_at ?? '')
    if (Number.isNaN(created)) continue
    const queuedSeconds = Math.floor((now - created) / 1000)
    if (queuedSeconds < boundSeconds) continue
    candidates.push({
      id: run.id,
      workflow: run.name ?? String(run.workflow_id ?? run.id),
      queuedSeconds,
    })
  }
  return candidates
}

/**
 * The candidates whose jobs read answered zero. A run missing from
 * `jobCounts`, whose read failed, is not stalled, so a failed read leaves the
 * reading pending rather than inventing a stall.
 */
export function stalledRuns(
  tip: string,
  runs: readonly RawWorkflowRun[],
  jobCounts: ReadonlyMap<number, number>,
  now: number,
  boundSeconds: number,
): readonly StalledRun[] {
  return stallCandidates(tip, runs, now, boundSeconds).filter(
    (run) => jobCounts.get(run.id) === 0,
  )
}
