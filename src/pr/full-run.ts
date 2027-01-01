import { shellQuote } from '@/cli/shell-quote'
import type { AppTableRead } from '@/config/app'

/** The `[full-run]` table, naming the one workflow whose whole run a merge needs. */
export interface FullRunSetting {
  /** The file name under `.github/workflows/`, which the API and `gh workflow run` both take. */
  readonly workflow: string
  /** Globs a change must match to owe the run. Empty owes it on every change. */
  readonly paths: readonly string[]
}

export type FullRunSettingRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'set'; readonly setting: FullRunSetting }
  | { readonly kind: 'broken'; readonly message: string }

/** The fields of a REST workflow run this reads. */
export interface RawFullRun {
  readonly id?: number
  readonly event?: string
  readonly head_sha?: string
  readonly status?: string | null
  readonly conclusion?: string | null
  readonly run_attempt?: number
  readonly html_url?: string
}

/** Where the full run stands at a head, `next` being the command that starts one. */
export type FullRunReading =
  /** The project names no workflow, or the change sits outside its paths. */
  | { readonly state: 'not-owed' }
  /** The base branch's table cannot be followed, which no retry clears. */
  | { readonly state: 'misconfigured'; readonly message: string }
  | { readonly state: 'missing'; readonly next: string }
  | { readonly state: 'running'; readonly run: string }
  | { readonly state: 'failed'; readonly run: string; readonly next: string }
  | {
      readonly state: 'passed'
      readonly run: string
      /** Whether it passed on a later attempt, or after another run failed at the same commit. */
      readonly isRerun: boolean
    }

/** Why a full run holds a pull request, which the lift and the merge share. */
export type FullRunRefusal =
  | 'full-run-missing'
  | 'full-run-pending'
  | 'full-run-failing'
  | 'full-run-misconfigured'

/** The refusal a reading gives, undefined when nothing holds. */
export function fullRunRefusal(
  reading: FullRunReading,
): FullRunRefusal | undefined {
  switch (reading.state) {
    case 'missing':
      return 'full-run-missing'
    case 'running':
      return 'full-run-pending'
    case 'failed':
      return 'full-run-failing'
    case 'misconfigured':
      return 'full-run-misconfigured'
    default:
      return undefined
  }
}

/** What a record carries beside a reading, each part absent where the reading has none. */
export function fullRunDetail(reading: FullRunReading): {
  run?: string
  next?: string
  message?: string
  isRerun?: true
} {
  return {
    ...('run' in reading && { run: reading.run }),
    ...('next' in reading && { next: reading.next }),
    ...('message' in reading && { message: reading.message }),
    ...(reading.state === 'passed' && reading.isRerun && { isRerun: true }),
  }
}

const WORKFLOW_FILE = /^\w[\w.-]*\.ya?ml$/

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** A malformed table reads as broken rather than absent, since absent would pass a pull request the project meant to hold. */
export function fullRunSettingOf(read: AppTableRead): FullRunSettingRead {
  if (read.kind === 'absent') return read
  if (read.kind === 'unparsable') {
    return { kind: 'broken', message: `${read.source} ${read.detail}.` }
  }
  const { value, source, spell } = read
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { kind: 'broken', message: `${source}: full-run is not a table.` }
  }
  const { workflow, paths = [] } = value as Record<string, unknown>
  if (typeof workflow !== 'string' || !WORKFLOW_FILE.test(workflow)) {
    return {
      kind: 'broken',
      message: `${source}: ${spell('workflow')} needs a file name under .github/workflows/, such as verify.yml.`,
    }
  }
  if (!isStringList(paths)) {
    return {
      kind: 'broken',
      message: `${source}: ${spell('paths')} needs a list of strings.`,
    }
  }
  return { kind: 'set', setting: { workflow, paths } }
}

/** Whether the changed paths owe the run. */
export function owesFullRun(
  setting: FullRunSetting,
  changed: readonly string[],
): boolean {
  if (setting.paths.length === 0) return true
  const globs = setting.paths.map((glob) => new Bun.Glob(glob))
  return changed.some((path) => globs.some((glob) => glob.match(path)))
}

const PLAIN_WORD = /^[\w./-]+$/

/**
 * Reads the newest hand-started run at `head`. A canceled run proves nothing
 * either way, so it is passed over, and only `success` passes, since a run
 * that skipped its tests concludes as something else.
 */
export function fullRunOf(read: {
  readonly setting: FullRunSetting
  readonly branch: string
  readonly head: string
  readonly runs: readonly RawFullRun[]
}): FullRunReading {
  const { setting, branch, head } = read
  const ref = PLAIN_WORD.test(branch) ? branch : shellQuote(branch)
  const next = `gh workflow run ${setting.workflow} --ref ${ref}`
  const [newest, ...older] = read.runs
    .filter(
      (run) =>
        run.event === 'workflow_dispatch' &&
        run.head_sha === head &&
        run.conclusion !== 'cancelled',
    )
    .toSorted((a, b) => (b.id ?? 0) - (a.id ?? 0))
  if (newest === undefined) return { state: 'missing', next }

  const run = newest.html_url ?? ''
  if (newest.status !== 'completed') return { state: 'running', run }
  if (newest.conclusion !== 'success') return { state: 'failed', run, next }
  return {
    state: 'passed',
    run,
    isRerun:
      (newest.run_attempt ?? 1) > 1 ||
      older.some(
        (each) => each.status === 'completed' && each.conclusion !== 'success',
      ),
  }
}
