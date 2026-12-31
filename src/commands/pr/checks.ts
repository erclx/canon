import { resolve } from 'node:path'
import type { Command } from 'commander'
import {
  type CheckRunListing,
  collapseChecks,
  type ConflictedReading,
  type RawCheckRun,
  type RawStatus,
  withMergeState,
} from '@/pr/checks'
import {
  type CheckJob,
  isSkipped,
  isWithoutPlaywright,
  type JobsReading,
  type PriorRuns,
  type SortedJobs,
  sortJobs,
  waitForJobs,
} from '@/pr/checks-wait'
import { resolveTip } from '@/pr/head'
import { parseRetried, type RetriedTest } from '@/pr/retried'
import { mapPool } from '@/commands/pr/evidence'
import {
  LIFT_REFUSALS,
  readRequiredChecks,
  readStatuses,
  warnAdvisory,
  warnRunning,
} from '@/commands/pr/gates'
import {
  LOG_READS,
  priorLogsApi,
  readPriorRuns,
} from '@/commands/pr/prior-logs'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  type NumberedRefusal,
  ReadOptions,
  gh,
  readIdentity,
  readJobLog,
  readQuotaShare,
  refReader,
  refusePull,
  refuseWith,
  waitSleep,
} from '@/commands/pr/pull'

const BAD_SKIP = '--skip takes part of a job name, not an empty one.'

