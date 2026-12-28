import { execa, execaSync } from 'execa'
import { gitEnv } from '@/git/env'
import type { EvidenceGate } from '@/pr/lift'
import {
  type Baseline,
  carryForward,
  clearHeld,
  formatBaseline,
  readBaseline,
  readHeld,
  writeBaseline,
  writeHeld,
} from '@/pr/poll/baseline'
import {
  advisoryFromLift,
  classify,
  evidenceFromGate,
  type EvidenceState,
  headFromVerb,
  heldLine,
  isActionable,
  needsEvidenceRead,
  type Payload,
  type Readiness,
  readinessFromLift,
  rebasedFromVerb,
  replyState,
  type Row,
  scopeFallback,
  scopeFromVerb,
  type Staleness,
  standingFromLift,
  standingLine,
  uiFromVerb,
  unmatchedState,
  type WaitMode,
} from '@/pr/poll/classify'
import {
  type Overlap,
  overlapLines,
  overlapPartners,
  sharedPairs,
} from '@/pr/poll/overlap'

/**
 * The GitHub reads one pass makes, each answering what its verb would print.
 * A failed read answers null, an empty string, or undefined, never an empty
 * answer that reads as nothing there.
 */
export interface PollReads {
  /** The open pull request numbers in ascending order, null when the list could not be read. */
  listOpen(): Promise<null | string[]>
  /** The reviews and comments, null when either read failed. */
  readThread(number: string): Promise<null | Payload>
  /** The head the remote carries, empty when no head could be read. */
  readHead(number: string): Promise<string>
  /** The `canon pr review-state --json` record, undefined on a refusal. */
  readReviewState(number: string): Promise<unknown>
  /** The `canon pr lift --check --json` record, undefined on a refusal before any gate. */
  readLift(number: string): Promise<unknown>
  /** The `canon pr evidence --check` gate, undefined on a refusal. */
  readEvidence(number: string): Promise<EvidenceGate | undefined>
  /** The repository's default branch, empty when it could not be read. */
  readDefaultBranch(): Promise<string>
}

/** Where a run writes its lines and how it waits between reads. */
export interface PollIo {
  out(line: string): void
  err(line: string): void
  sleep(ms: number): Promise<void>
}

export interface PollOptions {
  /** The checkout git reads run in. */
  readonly cwd: string
  /** The main worktree root, where the baseline and held lines live. */
  readonly root: string
  /** Whether the baseline and held lines are written, false under `--no-record`. */
  readonly record: boolean
  /** Seconds a wait holds for an actionable line, null for one pass. */
  readonly wait: null | number
  /** Seconds between reads in a wait. */
  readonly every: number
  /** Which lines end a wait, unread in one pass. */
  readonly mode: WaitMode
}

/**
 * How long one git command may run before it is read as failed. A background
 * wait has no caller to cut a hung `git fetch` off, so without this bound one
 * stalled read would hold the wait past its cap.
 */
const GIT_TIMEOUT_MS = 60_000

interface GitResult {
  isOk: boolean
  stdout: string
}

const git = async (cwd: string, args: string[]): Promise<GitResult> => {
  const result = await execa('git', ['-C', cwd, ...args], {
    reject: false,
    timeout: GIT_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })

  return { isOk: result.exitCode === 0, stdout: String(result.stdout) }
}

/** The classifier asks for a count synchronously, so this one read blocks. */
const gitSync = (cwd: string, args: string[]): GitResult => {
  const result = execaSync('git', ['-C', cwd, ...args], {
    reject: false,
    timeout: GIT_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })

  return { isOk: result.exitCode === 0, stdout: String(result.stdout) }
}

/**
 * The main worktree root rather than the current one, so a run started from a
 * linked worktree reads the same baseline as one started from main.
 */
export const mainRootOf = async (cwd: string): Promise<null | string> => {
  const listed = await git(cwd, ['worktree', 'list', '--porcelain'])
  if (!listed.isOk) return null

  const first = listed.stdout
    .split('\n')
    .find((line) => line.startsWith('worktree '))

  return first === undefined ? null : first.slice('worktree '.length)
}

/**
 * The base ref is read rather than assumed, since this ships to projects that
 * do not all call it `main`. A wrong base is not a visible failure: merge-tree
 * reports every pull request as conflicted against a ref that does not resolve.
 */
export const readBaseRef = async (
  cwd: string,
  reads: Pick<PollReads, 'readDefaultBranch'>,
): Promise<string> => {
  const symbolic = await git(cwd, [
    'symbolic-ref',
    '--quiet',
    '--short',
    'refs/remotes/origin/HEAD',
  ])
  const ref = symbolic.stdout.trim()
  if (symbolic.isOk && ref !== '') return ref

  const name = await reads.readDefaultBranch()

  return `origin/${name === '' ? 'main' : name}`
}

