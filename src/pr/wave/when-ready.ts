import type { FailedCheck } from '@/pr/checks'
import {
  CHECKS_POLL_MS,
  type GateResult,
  type LiftRefusal,
  nextPollMs,
  quotaSleepMs,
} from '@/pr/lift'
import {
  type BotKind,
  hasOutsideCommit,
  type MergeFailure,
  type MergeRefusal,
} from '@/pr/merge'
import type { RestCommit } from '@/pr/rest'

/** How long a wave waits for its rows when no limit is named, in seconds. */
export const DEFAULT_WAVE_WAIT_SECONDS = 4 * 60 * 60

/** How long a row that needs someone may sit unfixed before the run ends. */
export const FIX_WINDOW_MS = 10 * 60_000

/** Why a named row has not merged yet. */
export type RowReason =
  | LiftRefusal
  | MergeRefusal
  | 'checkout-behind'
  | 'rate-limited'
  /** A read this run made answered nothing, so the row's state is unknown. */
  | 'unread'
  /** No pull request is open on the named branch yet. */
  | 'no-pull'
  | 'ambiguous-pull'
  /** Every gate reads clear and the draft mark is still on. */
  | 'not-marked-ready'
  /** The merge gave no clear answer, and the pull request still reads open. */
  | 'merge-unclear'
  /** A release named beside other rows, which would merge before it holds them. */
  | 'release-named'

/**
 * Whether each reason can clear while nobody acts on this run. A lift names its
 * first closed gate and reads the reviews first, so a branch still under review
 * waits even when a sibling's merge has left it stale.
 */
const HOLDS: Record<RowReason, 'waits' | 'needs-someone'> = {
  'review-missing': 'waits',
  'review-open': 'waits',
  'review-unmarked': 'waits',
  'review-behind': 'waits',
  'ui-missing': 'waits',
  'ui-open': 'waits',
  'ui-unmarked': 'waits',
  'ui-behind': 'waits',
  'ui-undriven': 'waits',
  'evidence-owed': 'waits',
  'painted-uncaptured': 'waits',
  'reel-unsettled': 'waits',
  'measurement-pending': 'waits',
  'pull-draft': 'waits',
  held: 'waits',
  'ci-pending': 'waits',
  'ci-timeout': 'waits',
  'full-run-pending': 'waits',
  'head-moved': 'waits',
  'ready-withdrawn': 'waits',
  'gh-failed': 'waits',
  'rate-limited': 'waits',
  unread: 'waits',
  'no-pull': 'waits',
  'ci-failing': 'needs-someone',
  'ci-not-started': 'needs-someone',
  'ci-conflicted': 'needs-someone',
  'ci-stalled': 'needs-someone',
  'full-run-missing': 'needs-someone',
  'full-run-failing': 'needs-someone',
  'full-run-misconfigured': 'needs-someone',
  'standing-stale': 'needs-someone',
  'standing-conflict': 'needs-someone',
  'standing-unknown': 'needs-someone',
  'not-marked-ready': 'needs-someone',
  'pull-closed': 'needs-someone',
  'ambiguous-pull': 'needs-someone',
  'missing-summary': 'needs-someone',
  'missing-key-changes': 'needs-someone',
  'page-markup': 'needs-someone',
  'not-mergeable': 'needs-someone',
  'checkout-behind': 'needs-someone',
  'merge-unclear': 'needs-someone',
  'release-named': 'needs-someone',
}

/** What GitHub holds under a name, an open pull request winning over an older one. */
export type WavePullRead =
  | { readonly kind: 'read'; readonly pull: WavePull }
  | { readonly kind: 'absent' }
  | { readonly kind: 'ambiguous' }
  | { readonly kind: 'unread' }

export interface WavePull {
  readonly number: number
  readonly title: string
  readonly state: 'open' | 'merged' | 'closed'
  readonly mergedAt?: string
  /** The squash commit, present on a merged one. */
  readonly sha?: string
  /** The bot that opened it. A Dependabot branch a session committed to still names it. */
  readonly bot?: BotKind
  readonly isHeld?: boolean
}

/** The fields of a `canon pr lift --check --json` record this reads. */
export interface LiftAnswer {
  readonly reason: string
  readonly head?: string
  readonly gates?: readonly GateResult[]
  /** Checks the base does not require that are still going, which hold nothing. */
  readonly running?: readonly string[]
}

