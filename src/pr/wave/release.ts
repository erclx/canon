import type { CanonInstall, InstallUpgrade } from '@/version/installs'
import { CHECKS_POLL_MS, nextPollMs, quotaSleepMs } from '@/pr/lift'
import type { WaveApi, WaveRow } from '@/pr/wave/when-ready'
import { isNumber, mergedRow, mergeWhenReady } from '@/pr/wave/when-ready'

/** How long a merge commit may show no run before the project is read as having none. */
export const RUNS_APPEAR_MS = 2 * 60_000

/** How long the registry gets to serve a published version. */
export const NPM_WAIT_MS = 20 * 60_000

/** How often the registry is asked, which costs no GitHub quota. */
const NPM_POLL_MS = 20_000

export interface ReleasePull {
  readonly number: number
  readonly title: string
  readonly body: string
  /** The squash commit, present on a merged one. */
  readonly sha?: string
  /** Present on a merged one. */
  readonly mergedAt?: string
}

/** One workflow run a push to the trunk started. */
export interface TrunkRun {
  readonly name: string
  readonly status: string
  readonly conclusion?: string
}

export interface ReleaseApi extends WaveApi {
  /** Every open release pull request, and the recently merged ones, undefined on a failed read. */
  readReleases(): Promise<
    | {
        readonly open: readonly ReleasePull[]
        readonly merged: readonly ReleasePull[]
      }
    | undefined
  >
  /** The runs the push of this commit started on the trunk, undefined on a failed read. */
  readTrunkRuns(sha: string): Promise<readonly TrunkRun[] | undefined>
}

/** The row that merged last, which an up-to-date release accounts for. */
export interface LastMerge {
  readonly number: number
  readonly sha?: string
  readonly mergedAt?: string
}

export interface ReleaseOutcome {
  readonly reason:
    | 'merged'
    /** A release merged after the last row already, by an earlier run or a person. */
    | 'already-merged'
    | 'no-release'
    /** The release stays open, since nobody asked for it. */
    | 'not-asked'
    | 'several-releases'
    /** A run on the last merge failed, so the release may be missing that merge. */
    | 'release-behind'
    | 'needs-someone'
    | 'timeout'
    | 'unread'
  readonly isOk: boolean
  readonly number?: number
  readonly title?: string
  readonly sha?: string
  /** Every open release, present on `several-releases` and on a `not-asked` that found any. */
  readonly open?: readonly number[]
  /** The runs on the last merge that did not pass, by name. */
  readonly failedRuns?: readonly string[]
  /** The release's own row, on a stop while it waited to merge. */
  readonly row?: WaveRow
}

/** The merged row the release has to account for, being the newest by merge time. */
export function lastMergeOf(rows: readonly WaveRow[]): LastMerge | undefined {
  const [last] = rows
    .filter((row) => row.mergedAt !== undefined)
    .toSorted(
      (a, b) => Date.parse(b.mergedAt ?? '') - Date.parse(a.mergedAt ?? ''),
    )
  return last?.number === undefined
    ? undefined
    : {
        number: last.number,
        ...(last.sha !== undefined && { sha: last.sha }),
        ...(last.mergedAt !== undefined && { mergedAt: last.mergedAt }),
      }
}

/** Whether a release merged after `mergedAt`, so its tag holds that merge. */
function isAfter(release: ReleasePull, mergedAt: string | undefined): boolean {
  return Date.parse(release.mergedAt ?? '') > Date.parse(mergedAt ?? '')
}

/**
 * The branches whose only match is a merge some release already shipped, which
 * is a reused name standing in for a pull request not open yet. Empty when every
 * row shipped, since that is a rerun with nothing left to publish. Undefined on
 * a failed read of the releases.
 */