export const baseBranch = (ref: string): string =>
  ref.startsWith('origin/') ? ref.slice('origin/'.length) : ref

const nonEmptyLines = (output: string): string[] =>
  output.split('\n').filter((line) => line !== '')

/**
 * `mergeable_state` reads unknown until GitHub computes it, which is when a poll
 * asks, so merge-tree answers locally. It exits non-zero on an unresolved ref as
 * well as a conflict, so both sides are checked first.
 */
const readMerges = async (
  cwd: string,
  number: string,
  head: string,
  ref: string,
): Promise<string> => {
  // Concurrent fetches would each rewrite FETCH_HEAD, which nothing here reads.
  await git(cwd, [
    'fetch',
    '-q',
    '--no-write-fetch-head',
    'origin',
    `pull/${number}/head`,
  ])
  const [commit, base] = await Promise.all([
    git(cwd, ['cat-file', '-e', `${head}^{commit}`]),
    git(cwd, ['rev-parse', '--verify', '-q', ref]),
  ])
  if (!commit.isOk || !base.isOk) return 'unknown'

  return (await git(cwd, ['merge-tree', '--write-tree', ref, head])).isOk
    ? 'clean'
    : 'conflict'
}

interface Written {
  forkPoint: string
  paths: string[]
}

/**
 * Diffs against the fork point. `--no-renames` lists both sides of a rename,
 * since a base change to either is a change under the branch. An unresolved head
 * or base, which a fork or a deleted head leaves, reads as null.
 */
const readWritten = async (
  cwd: string,
  head: string,
  ref: string,
): Promise<null | Written> => {
  const forkPoint = await git(cwd, ['merge-base', ref, head])
  if (!forkPoint.isOk) return null
  const point = forkPoint.stdout.trim()
  const diff = await git(cwd, [
    'diff',
    '--name-only',
    '--no-renames',
    point,
    head,
  ])
  if (!diff.isOk) return null

  return { forkPoint: point, paths: nonEmptyLines(diff.stdout) }
}

/**
 * Re-testing after every base merge is a merge queue's cost without its
 * batching, so only a change to a written path makes it stale. The net diff is
 * read rather than the log, so a change the base reverted moves nothing.
 */
const readStale = async (
  cwd: string,
  written: null | Written,
  ref: string,
): Promise<{ files: string[]; stale: Staleness }> => {
  if (written === null) return { files: [], stale: 'unknown' }
  if (written.paths.length === 0) return { files: [], stale: 'fresh' }

  const moved = await git(cwd, [
    '--literal-pathspecs',
    'diff',
    '--name-only',
    '--no-renames',
    written.forkPoint,
    ref,
    '--',
    ...written.paths,
  ])
  if (!moved.isOk) return { files: [], stale: 'unknown' }

  const files = nonEmptyLines(moved.stdout)

  return { files, stale: files.length > 0 ? 'stale' : 'fresh' }
}

/**
 * The merge the second to land will make. merge-tree exits 1 on a conflict and
 * prints the tree then one path a line. Any other failure prints no tree, and
 * reads as null beside a clean merge, since neither names a file.
 */
const readOverlap = async (
  cwd: string,
  first: string,
  second: string,
): Promise<null | string[]> => {
  const merged = await git(cwd, [
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    first,
    second,
  ])
  if (merged.isOk) return null
  const lines = nonEmptyLines(merged.stdout)
  if (lines.length < 2) return null

  return [...new Set(lines.slice(1))]
}

const countSince =
  (cwd: string, number: string) =>
  (prior: string, head: string): number => {
    // A force-push leaves the prior commit unreachable, so an unresolved range counts zero.
    gitSync(cwd, ['fetch', '-q', 'origin', `pull/${number}/head`])
    const log = gitSync(cwd, ['log', '--oneline', `${prior}..${head}`])

    return log.isOk ? nonEmptyLines(log.stdout).length : 0
  }

interface LiftReading {
  ready: '' | Readiness
  advisory: string[]
}

/** Only a code close can be ready, and one reported at this head costs no second read. */
const readReadiness = async (
  reads: PollReads,
  number: string,
  head: string,
  heading: string,
  old: Baseline | undefined,
): Promise<LiftReading> => {
  if (heading !== 'closed' || old?.ready === head) {
    return { advisory: [], ready: '' }
  }
  const record = await reads.readLift(number)

  return {
    advisory: advisoryFromLift(record),
    ready: readinessFromLift(record, head),
  }
}

