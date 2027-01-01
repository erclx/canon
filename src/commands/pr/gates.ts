import { join } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import {
  type CheckRunListing,
  collapseChecks,
  type FailedCheck,
  isNeverStarted,
  missesGatingCheck,
  type RawJob,
  type RawStatus,
  type RawWorkflowRun,
  requiredChecks,
  STALL_SECONDS,
  type StalledRun,
  stallCandidates,
  stalledRuns,
  unprovenFailures,
  unstartedCandidates,
  withMergeState,
} from '@/pr/checks'
import {
  classesFor,
  DEVICE_CLASSES,
  type DeviceClass,
  deviceConfigOf,
} from '@/design/device-classes'
import {
  APP_CONFIG_REL,
  type AppTableRead,
  readAppTable,
  readAppTableFrom,
} from '@/config/app'
import {
  DEFAULT_REEL_WIDTH,
  defaultReelWidth,
  owedReelWidths,
  readChecklistBoxes,
} from '@/pr/evidence'
import {
  fullRunOf,
  fullRunSettingOf,
  owesFullRun,
  type FullRunReading,
  type FullRunSetting,
  type RawFullRun,
} from '@/pr/full-run'
import {
  type ChecksGate,
  type EvidenceGate,
  type EvidenceGateReel,
  type GitRunner,
  type LiftRefusal,
  readsDrivableBox,
  UNWAIVABLE_REEL_SKIPS,
} from '@/pr/lift'
import { mergeStateOf, type RestPull } from '@/pr/rest'
import { PROJECT_ROOT } from '@/roots/project'
import { logWarn } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  PULL_REFUSALS,
  gh,
  ghRead,
  gitRunner,
  isNotFound,
} from '@/commands/pr/pull'

export const LIFT_REFUSALS: Record<
  LiftRefusal | 'bad-wait' | 'gh-missing',
  string
> = {
  'bad-wait': '--wait takes a whole number of seconds, zero or more.',
  'gh-missing': PULL_REFUSALS['gh-missing'],
  'pull-closed': 'The pull request is closed, so there is no mark to lift.',
  'review-missing': 'The thread carries no code review, so none has closed.',
  'review-open':
    'The newest code review is open, so a finding still owes a fix.',
  'review-unmarked':
    'The newest code review carries no read-time marker, so the commit it covers is a GitHub stamp this gate does not trust.',
  'review-behind':
    'The newest code review closed on an earlier commit than the head.',
  'ui-missing':
    'The evidence comment carries a checklist holding a box a driver can run, and no UI review has been posted.',
  'ui-open': 'The newest UI review is open, so a box still owes a fix.',
  'ui-unmarked':
    'The newest UI review carries no head marker, so the commit it covers is a GitHub stamp this gate does not trust.',
  'ui-behind':
    'The newest UI review closed on an earlier commit than the head.',
  'ui-undriven':
    'The newest UI review closed with boxes not driven, and it drove none at all or carries no `Waived undriven:` line whose count matches. Re-drive the checklist on an address that answers, waiving only a box skipped for a cause off the page.',
  'evidence-owed':
    'The evidence check reads owed, so the ship chain left a step undone.',
  'painted-uncaptured':
    'A painted path changed with no capture, no reel at the head, and no waiver in a review. Capture it, or have a review waive it.',
  'reel-unsettled': `The checklist holds a box a driver can run, and a width it owes has no reel filmed at the head, which the gate entry names as \`reelWidths\`. The skip posted for that width, if any, is one a builder can fix. Film the reel, or have a review waive it. A waiver over a ${UNWAIVABLE_REEL_SKIPS.join(' or ')} skip settles nothing, and the gate entry names one it ignored as \`reelWaiverRefused\`.`,
  'measurement-pending':
    'A results row in the Outcome table still reads pending, so a measurement is running and its numbers are not in the body yet. Fill the row once the run ends, or write not measured with the reason.',
  'standing-stale':
    'The base moved under a path this branch writes, or a standard its examples stamp, since it branched, so CI measured a tree that is gone.',
  'standing-conflict': 'The head does not merge cleanly into the base.',
  'standing-unknown':
    'The head or the base did not resolve, which a fork or a deleted head leaves, so its standing is unread and waits on a person.',
  'ci-pending': 'A check run on the tip has yet to conclude.',
  'ci-failing': 'A check run on the tip failed.',
  'ci-not-started':
    'GitHub never started the failing checks on the tip, so CI says nothing about the change. Clear the cause it names and rerun them. The operator alone may go past it, with `--allow-ci-not-started`.',
  'ci-conflicted':
    'The branch conflicts with its base, so no run will start for the tip.',
  'ci-stalled':
    'A workflow run on the tip has sat queued with no job past 10 minutes, and a cancel or rerun does not restart it. Close and reopen the pull request to start a fresh run.',
  'ci-timeout': 'A check run was still pending when --wait ran out.',
  'full-run-missing':
    'The base branch names a workflow under `[full-run]` whose whole run a merge needs, and none was started by hand at the last commit. Start one with the command the record carries as `next`.',
  'full-run-pending':
    'The full run at the last commit has yet to finish. Wait on it rather than starting another.',
  'full-run-failing':
    'The full run at the last commit did not pass. Fix what failed and push, which owes a new run.',
  'full-run-misconfigured':
    'The base branch carries a `[full-run]` table the gate cannot follow, so no run can clear it. Fix the table, and merge that fix on GitHub, since this gate holds it too.',
  'head-moved':
    'A push landed during the wait, so the gates cleared a commit that is no longer the head.',
  'ready-withdrawn':
    'The pull request went back to draft during the wait, so its mark is left as someone set it.',
  'gh-failed':
    'A read or the mutation was refused, so nothing is reported as lifted.',
}