/** The fields of a `canon pr merge --json` record this reads. */
export interface MergeAnswer {
  readonly reason: string
  readonly sha?: string
  readonly message?: string
  readonly failed?: readonly FailedCheck[]
  readonly moved?: readonly string[]
  readonly markup?: readonly string[]
  readonly next?: string
  readonly failure?: MergeFailure
}

/**
 * Everything the loop reads or writes, injected so it runs with no network and
 * no clock. `readLift` and `merge` each start a fresh `canon`, since a merge
 * can change the code this loop was started with.
 */
export interface WaveApi {
  /** Never answers from memory, since the read after an unclear merge decides whether it landed. */
  readPull(name: string): Promise<WavePullRead>
  /** Undefined when the call gave no record. */
  readLift(number: number): Promise<LiftAnswer | undefined>
  /** Undefined when the listing could not be read. */
  readCommits(number: number): Promise<readonly RestCommit[] | undefined>
  /** Undefined when the call gave no record, which says nothing about whether it merged. */
  merge(number: number): Promise<MergeAnswer | undefined>
  /** Called when a row's state or reason changes, never on a repeat. */
  report(row: WaveRow): void
  /** Archives what a merge an earlier run made left on the board, and never throws. */
  settleBoard(number: number): Promise<void>
  readQuotaShare(): Promise<number | undefined>
  sleep(ms: number): Promise<void>
  now(): number
}

export interface WaveRow {
  /** The number or branch the caller named. */
  readonly name: string
  readonly number?: number
  readonly title?: string
  /** `already-merged` is a merge this run did not make. */
  readonly state: 'merged' | 'already-merged' | 'left'
  readonly mergedAt?: string
  readonly sha?: string
  /** Why the row is left. A code this version does not know is passed through. */
  readonly reason?: string
  /** Whether a left row ends the run once its time to be fixed is up. */
  readonly needsSomeone?: boolean
  readonly message?: string
  readonly failed?: readonly FailedCheck[]
  readonly moved?: readonly string[]
  readonly markup?: readonly string[]
  /** The command that starts the full run a left row is held on. */
  readonly next?: string
  readonly running?: readonly string[]
}

export interface WaveRun {
  /** `no-pull` and `release-named` are read before anything merges. */
  readonly reason:
    | 'merged'
    | 'needs-someone'
    | 'timeout'
    /** A number that names no pull request. */
    | 'no-pull'
    | 'release-named'
  readonly rows: readonly WaveRow[]
}

/** A row that has not merged, carrying whichever detail its reason came with. */
function leftRow(
  name: string,
  pull: Pick<WavePull, 'number' | 'title'> | undefined,
  reason: string,
  detail: Partial<WaveRow> = {},
): WaveRow {
  return {
    name,
    ...(pull !== undefined && { number: pull.number, title: pull.title }),
    state: 'left',
    reason,
    // A reason this version does not know cannot be known to clear by itself.
    needsSomeone: HOLDS[reason as RowReason] !== 'waits',
    ...detail,
  }
}

export function mergedRow(
  name: string,
  pull: WavePull,
  state: 'merged' | 'already-merged',
): WaveRow {
  return {
    name,
    number: pull.number,
    title: pull.title,
    state,
    ...(pull.mergedAt !== undefined && { mergedAt: pull.mergedAt }),
    ...(pull.sha !== undefined && { sha: pull.sha }),
  }
}

/**
 * The gates a pull request only a bot wrote answers for, since nobody reviews one.
 * A lift lists `full-run` only where one is owed, so its absence holds nothing.
 */
const BOT_GATES = ['standing', 'ci'] as const

/** Why the lift's reading holds the row, undefined when it is clear to merge. */
function liftHold(
  lift: LiftAnswer,
  bot: BotKind | undefined,
):
  | {
      reason: string
      failed?: readonly FailedCheck[]
      next?: string
      message?: string
    }
  | undefined {
  if (bot === undefined && lift.reason === 'already-ready') return undefined
  if (bot === undefined && lift.reason === 'clear') {
    return { reason: 'not-marked-ready' }
  }

  const gates = lift.gates ?? []
  let reason = lift.reason
  if (bot !== undefined) {
    const read = BOT_GATES.map((name) =>
      gates.find((gate) => gate.gate === name),
    )
    // A lift that stopped before a gate says nothing about it, so its own reason stands.
    if (read.every((gate) => gate !== undefined)) {
      const fullRun = gates.find((gate) => gate.gate === 'full-run')
      const held = [...read, fullRun].find((gate) => gate?.isOk === false)
      if (held === undefined) return undefined
      reason = held.reason ?? reason
    }
  }
  const named = gates.find((gate) => gate.reason === reason)
  return {
    reason,
    ...(named?.failed !== undefined && { failed: named.failed }),
    ...(named?.next !== undefined && { next: named.next }),
    ...(named?.message !== undefined && { message: named.message }),
  }
}

