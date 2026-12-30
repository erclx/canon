import { join } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { mainWorktreeRoot } from '@/git/worktree'
import {
  forgetGhReads,
  gh,
  gitRunner,
  listPages,
  POSITIVE_WHOLE,
  readPull,
  readQuotaShare,
  waitSleep,
} from '@/commands/pr/pull'
import {
  endLine,
  rowLine,
  rowMessage,
  type WaveRecord,
} from '@/commands/pr/wave-text'
import { hasHoldLabel } from '@/pr/hold'
import { botKind } from '@/pr/merge'
import type { RestCommit, RestPull } from '@/pr/rest'
import {
  findReleasedRows,
  lastMergeOf,
  leaveRelease,
  mergeRelease,
  PLUGINS_LABEL,
  type PluginUpgrade,
  type ReleaseApi,
  type ReleasePull,
  type TrunkRun,
  upgradeAll,
  type UpgradeOutcome,
} from '@/pr/wave/release'
import {
  DEFAULT_WAVE_WAIT_SECONDS,
  type LiftAnswer,
  type MergeAnswer,
  mergeWhenReady,
  type WavePull,
  type WavePullRead,
  type WaveRow,
} from '@/pr/wave/when-ready'
import { isOwnCheckout, PROJECT_ROOT } from '@/roots/project'
import { archiveTask, finishStoppedArchives } from '@/tasks/archive'
import { readInstalled } from '@/version/installed'
import { holds, listInstalls, upgradeInstalls } from '@/version/installs'
import { latestOf, readSkew } from '@/version/skew'

export interface WaveOptions {
  readonly json?: boolean
  readonly dryRun?: boolean
  readonly pull?: boolean
  readonly whenReady?: boolean
  readonly release?: boolean
  readonly wait?: string
  readonly allowCiNotStarted?: boolean
}

/** The lift reads a dozen endpoints, and a merge runs the main worktree's hooks after it. */
const LIFT_TIMEOUT_MS = 3 * 60_000
const MERGE_TIMEOUT_MS = 10 * 60_000
const PLUGINS_TIMEOUT_MS = 5 * 60_000