/**
 * Reads the evidence check through this checkout's own CLI rather than a
 * second copy of its logic, so the lift and a caller running
 * `canon pr evidence --check` read one answer.
 */
export async function readEvidenceGate(
  root: string,
  number: string,
): Promise<EvidenceGate | undefined> {
  const result = await execa(
    process.execPath,
    [
      join(PROJECT_ROOT, 'src', 'cli.ts'),
      'pr',
      'evidence',
      number,
      '--check',
      '--json',
      '--root',
      root,
    ],
    {
      cwd: root,
      reject: false,
      timeout: GH_TIMEOUT_MS * 2,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  const last = String(result.stdout)
    .split('\n')
    .filter((line) => line.trim() !== '')
    .at(-1)
  if (last === undefined) return undefined

  let record: EvidenceCheckRecord
  try {
    record = JSON.parse(last)
  } catch {
    return undefined
  }
  return toEvidenceGate(
    record,
    readClassList(record.deviceClasses) === undefined
      ? readSupportedClasses(root)
      : undefined,
  )
}

/**
 * The classes `[device-classes]` in `canon/config/app.toml` gives the painted paths a change touched, the default for none, read by
 * the lift and the evidence comment alike. A config the reader refuses warns and reads as all three, so a reel is
 * owed at every width rather than fewer.
 */
export function readSupportedClasses(
  root: string,
  paintedPaths: readonly string[] = [],
): readonly DeviceClass[] {
  return supportedClassesOf(readAppTable(root, 'device-classes'), paintedPaths)
}

/** `readSupportedClasses` over a `[device-classes]` table already read, such as one from a pull request head. */
export function supportedClassesOf(
  table: AppTableRead,
  paintedPaths: readonly string[] = [],
): readonly DeviceClass[] {
  const read = deviceConfigOf(table)
  if (read.ok) return classesFor(read.config, { paths: paintedPaths }).classes
  logWarn(`${read.message} Every class's width is owed a reel.`)
  return DEVICE_CLASSES
}

function readClassList(value: unknown): DeviceClass[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const classes = DEVICE_CLASSES.filter((deviceClass) =>
    value.includes(deviceClass),
  )
  return classes.length === value.length ? classes : undefined
}

/** The `canon pr evidence --check --json` fields the lift reads, each unchecked until `toEvidenceGate` narrows it. */
export interface EvidenceCheckRecord {
  readonly reason?: unknown
  readonly owed?: unknown
  readonly checklist?: unknown
  readonly drivable?: unknown
  readonly undrivable?: unknown
  readonly uncaptured?: unknown
  readonly reels?: unknown
  readonly reelSkip?: unknown
  readonly reelSkips?: unknown
  readonly deviceClasses?: unknown
}

/**
 * The gate a check record reads as, undefined for one that is not a check. A box naming no width owes the
 * default, and a record's own `deviceClasses` governs over `fallback`, since the check read the changed set.
 */
export function toEvidenceGate(
  record: EvidenceCheckRecord,
  fallback: readonly DeviceClass[] = DEVICE_CLASSES,
): EvidenceGate | undefined {
  if (record.reason !== 'settled' && record.reason !== 'owed') return undefined

  const classes = readClassList(record.deviceClasses) ?? fallback
  const reels = readReels(record.reels)
  const reelSkips = readReelSkips(record.reelSkips)
  const defaultWidth = defaultReelWidth(classes)
  const undrivable =
    typeof record.undrivable === 'string' ? record.undrivable : undefined
  return {
    isSettled: record.reason === 'settled',
    owed: Array.isArray(record.owed) ? record.owed.map(String) : [],
    hasDrivableBox: readsDrivableBox(record),
    // Absent stays absent, since the base keeps no captures and the gate passes as before.
    ...(Array.isArray(record.uncaptured) && {
      uncaptured: record.uncaptured.map(String),
    }),
    ...(reels.length > 0 && { reels }),
    ...(typeof record.reelSkip === 'string' && { reelSkip: record.reelSkip }),
    ...(reelSkips.size > 0 && { reelSkips }),
    ...(typeof record.checklist === 'string' && {
      owedWidths: owedReelWidths(
        readChecklistBoxes(record.checklist),
        classes,
        undrivable,
      ),
    }),
    ...(defaultWidth !== DEFAULT_REEL_WIDTH && { defaultWidth }),
    ...(undrivable !== undefined && { undrivable }),
  }
}

/** Each well-formed reel on the record, dropping an entry with no width or head rather than guessing one. */
function readReels(reels: unknown): EvidenceGateReel[] {
  if (!Array.isArray(reels)) return []
  return reels.flatMap((reel: unknown) => {
    if (typeof reel !== 'object' || reel === null) return []
    const { width, head } = reel as { width?: unknown; head?: unknown }
    return typeof width === 'number' && typeof head === 'string' && head !== ''
      ? [{ width, head }]
      : []
  })
}

/** The per-width skips on the record, keyed by width. */
function readReelSkips(skips: unknown): Map<number, string> {
  if (!Array.isArray(skips)) return new Map()
  return new Map(
    skips.flatMap((entry: unknown) => {
      if (typeof entry !== 'object' || entry === null) return []
      const { width, skip } = entry as { width?: unknown; skip?: unknown }
      return typeof width === 'number' && typeof skip === 'string'
        ? [[width, skip] as const]
        : []
    }),
  )
}

/** What the status endpoint gave back for a tip. */
export type StatusRead =
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'unparsable' }
  | {
      readonly kind: 'read'
      readonly rows: readonly RawStatus[]
      /** The endpoint reported more statuses than it returned rows. */
      readonly partial: boolean
    }

/**
 * Reads the commit statuses on a tip from `commits/<sha>/status`, newest per
 * context, and says what it could not trust rather than deciding, since a
 * required set and an empty one read a partial list differently.
 */
export async function readStatusRows(
  root: string,
  tip: string,
): Promise<StatusRead> {
  const text = await gh(root, [
    'api',
    `repos/{owner}/{repo}/commits/${tip}/status?per_page=100`,
  ])
  if (text === null) return { kind: 'unreachable' }
  try {
    const body = JSON.parse(text) as {
      statuses?: unknown
      total_count?: number
    }
    if (!Array.isArray(body.statuses)) return { kind: 'unparsable' }
    return {
      kind: 'read',
      rows: body.statuses as readonly RawStatus[],
      partial: (body.total_count ?? 0) > body.statuses.length,
    }
  } catch {
    return { kind: 'unparsable' }
  }
}

/** The rows a verb can trust, undefined on a failed, unparsable, or partial read. */
export async function readStatuses(
  root: string,
  tip: string,
): Promise<readonly RawStatus[] | undefined> {
  const read = await readStatusRows(root, tip)
  return read.kind === 'read' && !read.partial ? read.rows : undefined
}

const UNREAD_STATUSES = 'commit statuses (unread)'

export async function readChecksGate(
  root: string,
  number: string,
  tip: string,
): Promise<ChecksGate | undefined> {
  // A failed status read leaves a required context unseen, which reads pending.
  const [listed, pulled, read] = await Promise.all([
    gh(root, [
      'api',
      `repos/{owner}/{repo}/commits/${tip}/check-runs?per_page=100`,
    ]),
    gh(root, ['api', `repos/{owner}/{repo}/pulls/${number}`]),
    readStatusRows(root, tip),
  ])
  if (listed === null) return undefined
  try {
    const row = pulled === null ? undefined : (JSON.parse(pulled) as RestPull)
    const required = await readRequiredChecks(root, row?.base?.ref)
    // Under a required set a partial list passes its rows and an unparsable one fails the gate, as before.
    const gatesByName = required !== undefined && required.size > 0
    if (read.kind === 'unparsable' && gatesByName) return undefined
    const statuses =
      read.kind === 'read' && (!read.partial || gatesByName) ? read.rows : null
    const listing = JSON.parse(listed) as CheckRunListing
    const reading = withMergeState(
      mergeStateOf(row?.mergeable_state),
      collapseChecks(tip, listing, required, statuses),
    )
    // Only a reading that would refuse `ci-pending` pays for the runs read.
    const stalled =
      reading.state === 'pending' &&
      !reading.conflicted &&
      missesGatingCheck(tip, listing, required, statuses ?? [])
        ? await readStalledRuns(root, tip)
        : []
    // An unread status list may hide a pending context, so it holds whoever waits on `running`.
    const running =
      reading.running === undefined || read.kind !== 'unreachable'
        ? reading.running
        : [...reading.running, UNREAD_STATUSES]
    // Only a failing reading pays for the job reads.
    const messages =
      reading.state === 'failing'
        ? await readNotStarted(
            root,
            tip,
            unstartedCandidates(tip, listing, required, statuses),
            required,
          )
        : undefined
    const failed = reading.failed?.map((check) => {
      const message = messages?.get(check.name)
      return message === undefined ? check : { ...check, message }
    })
    return {
      state: reading.state,
      isConflicted: reading.conflicted,
      ...(reading.advisory !== undefined && { advisory: reading.advisory }),
      ...(running !== undefined && { running }),
      ...(stalled.length > 0 && { stalled }),
      ...(failed !== undefined && { failed }),
      ...(messages !== undefined && { isNotStarted: true }),
    }
  } catch {
    return undefined
  }
}

/**
 * GitHub's message for each candidate by check name, once every one is proven
 * never started. Undefined when a job ran, an earlier attempt really failed, or
 * any read came back without its answer, so doubt always reads as a failure.
 */
async function readNotStarted(
  root: string,
  tip: string,
  candidates: ReturnType<typeof unstartedCandidates>,
  required: ReadonlySet<string> | undefined,
): Promise<ReadonlyMap<string, string> | undefined> {
  if (candidates.length === 0) return undefined
  if (!(await areNeverStarted(root, candidates))) return undefined

  const everyAttempt = await readJson<CheckRunListing>(
    root,
    `commits/${tip}/check-runs?per_page=100&filter=all`,
  )
  const earlier =
    everyAttempt && unprovenFailures(tip, candidates, everyAttempt, required)
  if (!earlier || !(await areNeverStarted(root, earlier))) return undefined

  const messages = await Promise.all(
    candidates.map(async ({ id, name }) => {
      const notes = await readJson<readonly { message?: unknown }[]>(
        root,
        `check-runs/${id}/annotations`,
      )
      const message = Array.isArray(notes) ? notes[0]?.message : undefined
      return [name ?? '', message] as const
    }),
  )
  const named = messages.flatMap(([name, message]) =>
    typeof message === 'string' && message !== ''
      ? [[name, message] as const]
      : [],
  )
  return named.length === candidates.length ? new Map(named) : undefined
}

/** Whether the job behind every run was never started, false for one that cannot be read. */
async function areNeverStarted(
  root: string,
  runs: readonly { readonly id?: number }[],
): Promise<boolean> {
  const jobs = await Promise.all(
    // An Actions check run and its job share one id.
    runs.map(({ id }) => readJson<RawJob>(root, `actions/jobs/${id}`)),
  )
  return jobs.every((job) => job !== undefined && isNeverStarted(job))
}

/** One repository read, undefined when it failed or did not parse. */
export async function readJson<T>(
  root: string,
  path: string,
): Promise<T | undefined> {
  const text = await gh(root, ['api', `repos/{owner}/{repo}/${path}`])
  if (text === null) return undefined
  try {
    return JSON.parse(text) as T
  } catch {
    return undefined
  }
}

/**
 * The tip's workflow runs GitHub queued past the bound and never gave a job.
 * A read that fails or does not parse finds no stall, so the reading stays
 * `ci-pending`, which still refuses the merge, rather than a pass or refusal.
 */
async function readStalledRuns(
  root: string,
  tip: string,
): Promise<readonly StalledRun[]> {
  const listed = await gh(root, [
    'api',
    `repos/{owner}/{repo}/actions/runs?head_sha=${tip}&per_page=100`,
  ])
  if (listed === null) return []
  let runs: readonly RawWorkflowRun[]
  try {
    const parsed = JSON.parse(listed) as { workflow_runs?: unknown }
    if (!Array.isArray(parsed.workflow_runs)) return []
    runs = parsed.workflow_runs as readonly RawWorkflowRun[]
  } catch {
    return []
  }

  const now = Date.now()
  const candidates = stallCandidates(tip, runs, now, STALL_SECONDS)
  const counts = await Promise.all(
    candidates.map(
      async (run) => [run.id, await readJobCount(root, run.id)] as const,
    ),
  )
  const jobCounts = new Map<number, number>()
  for (const [id, count] of counts) {
    if (count !== undefined) jobCounts.set(id, count)
  }
  return stalledRuns(tip, runs, jobCounts, now, STALL_SECONDS)
}

/** A run's job count, undefined when the read failed or carried none. */
async function readJobCount(
  root: string,
  id: number,
): Promise<number | undefined> {
  const listed = await gh(root, [
    'api',
    `repos/{owner}/{repo}/actions/runs/${id}/jobs?per_page=1`,
  ])
  if (listed === null) return undefined
  try {
    const count = (JSON.parse(listed) as { total_count?: unknown }).total_count
    return typeof count === 'number' ? count : undefined
  } catch {
    return undefined
  }
}

/**
 * The checks the base branch's rules require, so a check they leave out runs
 * without holding the gate. Undefined on any read that fails, which gates by
 * every check as the verbs did before the rules were read.
 */
export async function readRequiredChecks(
  root: string,
  base: string | undefined,
): Promise<ReadonlySet<string> | undefined> {
  if (base === undefined || base === '') return undefined
  const rules = await gh(root, [
    'api',
    `repos/{owner}/{repo}/rules/branches/${base}`,
  ])
  if (rules === null) return undefined
  try {
    return requiredChecks(JSON.parse(rules))
  } catch {
    return undefined
  }
}

/** The base branch's config as text, undefined when git could not say whether it holds one. */
async function readBaseConfig(
  git: GitRunner,
  ref: string,
): Promise<{ readonly text?: string } | undefined> {
  // Listed first, since `git show` fails alike on an absent file and a failed read.
  const listed = await git([
    'ls-tree',
    '--full-tree',
    '--name-only',
    ref,
    '--',
    APP_CONFIG_REL,
  ])
  if (listed === undefined) return undefined
  if (listed.trim() === '') return {}
  const text = await git(['show', `${ref}:${APP_CONFIG_REL}`])
  return text === undefined ? undefined : { text }
}

/** The paths the branch changed since it left the base, empty where no glob asks for them. */
async function readOwingPaths(
  git: GitRunner,
  setting: FullRunSetting,
  ref: string,
  head: string,
): Promise<readonly string[] | undefined> {
  if (setting.paths.length === 0) return []
  const changed = await git([
    '-c',
    'core.quotePath=false',
    'diff',
    '--name-only',
    '--no-renames',
    `${ref}...${head}`,
  ])
  return changed?.split('\n').filter((line) => line !== '')
}

/**
 * Where the full run stands at `head`, off the table the base branch carries, so
 * a pull request cannot drop its own gate. A base with no table asks GitHub
 * nothing. A table no retry can fix is told apart from a read that failed.
 */
export async function readFullRun(
  root: string,
  pull: {
    readonly base: string
    readonly branch: string
    readonly head: string
  },
): Promise<FullRunReading | undefined> {
  const git = gitRunner(root)
  const ref = `origin/${pull.base}`
  const config = await readBaseConfig(git, ref)
  if (config === undefined) {
    logWarn(`full-run: ${APP_CONFIG_REL} could not be read at ${ref}`)
    return undefined
  }
  const read = fullRunSettingOf(
    readAppTableFrom(
      {
        read: (rel) => (rel === APP_CONFIG_REL ? config.text : undefined),
        where: ref,
      },
      'full-run',
    ),
  )
  if (read.kind === 'absent') return { state: 'not-owed' }
  if (read.kind === 'broken') {
    return { state: 'misconfigured', message: read.message }
  }

  const { setting } = read
  const changed = await readOwingPaths(git, setting, ref, pull.head)
  if (changed === undefined) return undefined
  if (!owesFullRun(setting, changed)) return { state: 'not-owed' }

  const listed = await ghRead(root, [
    'api',
    `repos/{owner}/{repo}/actions/workflows/${setting.workflow}/runs?event=workflow_dispatch&head_sha=${pull.head}&per_page=100`,
  ])
  if (listed.kind === 'failed') {
    return isNotFound(listed.stderr)
      ? {
          state: 'misconfigured',
          message: `${APP_CONFIG_REL} at ${ref}: full-run.workflow names ${setting.workflow}, and GitHub finds no workflow by that name.`,
        }
      : undefined
  }
  const runs = parseRuns(listed.stdout)
  return runs === undefined
    ? undefined
    : fullRunOf({ setting, branch: pull.branch, head: pull.head, runs })
}

function parseRuns(text: string): readonly RawFullRun[] | undefined {
  try {
    const { workflow_runs: runs } = JSON.parse(text) as {
      workflow_runs?: unknown
    }
    return Array.isArray(runs) ? runs : undefined
  } catch {
    return undefined
  }
}

/** Names a full run that passed only after a rerun, since what failed first may fail again on the base. */
export function warnRerun(rerun: string | undefined): void {
  if (rerun !== undefined) {
    logWarn(`rerun: the full run passed only after a rerun, ${rerun}`)
  }
}

export function warnRunning(running: readonly string[] | undefined): void {
  for (const name of running ?? []) {
    logWarn(
      `running: ${name} has not finished, which the base's rules do not require, so it did not block`,
    )
  }
}

export function warnAdvisory(advisory: readonly string[] | undefined): void {
  for (const name of advisory ?? []) {
    logWarn(
      `advisory: ${name} failed, which the base's rules do not require, so it did not block`,
    )
  }
}

/** Names each check GitHub never started that the flag went past, with GitHub's reason. */
export function warnNotStarted(
  checks: readonly FailedCheck[] | undefined,
): void {
  for (const check of checks ?? []) {
    logWarn(
      `not started: ${check.name || 'an unnamed check'} never ran, and --allow-ci-not-started went past it. GitHub said: ${check.message}`,
    )
  }
}

/** Names each gating check a CI refusal carries, with its conclusion, link, and GitHub's reason. */
export function warnFailed(failed: readonly FailedCheck[] | undefined): void {
  for (const check of failed ?? []) {
    logWarn(
      `failed: ${check.name || 'an unnamed check'} concluded ${check.conclusion}${check.url === undefined ? '' : `, ${check.url}`}${check.message === undefined ? '' : `. GitHub said: ${check.message}`}`,
    )
  }
}