export function registerChecks(pr: Command): void {
  pr.command('checks')
    .description(
      'Report the check runs and commit statuses belonging to the branch tip',
    )
    .argument('[number]', 'Pull request to read, defaulting to this branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option(
      '--required',
      "Gate the state on the base branch's required checks, naming the rest apart",
    )
    .option(
      '--wait <seconds>',
      'Hold until every job but the skipped ones is done',
    )
    .option(
      '--skip <name>',
      'Leave out each job whose name holds this, in either case, repeatable',
      (name: string, names: readonly string[] = []) => [...names, name],
    )
    .option(
      '--retried',
      'List each test that passed only on a retry, read off the job logs',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        '`gh pr checks` cannot be made sha-aware at all: its field set carries no',
        'sha, so a caller cannot learn which commit its answer describes. This',
        'resolves the tip from the remote and reads the check runs keyed on it,',
        'with the commit statuses beside them, since a deploy reports through one.',
        '',
        'Pending is reported for a tip carrying no run yet as well as for one',
        'still going, since the endpoint has answered with a non-zero count and',
        'an empty row list, and reading that as passing is the false green the',
        'sha key alone does not close.',
        '',
        'Refusals, read off `reason`:',
        '  ambiguous-pull    two open pull requests share the branch against',
        '                    different bases, so name a number',
        '  no-branch         the pull request carries no head branch name',
        '  unresolvable-ref  the remote read failed, which is not an absent branch',
        '  no-remote-branch  the remote carries no branch by that name, so there',
        '                    is no tip to compare against',
        '  runs-unreadable   the check runs or statuses for the tip could not be read,',
        '                    which is unread rather than none',
        '  gh-missing        `gh` is not on the path, so no pull request resolved',
        '  gh-failed         `gh` could not answer for this branch, so name a number',
        '  rate-limited      GitHub refused a read for a spent quota, named with',
        '                    `bucket` and `resetAt`, so wait for the reset',
        '  no-object-head    the pull request object reported no head commit',
        '  bad-input         the number named is not a positive whole number,',
        '                    refused before any call to GitHub',
        '  no-pull           no pull request carries the number named',
        '',
        "`--required` reads the base branch's rule set the way `canon pr lift`",
        'does, so `state` covers the required checks alone. The record adds',
        '`gating` as `required`, or `every` when no rule set could be read or it',
        'requires nothing, and `advisory` and `running` naming the checks outside',
        'the set that failed or are still going. A required check with no run',
        'yet reads pending, never passing.',
        '',
        'A branch conflicting with its base gets no merge ref, so no run ever',
        'starts for it and the state stays pending. The record carries',
        '`conflicted: true` beside it when `mergeStateStatus` reads DIRTY and no',
        'run belongs to the tip, and a caller stops waiting and rebases.',
        '',
        '`--skip <name>` leaves a job out of `state`, the wait, and the log',
        'read. The record adds `skipped` naming each job left out, `unfinished`',
        'naming each other job still going, and `unmatchedSkips` naming each',
        'skip that matched no job. A required check left out reads pending.',
        '`--wait` and `--retried` add the same three.',
        '',
        '`--wait <seconds>` reads the tip again until every job left in is done',
        'on two reads in a row, ten seconds apart, since a job is listed only',
        'once the jobs it needs are done. A failed job does not end it. The gap',
        'starts at 30 seconds and grows by half each read up to 120. A push',
        'moves what it reads, so compare `tip` with the commit you started on.',
        'The record adds `waitedSeconds` and `reason`:',
        '  finished    every job left in is done, whatever it says, bar those in',
        '              `withoutPlaywright`',
        '  timeout     the time ran out, with `unfinished` naming what still ran,',
        '              or no job had started',
        '  conflicted  the branch conflicts with its base, so no job will start',
        'A wait past 600 seconds outlasts a foreground shell call, so run it in',
        'the background.',
        '',
        '`--wait` with `--retried` also ends past a job still going when no log',
        "of it in its workflow's last 5 successful runs shows Playwright, since",
        'only Playwright records a retry. One of those runs must have run every',
        'step of the job, since a skipped step could be the Playwright one. The',
        'record adds `withoutPlaywright` naming each such job, which `unfinished`',
        'names too and `state` still counts. Every job is waited for when an',
        'earlier run could not be read, or when the pull request changes a',
        'workflow, a local action, a `package.json`, or a Playwright config.',
        '',
        '`--retried` reads the log of each finished GitHub Actions job for the',
        'summary Playwright writes. The record adds `retried`, each with `file`,',
        '`line`, `title`, `job`, and `project` where the log names one,',
        '`logsRead`, and `unreadLogs` naming each job still going or whose log',
        'could not be read in full, bar those in `withoutPlaywright`. An unread log is not a clean one, and Vitest',
        'prints nothing for a retried pass.',
        '',
        'Two flag refusals join the list above:',
        '  bad-wait  --wait takes a whole number of seconds',
        '  bad-skip  --skip was given an empty name',
        '',
        'Exit codes:',
        '  0  the runs for the tip were read, whatever they say',
        '  1  refused, with the reason on stderr or in the JSON record, or a',
        '     wait ended on `timeout` or `conflicted`',
        '',
        'Examples:',
        '  canon pr checks',
        '  canon pr checks 1341 --json',
        '  canon pr checks 1341 --required --json',
        '  canon pr checks 1341 --wait 1200 --skip macos --retried --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: ChecksFlags) => {
      const { skip = [] } = opts
      process.exitCode = await runChecks(number, { ...opts, skip })
    })
}

interface ChecksFlags extends ReadOptions {
  readonly required?: boolean
  readonly wait?: string
  readonly skip?: readonly string[]
  readonly retried?: boolean
}

type ChecksOptions = ChecksFlags & { readonly skip: readonly string[] }

/** Everything one read of the tip found, with what the wait decides on. */
interface TipReading extends JobsReading {
  readonly tip: string
  readonly number?: number
  readonly branch: string
  readonly runs: readonly RawCheckRun[]
  readonly statuses: readonly RawStatus[]
  readonly required?: ReadonlySet<string>
  readonly reading: ConflictedReading
}

type TipRead =
  | { readonly kind: 'read'; readonly value: TipReading }
  | { readonly kind: 'refused'; readonly refusal: NumberedRefusal }

const RUNS_UNREADABLE: TipRead = {
  kind: 'refused',
  refusal: { reason: 'runs-unreadable' },
}

/** The workflow run an Actions check run belongs to, which only its page names. */
function workflowRunOf({ details_url }: RawCheckRun): string | undefined {
  return /\/actions\/runs\/(\d+)\//.exec(details_url ?? '')?.[1]
}