/** A name git allows for a branch, which a number behind a hash sign and a flag are not. */
const BRANCH_NAME = /^[^\s#~^:?*[\\-][^\s~^:?*[\\]*$/

/** Why the arguments do not fit together, undefined when they do. */
export function waveInputProblem(
  pulls: readonly string[],
  opts: WaveOptions,
): string | undefined {
  if (!opts.whenReady) {
    if (opts.release) {
      return '--release merges the release after a wave, so it needs --when-ready and the pull requests to merge first.'
    }
    if (opts.wait !== undefined) return '--wait needs --when-ready.'
    return pulls.length > 1
      ? 'Several pull requests need --when-ready, which merges each one as its gates clear.'
      : undefined
  }
  if (pulls.length === 0) {
    return '--when-ready takes the pull requests to merge by number or branch, and never picks them itself.'
  }
  if (opts.dryRun) {
    return '--dry-run reads one pull request, so run it without --when-ready.'
  }
  if (opts.allowCiNotStarted) {
    return '--allow-ci-not-started merges with no CI result, so name one pull request at a time and leave out --when-ready.'
  }
  if (opts.wait !== undefined && !/^\d+$/.test(opts.wait)) {
    return '--wait takes a whole number of seconds, zero or more.'
  }
  const odd = pulls.find(
    (name) => !(/^\d+$/.test(name) ? POSITIVE_WHOLE : BRANCH_NAME).test(name),
  )
  return odd === undefined
    ? undefined
    : `${JSON.stringify(odd)} is neither a pull request number, such as 3348, nor a branch name.`
}

/** The last JSON line a canon call printed, undefined when it printed none. */
export function lastRecord(
  stdout: string,
): Readonly<Record<string, unknown>> | undefined {
  const last = stdout
    .split('\n')
    .filter((line) => line.trim() !== '')
    .at(-1)
  if (last === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(last)
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** Runs one canon verb as its own process, so it loads the code on disk now. */
async function canonCall(
  cwd: string,
  args: readonly string[],
  timeout: number,
  stderr: 'inherit' | 'ignore',
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const result = await execa(
    process.execPath,
    [join(PROJECT_ROOT, 'src', 'cli.ts'), ...args, '--json'],
    {
      cwd,
      reject: false,
      stdin: 'ignore',
      stderr,
      timeout,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  return lastRecord(String(result.stdout ?? ''))
}

/** What a row reads as from a listing of its branch, an open pull request first. */
export function pickBranchPull(rows: readonly RestPull[]): WavePullRead {
  const open = rows.filter((row) => row.state === 'open')
  if (open.length > 1) return { kind: 'ambiguous' }
  const mergedAt = (row: RestPull) => Date.parse(row.merged_at ?? '') || 0
  const [newest] = rows.toSorted((a, b) => mergedAt(b) - mergedAt(a))
  const row = open[0] ?? newest
  return row === undefined ? { kind: 'absent' } : readOf(row)
}

function readOf(row: RestPull): WavePullRead {
  if (typeof row.number !== 'number') return { kind: 'unread' }
  const mergedAt = row.merged_at ?? undefined
  const bot = botOf(row)
  const pull: WavePull = {
    number: row.number,
    title: row.title ?? '',
    state:
      mergedAt !== undefined
        ? 'merged'
        : row.state === 'open'
          ? 'open'
          : 'closed',
    ...(mergedAt !== undefined && { mergedAt }),
    // GitHub fills this with a test merge while the pull request is open.
    ...(mergedAt !== undefined &&
      typeof row.merge_commit_sha === 'string' && {
        sha: row.merge_commit_sha,
      }),
    ...(bot !== undefined && { bot }),
    ...(hasHoldLabel(row.labels) && { isHeld: true }),
  }
  return { kind: 'read', pull }
}

function botOf(row: RestPull) {
  return botKind({
    branch: row.head?.ref ?? '',
    body: row.body ?? '',
    isBotAuthor: row.user?.type === 'Bot',
  })
}

/** A `gh api` GET parsed, undefined when it failed or was not JSON. */
async function readJson<T>(root: string, path: string): Promise<T | undefined> {
  const stdout = await gh(root, ['api', path])
  if (stdout === null) return undefined
  try {
    return JSON.parse(stdout) as T
  } catch {
    return undefined
  }
}

async function readWavePull(root: string, name: string): Promise<WavePullRead> {
  forgetGhReads()
  if (POSITIVE_WHOLE.test(name)) {
    const read = await readPull(root, name)
    if (read.kind === 'read') return readOf(read.row)
    return { kind: read.reason === 'no-pull' ? 'absent' : 'unread' }
  }
  const rows = await readJson<RestPull[]>(
    root,
    `repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(name)}&state=all&per_page=100`,
  )
  return Array.isArray(rows) ? pickBranchPull(rows) : { kind: 'unread' }
}

const RELEASE_FIELDS = [
  'number',
  'title',
  'body',
  'head',
  'user',
  'merged_at',
  'merge_commit_sha',
] as const

function releasesIn(rows: readonly RestPull[]): ReleasePull[] {
  return rows
    .filter((row) => botOf(row) === 'release-please')
    .flatMap((row) =>
      row.number === undefined
        ? []
        : [
            {
              number: row.number,
              title: row.title ?? '',
              body: row.body ?? '',
              ...(typeof row.merged_at === 'string' &&
                typeof row.merge_commit_sha === 'string' && {
                  sha: row.merge_commit_sha,
                  mergedAt: row.merged_at,
                }),
            },
          ],
    )
}

function waveApi(
  root: string,
  isPull: boolean,
  report: (row: WaveRow) => void,
): ReleaseApi {
  return {
    readPull: (name) => readWavePull(root, name),
    readLift: async (number) =>
      withReason<LiftAnswer>(
        await canonCall(
          root,
          ['pr', 'lift', String(number), '--check', '--root', root],
          LIFT_TIMEOUT_MS,
          'ignore',
        ),
      ),
    readCommits: async (number) => {
      const read = await listPages<RestCommit>(
        root,
        `repos/{owner}/{repo}/pulls/${number}/commits`,
        ['author', 'committer', 'parents'],
      )
      return read.kind === 'read' ? read.rows : undefined
    },
    // Its stderr carries the commit message, which every merge shows.
    merge: async (number) =>
      withReason<MergeAnswer>(
        await canonCall(
          root,
          [
            'pr',
            'merge',
            String(number),
            '--root',
            root,
            ...(isPull ? [] : ['--no-pull']),
          ],
          MERGE_TIMEOUT_MS,
          'inherit',
        ),
      ),
    readReleases: async () => {
      forgetGhReads()
      const [open, closed] = await Promise.all([
        listPages<RestPull>(
          root,
          'repos/{owner}/{repo}/pulls?state=open',
          RELEASE_FIELDS,
        ),
        readJson<RestPull[]>(
          root,
          'repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100',
        ),
      ])
      if (open.kind === 'refused' || !Array.isArray(closed)) return undefined
      return {
        open: releasesIn(open.rows),
        merged: releasesIn(
          closed.filter((row) => typeof row.merged_at === 'string'),
        ),
      }
    },
    readTrunkRuns: async (sha) => {
      const listing = await readJson<{
        workflow_runs?: readonly {
          name?: string | null
          status?: string | null
          conclusion?: string | null
        }[]
      }>(
        root,
        `repos/{owner}/{repo}/actions/runs?head_sha=${sha}&event=push&per_page=100`,
      )
      return listing?.workflow_runs?.map((run): TrunkRun => ({
        name: run.name ?? 'a run with no name',
        status: run.status ?? '',
        ...(typeof run.conclusion === 'string' && {
          conclusion: run.conclusion,
        }),
      }))
    },
    report,
    // The merge's own pull is what archives, so --no-pull leaves the board alone too.
    settleBoard: async (number) => {
      if (isPull) await settleMerged(root, number)
    },
    readQuotaShare: () => readQuotaShare(root),
    sleep: waitSleep,
    now: () => Date.now(),
  }
}

/** A record as the answer type its verb prints, undefined without the code both branch on. */
function withReason<T extends { readonly reason: string }>(
  record: Readonly<Record<string, unknown>> | undefined,
): T | undefined {
  return typeof record?.reason === 'string'
    ? (record as unknown as T)
    : undefined
}

const say = (line: string): void => {
  // Past the frame, which --json quiets, since a run of hours shows its progress.
  process.stderr.write(`${line}\n`)
}

/** Archives the task a merged row left on the board. A refusal is ordinary, since most merges close no task. */
async function settleMerged(root: string, number: number): Promise<void> {
  await tidyBoard(async () => {
    const done = await archiveTask(root, { kind: 'pull-request', number })
    return done.ok ? [done.stem] : []
  })
}

/** Runs one board write and names what it cleared, a failure costing only its line since the merges stand alone. */
async function tidyBoard(
  write: () => Promise<readonly string[]>,
): Promise<void> {
  try {
    for (const stem of await write()) say(`Cleared ${stem} off the board`)
  } catch (error) {
    say(
      `The board could not be cleared: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/** Merges the named pull requests as each clears, then the release and the upgrade where asked. */
export async function runWave(
  cwdRoot: string,
  names: readonly string[],
  opts: WaveOptions,
  mergeText: (reason: string) => string | undefined,
): Promise<number> {
  // The main worktree, so each merge pulls it and the next one runs current code.
  const root = await mainWorktreeRoot(cwdRoot)
  const explained = (row: WaveRow): WaveRow =>
    row.state === 'left' ? { ...row, message: rowMessage(row, mergeText) } : row
  const api = waveApi(root, opts.pull ?? true, (row) =>
    say(rowLine(row, rowMessage(row, mergeText))),
  )
  const seconds = Number(opts.wait ?? DEFAULT_WAVE_WAIT_SECONDS)
  const deadline = Date.now() + seconds * 1000

  if (opts.pull ?? true) {
    await tidyBoard(async () =>
      (await finishStoppedArchives(root)).map((entry) => entry.stem),
    )
  }
  const record = await runStages(api, root, names, deadline, opts, explained)
  say(endLine(record))
  if (opts.json) process.stdout.write(`${JSON.stringify(record)}\n`)
  return record.isOk ? 0 : 1
}

async function runStages(
  api: ReleaseApi,
  root: string,
  names: readonly string[],
  deadline: number,
  opts: WaveOptions,
  explained: (row: WaveRow) => WaveRow,
): Promise<WaveRecord> {
  // Before anything merges, since a release published without a row cannot be undone.
  const released = opts.release ? await findReleasedRows(api, names) : []
  if (released === undefined || released.length > 0) {
    return {
      root,
      reason: released === undefined ? 'unread' : 'already-released',
      isOk: false,
      stage: 'rows',
      rows: released ?? [],
    }
  }

  const wave = await mergeWhenReady(api, names, deadline)
  const rows = wave.rows.map(explained)
  if (wave.reason !== 'merged') {
    return { root, reason: wave.reason, isOk: false, stage: 'rows', rows }
  }

  const last = lastMergeOf(rows)
  if (!opts.release || last === undefined) {
    const release = await leaveRelease(api)
    return { root, reason: 'merged', isOk: true, stage: 'rows', rows, release }
  }

  say(`Waiting on the release that holds #${last.number}`)
  const merged = await mergeRelease(api, last, deadline)
  const release =
    merged.row === undefined
      ? merged
      : { ...merged, row: explained(merged.row) }
  if (!release.isOk) {
    return {
      root,
      reason: release.reason,
      isOk: false,
      stage: 'release',
      rows,
      release,
    }
  }
  if (release.reason === 'no-release' || !isOwnCheckout(root)) {
    return {
      root,
      reason: 'merged',
      isOk: true,
      stage: 'release',
      rows,
      release,
    }
  }

  const upgrade = await upgradeCanon(root, release.sha)
  return {
    root,
    reason: upgrade.isOk ? 'merged' : upgrade.reason,
    isOk: upgrade.isOk,
    stage: 'upgrade',
    rows,
    release,
    upgrade,
  }
}

/** The version the release commit carries, undefined when git could not read it. */
async function versionAt(
  root: string,
  sha: string,
): Promise<string | undefined> {
  const git = gitRunner(root)
  await git(['fetch', '-q', 'origin', 'main'])
  const manifest = await git(['show', `${sha}:package.json`])
  if (manifest === undefined) return undefined
  try {
    const { version } = JSON.parse(manifest) as { version?: unknown }
    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

async function upgradeCanon(
  root: string,
  sha: string | undefined,
): Promise<UpgradeOutcome> {
  const installs = () => listInstalls(process.env.PATH ?? '')
  const version = sha === undefined ? undefined : await versionAt(root, sha)
  if (version === undefined) {
    return {
      reason: 'no-version',
      isOk: false,
      installs: [],
      plugins: [],
      notUpgraded: [...installs().map((row) => row.path), PLUGINS_LABEL],
    }
  }

  say(`Waiting for npm to serve ${version}, then upgrading every canon here`)
  const { name } = readInstalled()
  return upgradeAll(
    {
      isServed: async (wanted) => {
        const latest = latestOf(
          await readSkew({ installed: { name, version: wanted } }),
        )
        return latest !== undefined && holds(latest, wanted)
      },
      listInstalls: installs,
      upgradeInstalls,
      upgradePlugins: (wanted) => upgradePlugins(root, wanted),
      sleep: waitSleep,
      now: () => Date.now(),
    },
    version,
  )
}

async function upgradePlugins(
  root: string,
  version: string,
): Promise<PluginUpgrade[]> {
  return pluginRows(
    await canonCall(
      root,
      ['claude', 'plugin-update'],
      PLUGINS_TIMEOUT_MS,
      'inherit',
    ),
    version,
  )
}

/** Each plugin a `plugin-update` record names, a machine with no plugin owing none. */
export function pluginRows(
  record: Readonly<Record<string, unknown>> | undefined,
  version: string,
): PluginUpgrade[] {
  if (record?.reason === 'no-claude' || record?.reason === 'no-plugin')
    return []
  const siblings = Array.isArray(record?.siblings) ? record.siblings : []
  const rows = [record, ...siblings].map((row): PluginUpgrade => {
    const { id, after, message } = (row ?? {}) as Record<string, unknown>
    return {
      id: typeof id === 'string' ? id : PLUGINS_LABEL,
      ...(typeof after === 'string' && { after }),
      isCurrent: typeof after === 'string' && holds(after, version),
      message:
        typeof message === 'string'
          ? message
          : 'The plugin update gave no record. Run `canon claude plugin-update` to read why.',
    }
  })
  return rows
}