/** Whether a merge's answer leaves open that the write landed. */
function isUnclear(answer: MergeAnswer): boolean {
  return answer.reason === 'gh-failed' && answer.failure?.step === 'merge'
}

interface Step {
  readonly row: WaveRow
  readonly head?: string
}

/** Reads one row and merges it when nothing holds it. */
async function stepRow(
  api: WaveApi,
  name: string,
  isAlone: boolean,
): Promise<Step> {
  const read = await api.readPull(name)
  if (read.kind === 'unread') return { row: leftRow(name, undefined, 'unread') }
  if (read.kind === 'absent') {
    return { row: leftRow(name, undefined, 'no-pull') }
  }
  if (read.kind === 'ambiguous') {
    return { row: leftRow(name, undefined, 'ambiguous-pull') }
  }
  const { pull } = read
  if (pull.state === 'merged') {
    return { row: mergedRow(name, pull, 'already-merged') }
  }
  if (pull.state === 'closed') {
    return { row: leftRow(name, pull, 'pull-closed') }
  }
  if (pull.bot === 'release-please' && !isAlone) {
    return { row: leftRow(name, pull, 'release-named') }
  }

  if (pull.isHeld) return { row: leftRow(name, pull, 'held') }

  const lift = await api.readLift(pull.number)
  if (lift === undefined) return { row: leftRow(name, pull, 'unread') }
  const { head } = lift
  let { bot } = pull
  if (bot === 'dependabot') {
    // Read after the lift, so a push during that read is not missed.
    const commits = await api.readCommits(pull.number)
    if (commits === undefined) {
      return { row: leftRow(name, pull, 'unread'), head }
    }
    if (hasOutsideCommit(commits)) bot = undefined
  }
  const hold = liftHold(lift, bot)
  if (hold !== undefined) {
    const { reason, ...detail } = hold
    return { row: leftRow(name, pull, reason, detail), head }
  }
  const row = await mergeRow(api, name, pull)
  return {
    row: {
      ...row,
      ...(lift.running !== undefined && { running: lift.running }),
    },
    head,
  }
}

/**
 * Sends one merge. An answer that leaves the outcome open is settled by reading
 * the pull request, and the next try starts from a fresh read, so no second
 * merge is sent on a guess.
 */
async function mergeRow(
  api: WaveApi,
  name: string,
  pull: WavePull,
): Promise<WaveRow> {
  const answer = await api.merge(pull.number)
  if (answer?.reason === 'merged') {
    return mergedRow(
      name,
      {
        ...pull,
        mergedAt: new Date(api.now()).toISOString(),
        ...(answer.sha !== undefined && { sha: answer.sha }),
      },
      'merged',
    )
  }
  if (answer === undefined || isUnclear(answer)) {
    const after = await api.readPull(name)
    return after.kind === 'read' &&
      after.pull.number === pull.number &&
      after.pull.state === 'merged'
      ? mergedRow(name, after.pull, 'merged')
      : leftRow(name, pull, 'merge-unclear', {
          ...(answer?.failure?.message !== undefined && {
            message: answer.failure.message,
          }),
        })
  }
  const { message, failed, moved, markup, next } = answer
  return leftRow(name, pull, answer.reason, {
    ...(message !== undefined && { message }),
    ...(failed !== undefined && { failed }),
    ...(moved !== undefined && { moved }),
    ...(markup !== undefined && { markup }),
    ...(next !== undefined && { next }),
  })
}

/** Whether a name is a pull request number rather than a branch. */
export function isNumber(name: string): boolean {
  return /^\d+$/.test(name)
}

/**
 * Merges each named pull request as its gates clear, in the order named among
 * those ready at once. It ends when every row has merged, when one has needed
 * someone for `FIX_WINDOW_MS` and nothing else is ready, or at `deadline`.
 */