const readEvidence = async (
  reads: PollReads,
  number: string,
  isWanted: boolean,
): Promise<'' | EvidenceState> =>
  isWanted ? evidenceFromGate(await reads.readEvidence(number)) : ''

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

const buildRow = async (
  cwd: string,
  reads: PollReads,
  number: string,
  payload: Payload,
  head: string,
  ref: string,
  old: Baseline | undefined,
): Promise<Row> => {
  const now = nowSeconds()
  const replies = replyState(payload.comments ?? [])
  const unmatched = unmatchedState(payload.comments ?? [])
  const [record, merges, evidence] = await Promise.all([
    reads.readReviewState(number),
    readMerges(cwd, number, head, ref),
    readEvidence(reads, number, needsEvidenceRead(old, head)),
  ])
  const scope = scopeFromVerb(record, now) ?? scopeFallback(payload, now)
  const written =
    merges === 'unknown' ? null : await readWritten(cwd, head, ref)
  const [stale, lift] = await Promise.all([
    readStale(cwd, written, ref),
    readReadiness(reads, number, head, scope.state, old),
  ])

  return {
    age: scope.age,
    evidence,
    head,
    heading: scope.state,
    merges,
    number,
    passAt: scope.readAt,
    paths: written?.paths ?? null,
    prior: scope.commit,
    ready: lift.ready,
    advisory: lift.advisory,
    replyAt: replies.newestAt,
    resp: replies.count,
    stale: stale.stale,
    staleFiles: stale.files,
    ui: uiFromVerb(record),
    uiHead: headFromVerb(record),
    isRebased: rebasedFromVerb(record),
    unmatchedCount: unmatched.count,
    unmatchedHeading: unmatched.heading,
  }
}

/** Pull requests read at once, which keeps a wave under GitHub's burst limit. */
const READ_POOL = 4

/**
 * Maps every item with at most `limit` in flight, keeping results in input
 * order, so output stays stable however the reads finish.
 */
const mapPool = async <T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = Array.from({ length: items.length })
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await map(items[index] as T)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )

  return results
}

type Snapshot = { baseline: Baseline } | { row: Row }

/** What one pull request's reads produced, before the baseline is consulted. */
type Collected = { number: string; reason: string } | { row: Row }

interface PassResult {
  /** Lines for stdout, the state lines without the closing `No movement.` */
  readonly out: string[]
  /** `poll:` lines for stderr, each a read that failed. */
  readonly err: string[]
  readonly isChanged: boolean
  readonly status: number
}

/**
 * One classification pass. It writes the baseline only when `record` holds,
 * so a run made to time or inspect the board leaves the next run's view intact.
 */
const pollOnce = async (
  options: PollOptions,
  reads: PollReads,
): Promise<PassResult> => {
  const { cwd, root } = options
  const out: string[] = []
  const err: string[] = []

  const previous = readBaseline(root)
  const ref = await readBaseRef(cwd, reads)
  const base = baseBranch(ref)
  const known = new Map<string, Baseline>()
  for (const entry of previous) {
    if (!known.has(entry.number)) known.set(entry.number, entry)
  }

  await git(cwd, ['fetch', '-q', 'origin', base])

  // A failed list would report every tracked pull request GONE, so the run aborts.
  const numbers = await reads.listOpen()
  if (numbers === null) {
    err.push(
      'poll: the open pull request list could not be read',
      'poll: nothing is classified this run and the baseline is unchanged',
    )

    return { err, isChanged: false, out, status: 1 }
  }

  const collected = await mapPool(
    numbers,
    READ_POOL,
    async (number): Promise<Collected> => {
      // A failed read returns null, since an empty thread would look the same.
      const [payload, head] = await Promise.all([
        reads.readThread(number),
        reads.readHead(number),
      ])
      if (payload === null) return { number, reason: 'could not be read' }
      if (head === '') return { number, reason: 'returned no head' }

      return {
        row: await buildRow(
          cwd,
          reads,
          number,
          payload,
          head,
          ref,
          known.get(number),
        ),
      }
    },
  )

  const snapshots: Snapshot[] = []
  for (const item of collected) {
    if ('row' in item) {
      snapshots.push({ row: item.row })
      continue
    }
    const old = known.get(item.number)
    if (old === undefined) {
      err.push(
        `poll: #${item.number} ${item.reason}, and it has no last known state, so it goes unclassified`,
      )
      continue
    }
    err.push(
      `poll: #${item.number} ${item.reason}, so it keeps its last known state and goes unclassified`,
    )
    snapshots.push({ baseline: carryForward(old) })
  }

  const rows = snapshots.flatMap((snapshot) =>
    'row' in snapshot ? [snapshot.row] : [],
  )
  const carried = new Set(
    snapshots.flatMap((snapshot) =>
      'baseline' in snapshot ? [snapshot.baseline.number] : [],
    ),
  )
  const read = await Promise.all(
    sharedPairs(rows).map(async ([first, second]) => ({
      files: await readOverlap(cwd, first.head, second.head),
      pair: [first.number, second.number] as const,
    })),
  )
  const overlaps: Overlap[] = read.flatMap(({ files, pair }) =>
    files === null ? [] : [{ files, pair }],
  )

  let isChanged = false
  const final: string[] = []
  const seen = new Set<string>()
  for (const snapshot of snapshots) {
    if ('baseline' in snapshot) {
      seen.add(snapshot.baseline.number)
      final.push(formatBaseline(snapshot.baseline))
      continue
    }

    const { row } = snapshot
    seen.add(row.number)
    const old = known.get(row.number)
    const result = classify(row, old, {
      base,
      countSince: countSince(cwd, row.number),
    })
    out.push(...result.lines)
    if (result.isChanged) isChanged = true
    final.push(
      formatBaseline({
        ...result.baseline,
        overlaps: overlapPartners(row.number, overlaps, old, carried),
      }),
    )
  }

  for (const line of overlapLines(overlaps, known)) {
    out.push(line)
    isChanged = true
  }

  for (const entry of previous) {
    if (seen.has(entry.number)) continue
    out.push(`GONE      #${entry.number} merged or closed`)
    isChanged = true
  }

  if (options.record) writeBaseline(root, final)

  return { err, isChanged, out, status: 0 }
}