function jobOf(run: RawCheckRun): CheckJob {
  const workflowRun = workflowRunOf(run)
  return {
    name: run.name ?? '',
    isDone: run.status === 'completed',
    ...(workflowRun !== undefined && { run: workflowRun }),
  }
}

/** Whether a commit status has settled, which only `pending` has not. */
function isSettled({ state }: RawStatus): boolean {
  return state !== undefined && state !== 'pending'
}

async function readTipChecks(
  root: string,
  number: string | undefined,
  opts: ChecksOptions,
): Promise<TipRead> {
  const read = await readIdentity(root, number)
  if (read.kind === 'refused') return { kind: 'refused', refusal: read }

  const { identity } = read
  const resolved = await resolveTip(identity.branch, refReader(root))
  if (resolved.kind === 'refused') return { kind: 'refused', refusal: resolved }
  const { tip } = resolved

  // Raised to the endpoint's maximum rather than paged, since a count above the rows reads pending.
  const listed = await gh(root, [
    'api',
    `repos/{owner}/{repo}/commits/${tip}/check-runs?per_page=100`,
  ])
  if (listed === null) return RUNS_UNREADABLE

  let listing: CheckRunListing
  try {
    listing = JSON.parse(listed)
  } catch {
    return RUNS_UNREADABLE
  }

  const [statuses, ruled] = await Promise.all([
    readStatuses(root, tip),
    opts.required === true
      ? readRequiredChecks(root, identity.base)
      : Promise.resolve(undefined),
  ])
  if (statuses === undefined) return RUNS_UNREADABLE

  // An empty set gates on every check, so an unread rule set never reads as nothing required.
  const required =
    opts.required === true ? (ruled ?? new Set<string>()) : undefined

  const all = listing.check_runs ?? []
  const isKept = (name: string | undefined): boolean =>
    !isSkipped(name ?? '', opts.skip)
  const kept = all.filter(({ name }) => isKept(name))
  const reported = listing.total_count ?? all.length
  // The conflict is read off every run, since a skipped one also shows the merge ref exists.
  const whole = withMergeState(
    identity.mergeState,
    collapseChecks(tip, listing, required, statuses),
  )
  const reading: ConflictedReading = {
    ...collapseChecks(
      tip,
      { check_runs: kept, total_count: reported - (all.length - kept.length) },
      required,
      statuses.filter(({ context }) => isKept(context)),
    ),
    conflicted: whole.conflicted,
    ...(whole.mergeState !== undefined && { mergeState: whole.mergeState }),
  }
  const runs = all.filter(({ head_sha }) => head_sha === tip)

  return {
    kind: 'read',
    value: {
      ...(identity.number !== undefined && { number: identity.number }),
      branch: identity.branch,
      tip,
      runs,
      statuses,
      ...(required !== undefined && { required }),
      reading,
      jobs: [
        ...runs.map(jobOf),
        ...statuses.map((status) => ({
          name: status.context ?? '',
          isDone: isSettled(status),
        })),
      ],
      isPartial: reported > all.length || runs.length < all.length,
      isConflicted: whole.conflicted,
    },
  }
}

/** How a wait ended, absent when the caller asked for one plain read. */
interface WaitEnding {
  readonly reason: 'finished' | 'timeout' | 'conflicted'
  readonly waitedSeconds: number
}

type ChecksOutcome =
  | {
      readonly kind: 'read'
      readonly value: TipReading
      readonly jobs: SortedJobs
      readonly waited?: WaitEnding
      /** Present when the wait could end past a job, being one that lists retried tests. */
      readonly prior?: PriorRuns
    }
  | { readonly kind: 'refused'; readonly refusal: NumberedRefusal }