export async function findReleasedRows(
  api: Pick<ReleaseApi, 'readReleases' | 'readPull'>,
  names: readonly string[],
): Promise<WaveRow[] | undefined> {
  const releases = await api.readReleases()
  if (releases === undefined) return undefined

  const shipped: WaveRow[] = []
  let isAllShipped = true
  for (const name of new Set(names)) {
    const read = await api.readPull(name)
    const isShipped =
      read.kind === 'read' &&
      read.pull.state === 'merged' &&
      releases.merged.some((release) => isAfter(release, read.pull.mergedAt))
    if (isShipped) shipped.push(mergedRow(name, read.pull, 'already-merged'))
    else isAllShipped = false
  }
  return isAllShipped ? [] : shipped.filter((row) => !isNumber(row.name))
}

/** Whether a changelog names a pull request, by its `#` form or its link. */
function names(body: string, number: number): boolean {
  return new RegExp(`(?:#|/(?:issues|pull)/)${number}(?!\\d)`).test(body)
}

const PASSED: ReadonlySet<string | undefined> = new Set([
  'success',
  'skipped',
  'neutral',
])

/** What the open releases read as when nobody asked to merge one. */
export async function leaveRelease(
  api: Pick<ReleaseApi, 'readReleases'>,
): Promise<ReleaseOutcome> {
  const releases = await api.readReleases()
  if (releases === undefined) return { reason: 'unread', isOk: true }
  const open = releases.open.map((pull) => pull.number)
  return open.length === 0
    ? { reason: 'no-release', isOk: true }
    : { reason: 'not-asked', isOk: true, open }
}

/**
 * Merges the release holding `last` once its own checks pass. The bot rewrites a
 * release after each push, and leaves it alone for a type the changelog drops,
 * so a release not naming `last` is current once that commit's runs have ended.
 */
export async function mergeRelease(
  api: ReleaseApi,
  last: LastMerge,
  deadline: number,
): Promise<ReleaseOutcome> {
  const startedAt = api.now()
  let gap = CHECKS_POLL_MS
  while (true) {
    // Runs first, so runs read as ended vouch for the release read after them.
    const runs =
      last.sha === undefined ? undefined : await api.readTrunkRuns(last.sha)
    const releases = await api.readReleases()
    if (releases !== undefined) {
      const found = settleRelease(
        releases,
        last,
        endedRuns(runs, api.now() - startedAt),
      )
      if (found.kind === 'done') return found.outcome
      if (found.kind === 'merge') return mergeFound(api, found.pull, deadline)
    }

    const now = api.now()
    if (now >= deadline) return { reason: 'timeout', isOk: false }
    const pause = quotaSleepMs(gap, await api.readQuotaShare())
    await api.sleep(Math.min(pause, deadline - now))
    gap = nextPollMs(gap)
  }
}

/** The runs once every one has ended, undefined while any goes or none has shown up yet. */
function endedRuns(
  runs: readonly TrunkRun[] | undefined,
  waitedMs: number,
): readonly TrunkRun[] | undefined {
  if (runs === undefined) return undefined
  if (runs.length === 0) return waitedMs >= RUNS_APPEAR_MS ? runs : undefined
  return runs.every((run) => run.status === 'completed') ? runs : undefined
}

type Settled =
  | { readonly kind: 'done'; readonly outcome: ReleaseOutcome }
  | { readonly kind: 'merge'; readonly pull: ReleasePull }
  | { readonly kind: 'wait' }

function settleRelease(
  releases: {
    readonly open: readonly ReleasePull[]
    readonly merged: readonly ReleasePull[]
  },
  last: LastMerge,
  ended: readonly TrunkRun[] | undefined,
): Settled {
  const done = (outcome: ReleaseOutcome): Settled => ({ kind: 'done', outcome })

  const shippedBy = (pull: ReleasePull | undefined): Settled | undefined =>
    pull === undefined
      ? undefined
      : done({
          reason: 'already-merged',
          isOk: true,
          number: pull.number,
          title: pull.title,
          ...(pull.sha !== undefined && { sha: pull.sha }),
        })

  const holding = shippedBy(
    releases.merged.find(
      (pull) => pull.number === last.number || names(pull.body, last.number),
    ),
  )
  if (holding !== undefined) return holding
  if (releases.open.length > 1) {
    return done({
      reason: 'several-releases',
      isOk: false,
      open: releases.open.map((pull) => pull.number),
    })
  }

  const [pull] = releases.open
  if (pull !== undefined && names(pull.body, last.number)) {
    return { kind: 'merge', pull }
  }
  // Read after the open release, which can be another package's beside the one that merged.
  const later = shippedBy(
    releases.merged.find((pull) => isAfter(pull, last.mergedAt)),
  )
  if (later !== undefined) return later
  if (ended === undefined) return { kind: 'wait' }

  const failedRuns = ended
    .filter((run) => !PASSED.has(run.conclusion))
    .map((run) => run.name)
  if (pull === undefined) {
    return done({
      reason: 'no-release',
      isOk: true,
      ...(failedRuns.length > 0 && { failedRuns }),
    })
  }
  return failedRuns.length > 0
    ? done({
        reason: 'release-behind',
        isOk: false,
        number: pull.number,
        title: pull.title,
        failedRuns,
      })
    : { kind: 'merge', pull }
}