/**
 * Reports pull request movement since the last run, reading only. One pass
 * prints every line, and a wait holds every line but an actionable one until
 * its cap, exiting early on the first actionable line.
 */
export const runPoll = async (
  options: PollOptions,
  reads: PollReads,
  io: PollIo,
): Promise<number> => {
  const { root, record, mode } = options
  const settle = (): void => {
    if (record) clearHeld(root)
  }

  if (options.wait === null) {
    const held = readHeld(root)
    const result = await pollOnce(options, reads)
    for (const line of result.err) io.err(line)
    for (const line of [...held, ...result.out]) io.out(line)
    settle()
    if (result.status === 0 && !result.isChanged && held.length === 0) {
      io.out('No movement.')
    }

    return result.status
  }

  // Only an actionable line ends early, and a failed read holds to the cap rather than ending it.
  const deadline = Date.now() + options.wait * 1000
  const failed = new Set<string>()
  const carried: string[] = readHeld(root)
  for (;;) {
    const result = await pollOnce(options, reads)
    for (const line of result.err) failed.add(line)
    if (result.status === 0) carried.push(...result.out)
    if (
      result.status === 0 &&
      carried.some((line) => isActionable(line, mode))
    ) {
      for (const line of failed) io.err(line)
      for (const line of [...carried, ...heldLine(carried, mode)]) io.out(line)
      settle()

      return 0
    }
    if (record && carried.length > 0) writeHeld(root, carried)
    // An early exit is a re-arm the orchestrator spends a turn on, whatever `--every` says.
    const left = deadline - Date.now()
    if (left <= 0) {
      for (const line of failed) io.err(line)
      // Held lines are movement the baseline already took, so the cap prints them whatever the last read did.
      for (const line of [...carried, ...heldLine(carried, mode)]) io.out(line)
      settle()
      if (result.status !== 0) return result.status
      if (carried.length === 0) io.out('No movement.')

      return 0
    }
    await io.sleep(Math.min(options.every * 1000, left))
  }
}

/**
 * Reads at call time and writes nothing, since a sibling merging after the last
 * run would leave the baseline claiming clear. The lift's standing reading
 * comes first, and the local read is the fallback when it names none.
 */
export const runCheck = async (
  cwd: string,
  number: string,
  reads: PollReads,
  io: PollIo,
): Promise<number> => {
  const lifted = standingFromLift(await reads.readLift(number))
  if (lifted !== null) {
    io.out(standingLine({ ...lifted, number }))

    return 0
  }
  const ref = await readBaseRef(cwd, reads)
  await git(cwd, ['fetch', '-q', 'origin', baseBranch(ref)])
  const head = await reads.readHead(number)
  if (head === '') {
    io.err(`poll: #${number} returned no head, so nothing is known about it`)

    return 1
  }
  const merges = await readMerges(cwd, number, head, ref)
  const written =
    merges === 'unknown' ? null : await readWritten(cwd, head, ref)
  io.out(
    standingLine({
      head,
      merges,
      number,
      stale: (await readStale(cwd, written, ref)).stale,
    }),
  )

  return 0
}