export async function mergeWhenReady(
  api: WaveApi,
  names: readonly string[],
  deadline: number,
): Promise<WaveRun> {
  const rows = new Map<string, WaveRow>()
  const stuck = new Map<string, { readonly key: string; readonly at: number }>()

  const settle = ({ row, head }: Step): void => {
    const before = rows.get(row.name)
    rows.set(row.name, row)
    // An open row reads `unread` until its first lift, which is nothing to report.
    const isUntouched = before === undefined && row.reason === 'unread'
    const isRepeat =
      before?.state === row.state &&
      before.reason === row.reason &&
      before.number === row.number
    if (!isUntouched && !isRepeat) api.report(row)
    // A new head or a new reason is somebody working on it, so the time starts over.
    const key = `${row.reason} ${head}`
    if (row.needsSomeone !== true) stuck.delete(row.name)
    else if (stuck.get(row.name)?.key !== key) {
      stuck.set(row.name, { key, at: api.now() })
    }
  }
  const left = (): WaveRow[] =>
    [...rows.values()].filter((row) => row.state === 'left')
  /** Rows take a full run one at a time, since a merge makes the next one rebase, so one going holds the others' clocks. */
  const holdTurns = (): void => {
    if (!left().some((row) => row.reason === 'full-run-pending')) return
    for (const row of left()) {
      if (row.reason !== 'full-run-missing') continue
      stuck.delete(row.name)
      rows.set(row.name, { ...row, needsSomeone: false })
    }
  }
  const end = (reason: WaveRun['reason']): WaveRun => ({
    reason,
    rows: [...rows.values()],
  })

  const { opening, isMissing } = await openRows(api, names)
  for (const row of opening) settle({ row })
  if (isMissing) return end('no-pull')
  if (opening.some((row) => row.reason === 'release-named')) {
    return end('release-named')
  }

  for (const { state, number } of opening) {
    if (state === 'already-merged' && number !== undefined) {
      await api.settleBoard(number)
    }
  }

  let gap = CHECKS_POLL_MS
  while (left().length > 0) {
    let hasMerged = false
    for (const { name } of left()) {
      const step = await stepRow(api, name, rows.size === 1)
      settle(step)
      if (step.row.state !== 'merged') continue
      hasMerged = true
      break
    }
    // Every other row is read again at once, since this merge can leave it stale.
    if (hasMerged) {
      gap = CHECKS_POLL_MS
      continue
    }
    if (left().length === 0) break

    holdTurns()
    const now = api.now()
    if ([...stuck.values()].some(({ at }) => now - at >= FIX_WINDOW_MS)) {
      return end('needs-someone')
    }
    if (now >= deadline) return end('timeout')
    const pause = quotaSleepMs(gap, await api.readQuotaShare())
    await api.sleep(Math.min(pause, deadline - now))
    gap = nextPollMs(gap)
  }
  return end('merged')
}

/**
 * Each row as it stands before anything merges, the already merged ones first,
 * so a branch name that matched an old pull request shows at once. A number and
 * a branch naming one pull request make one row.
 */
async function openRows(
  api: WaveApi,
  names: readonly string[],
): Promise<{ opening: WaveRow[]; isMissing: boolean }> {
  const rows: WaveRow[] = []
  const releases = new Set<string>()
  let isMissing = false
  for (const name of new Set(names)) {
    const read = await api.readPull(name)
    if (read.kind !== 'read') {
      isMissing ||= read.kind === 'absent' && isNumber(name)
      const reason = read.kind === 'absent' ? 'no-pull' : 'unread'
      rows.push(leftRow(name, undefined, reason))
      continue
    }
    const { pull } = read
    if (rows.some((row) => row.number === pull.number)) continue
    if (pull.state === 'open' && pull.bot === 'release-please') {
      releases.add(name)
    }
    rows.push(
      pull.state === 'merged'
        ? mergedRow(name, pull, 'already-merged')
        : leftRow(name, pull, 'unread'),
    )
  }
  // The bot adds a merge to its release minutes later, so one merged beside its rows omits them.
  const opening = rows.map((row) =>
    rows.length > 1 && releases.has(row.name)
      ? { ...row, reason: 'release-named', needsSomeone: true }
      : row,
  )
  const isMerged = (row: WaveRow) => row.state === 'already-merged'
  return {
    opening: [
      ...opening.filter(isMerged),
      ...opening.filter((row) => !isMerged(row)),
    ],
    isMissing,
  }
}