/** Merges the release the way a named row merges, waiting on its own gates. */
async function mergeFound(
  api: ReleaseApi,
  pull: ReleasePull,
  deadline: number,
): Promise<ReleaseOutcome> {
  const { number, title } = pull
  const run = await mergeWhenReady(api, [String(number)], deadline)
  const [row] = run.rows
  if (run.reason === 'merged') {
    return {
      reason: 'merged',
      isOk: true,
      number,
      title: row?.title ?? title,
      ...(row?.sha !== undefined && { sha: row.sha }),
    }
  }
  return {
    reason: run.reason === 'timeout' ? 'timeout' : 'needs-someone',
    isOk: false,
    number,
    title,
    ...(row !== undefined && { row }),
  }
}

/** A Claude plugin as the `plugin-update` record reports it. */
export interface PluginUpgrade {
  readonly id: string
  readonly after?: string
  readonly isCurrent: boolean
  readonly message: string
}

export interface UpgradeApi {
  /** Whether the registry serves this version yet. A failed read is a no. */
  isServed(version: string): Promise<boolean>
  listInstalls(): readonly CanonInstall[]
  upgradeInstalls(
    installs: readonly CanonInstall[],
    version: string,
  ): Promise<readonly InstallUpgrade[]>
  upgradePlugins(version: string): Promise<readonly PluginUpgrade[]>
  sleep(ms: number): Promise<void>
  now(): number
}

export interface UpgradeOutcome {
  readonly reason: 'upgraded' | 'not-served' | 'incomplete' | 'no-version'
  readonly isOk: boolean
  readonly version?: string
  readonly installs: readonly InstallUpgrade[]
  readonly plugins: readonly PluginUpgrade[]
  /** Each install path and plugin id still below the release, empty on a full upgrade. */
  readonly notUpgraded: readonly string[]
}

/** How the record names the plugins when the run stopped before reading them. */
export const PLUGINS_LABEL = 'the Claude plugins'

/**
 * Brings every canon on the machine to a release that just merged, once the
 * registry serves it. One that fails is named and the rest still upgrade.
 */
export async function upgradeAll(
  api: UpgradeApi,
  version: string,
): Promise<UpgradeOutcome> {
  const installs = api.listInstalls()
  const until = api.now() + NPM_WAIT_MS
  while (!(await api.isServed(version))) {
    if (api.now() >= until) {
      return {
        reason: 'not-served',
        isOk: false,
        version,
        installs: [],
        plugins: [],
        notUpgraded: [
          ...installs
            .filter((install) => install.manager !== undefined)
            .map((install) => install.path),
          PLUGINS_LABEL,
        ],
      }
    }
    await api.sleep(NPM_POLL_MS)
  }

  const upgraded = await api.upgradeInstalls(installs, version)
  const plugins = await api.upgradePlugins(version)
  const notUpgraded = [
    ...upgraded.filter((row) => !row.isCurrent).map((row) => row.path),
    ...plugins.filter((row) => !row.isCurrent).map((row) => row.id),
  ]
  const isOk = notUpgraded.length === 0
  return {
    reason: isOk ? 'upgraded' : 'incomplete',
    isOk,
    version,
    installs: upgraded,
    plugins,
    notUpgraded,
  }
}