/** One read of the tip, or the read a wait ended on. */
async function readOutcome(
  root: string,
  number: string | undefined,
  opts: ChecksOptions,
): Promise<ChecksOutcome> {
  if (opts.wait === undefined) {
    const read = await readTipChecks(root, number, opts)
    if (read.kind === 'refused') return read
    return { ...read, jobs: sortJobs(read.value.jobs, opts.skip) }
  }

  let refusal: NumberedRefusal = { reason: 'gh-failed' }
  const ending = await waitForJobs<TipReading>(
    {
      read: async () => {
        const read = await readTipChecks(root, number, opts)
        if (read.kind === 'read') return read.value
        refusal = read.refusal
        return undefined
      },
      sleep: waitSleep,
      now: () => Date.now(),
      readQuotaShare: () => readQuotaShare(root),
      ...(opts.retried === true && {
        readPrior: ({ number: pull, tip, jobs }: TipReading) =>
          readPriorRuns(priorLogsApi(root, pull), {
            tip,
            jobs,
            skip: opts.skip,
          }),
      }),
    },
    { waitSeconds: Number(opts.wait), skip: opts.skip },
  )
  if (ending.kind === 'refused') return { kind: 'refused', refusal }
  const { reason, reading, jobs, prior, waitedSeconds } = ending
  return {
    kind: 'read',
    value: reading,
    jobs,
    waited: { reason, waitedSeconds },
    ...(opts.retried === true && { prior }),
  }
}

interface RetriedReport {
  readonly retried: readonly (RetriedTest & { readonly job: string })[]
  readonly logsRead: number
  /** Each job whose log is not wholly read, so its answer is unknown rather than clean. */
  readonly unreadLogs: readonly string[]
}

/** Whether a job is still going and earlier runs show its log can list no retried test. */
function isEndedPast(job: CheckJob, prior: PriorRuns): boolean {
  return !job.isDone && isWithoutPlaywright(job, prior)
}

/** The running jobs a wait ended past, each name once. */
function namesWithoutPlaywright(
  jobs: readonly CheckJob[],
  prior: PriorRuns,
): string[] {
  const passed = jobs.filter((job) => isEndedPast(job, prior))
  return [...new Set(passed.map(({ name }) => name))]
}

/**
 * Reads the log of every Actions job left in. A job that never ran keeps no log
 * to read, and one still going without Playwright would list nothing.
 */
async function readRetried(
  root: string,
  runs: readonly RawCheckRun[],
  skip: readonly string[],
  prior: PriorRuns,
): Promise<RetriedReport> {
  const jobs = runs.filter(
    (run) =>
      run.app?.slug === 'github-actions' &&
      run.conclusion !== 'skipped' &&
      !isSkipped(run.name ?? '', skip) &&
      !isEndedPast(jobOf(run), prior),
  )
  const reads = await mapPool(jobs, LOG_READS, async (run) => {
    const { id, name = '', status } = run
    const log =
      status === 'completed' && id !== undefined
        ? await readJobLog(root, id)
        : null
    return { job: name, read: log === null ? undefined : parseRetried(log) }
  })
  return {
    retried: reads.flatMap(({ job, read }) =>
      (read?.tests ?? []).map((test) => ({ ...test, job })),
    ),
    logsRead: reads.filter(({ read }) => read !== undefined).length,
    unreadLogs: reads.flatMap(({ job, read }) =>
      read?.isWhole === true ? [] : [job],
    ),
  }
}

function logRetried({ retried, logsRead, unreadLogs }: RetriedReport): void {
  logStep('Retried tests')
  logInfo(`${plural(logsRead, 'job log')} read`)
  for (const { file, line, title, job } of retried) {
    logWarn(`${file}:${line} ${title}, in ${job}`)
  }
  for (const job of unreadLogs) logWarn(`unread: ${job}`)
}

function logJobs({ skipped, unfinished, unmatchedSkips }: SortedJobs): void {
  for (const name of skipped) logInfo(`skipped: ${name}`)
  for (const name of unfinished) logWarn(`still going: ${name}`)
  for (const part of unmatchedSkips) {
    logWarn(`--skip ${part} matched no job, so nothing was left out for it`)
  }
}

const WAIT_LINES: Record<WaitEnding['reason'], string> = {
  finished: 'every job waited for is done',
  timeout: 'the time ran out before every job left in was done',
  conflicted: 'the branch conflicts with its base, so no job will start',
}

async function runChecks(
  number: string | undefined,
  opts: ChecksOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr checks')

  if (opts.wait !== undefined && !/^\d+$/.test(opts.wait)) {
    return refuseWith('bad-wait', LIFT_REFUSALS['bad-wait'], emitJson, root)
  }
  if (opts.skip.some((part) => part.trim() === '')) {
    return refuseWith('bad-skip', BAD_SKIP, emitJson, root)
  }

  const outcome = await readOutcome(root, number, opts)
  if (outcome.kind === 'refused') {
    return refusePull(outcome.refusal, emitJson, root)
  }
  const { jobs, prior, waited, value } = outcome
  const { branch, reading, required, runs, statuses } = value
  const gating =
    required === undefined
      ? undefined
      : required.size > 0
        ? 'required'
        : 'every'

  logStep('Scope')
  logInfo(
    `${branch} at ${reading.tip.slice(0, 8)}, ${plural(reading.matched, 'run')} and ${statuses.length} ${statuses.length === 1 ? 'status' : 'statuses'} belonging to it`,
  )
  // Named apart from the count above, since a foreign-commit run alone makes the verdict pending.
  if (reading.foreign > 0) {
    logWarn(
      `${plural(reading.foreign, 'further run')} belonging to another commit, so this listing does not describe the tip alone.`,
    )
  }
  if (reading.collapsed > 0) {
    logInfo(
      `${plural(reading.collapsed, 'run')} folded into a newer run of the same check, so the count above includes a superseded run the state did not use.`,
    )
  }

  if (gating === 'required') {
    logInfo(
      `gating on ${plural(required?.size ?? 0, 'required check')} the base's rules name`,
    )
  } else if (gating === 'every') {
    logWarn(
      "the base's rules named no required check or could not be read, so every check gates",
    )
  }

  logStep(
    reading.state === 'passing'
      ? 'Passing'
      : reading.state === 'failing'
        ? 'Failing'
        : 'Pending',
  )
  if (reading.state === 'passing') {
    logInfo('every run or status on the tip completed and none failed')
  } else if (reading.state === 'failing') {
    logWarn(
      'a run or status on the tip failed, which none still going can clear',
    )
  } else if (reading.conflicted) {
    logWarn(
      'the branch conflicts with its base, so no run will start for the tip. Rebase onto the base rather than waiting.',
    )
  } else if (reading.matched === 0) {
    logInfo(
      `no run belongs to the tip yet${reading.reported > 0 ? `, against a reported count of ${reading.reported}` : ''}. That is unread rather than clean.`,
    )
  } else {
    logInfo('a run or status on the tip has yet to conclude')
  }

  warnAdvisory(reading.advisory)
  warnRunning(reading.running)

  const isSorted =
    waited !== undefined || opts.skip.length > 0 || opts.retried === true
  if (isSorted) logJobs(jobs)
  const withoutPlaywright =
    prior === undefined ? undefined : namesWithoutPlaywright(value.jobs, prior)
  if (waited !== undefined) {
    const say = waited.reason === 'finished' ? logInfo : logWarn
    for (const name of withoutPlaywright ?? []) {
      logInfo(`not waited for: ${name}, whose earlier log shows no Playwright`)
    }
    say(`${WAIT_LINES[waited.reason]}, after ${waited.waitedSeconds}s`)
  }
  const retried =
    opts.retried === true
      ? await readRetried(root, runs, opts.skip, prior ?? new Map())
      : undefined
  if (retried !== undefined) logRetried(retried)

  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        ...(value.number !== undefined && { number: value.number }),
        branch,
        statuses: statuses.length,
        ...(gating !== undefined && { gating }),
        ...reading,
        ...(isSorted && jobs),
        ...waited,
        ...(withoutPlaywright !== undefined && { withoutPlaywright }),
        ...retried,
      })}\n`,
    )
  }

  return waited === undefined || waited.reason === 'finished' ? 0 : 1
}
