import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { planSeeds } from '@/claude/seeds'
import { rewritesOnInstall, stripSeedMarker } from '@/tooling/seed-marker'
import {
  findInstalledOrigin,
  type HistoryIndex,
  readHistoryIndex,
  readShippedHistory,
  toRepoPath,
} from '@/sync/history'

/**
 * How an installed seed compares to the seed the toolkit currently ships. `missing` has no counterpart in
 * the domain scan, and there is no `customized`, since seeds carry no stamp, so a file neither git
 * history nor the shipped seed index attributes stays `drifted`. `retired` is a hook the toolkit no
 * longer ships that the target still holds.
 */
export type SeedState = 'matching' | 'stale' | 'drifted' | 'missing' | 'retired'

export interface SeedReportEntry {
  readonly state: SeedState
  readonly rel: string
  /**
   * Toolkit revision this file's content came from, when history proved it. A `retired` entry
   * without it holds content no shipped version had, so the project edited it.
   */
  readonly since?: string
}

/** Where a seeded hook lives in the toolkit, which a retired one keeps in history alone. */
const HOOK_SEEDS = join('tooling', 'claude', 'seeds', '.claude', 'hooks')
const HOOKS_DIR = join('.claude', 'hooks')

export interface SeedsReport {
  readonly entries: readonly SeedReportEntry[]
  /** Set when a file needed history to attribute it and this toolkit has neither git nor a shipped index. */
  readonly historyUnavailable: boolean
}

/**
 * Classifies every seed the toolkit ships against the target's copy, then each retired hook script the
 * target still holds, and never returns a change. Seeds are copy-once files a project edits, so the
 * engine's copy path would overwrite `CLAUDE.md` wholesale. Attribution reuses the history reader,
 * since the engine's recovery pass needs a `SyncAdapter`.
 */
export function buildSeedsReport(
  toolkitRoot: string,
  target: string,
  retiredHooks: readonly string[] = [],
): SeedsReport {
  const differing: DifferingSeed[] = []
  const entries: SeedReportEntry[] = []

  for (const { seed, present } of planSeeds(toolkitRoot, target)) {
    const rel = relative(target, seed.dest)

    if (!present) {
      entries.push({ state: 'missing', rel })
      continue
    }

    if (sameContent(seed.src, seed.dest)) {
      entries.push({ state: 'matching', rel })
      continue
    }

    differing.push({ index: entries.length, src: seed.src, dest: seed.dest })
    entries.push({ state: 'drifted', rel })
  }

  for (const script of [...retiredHooks].sort()) {
    const dest = join(target, HOOKS_DIR, script)
    if (!existsSync(dest) || !statSync(dest).isFile()) continue

    differing.push({
      index: entries.length,
      src: join(toolkitRoot, HOOK_SEEDS, script),
      dest,
      attributed: 'retired',
    })
    entries.push({ state: 'retired', rel: relative(target, dest) })
  }

  const historyUnavailable = attribute(toolkitRoot, entries, differing)

  return { entries, historyUnavailable }
}

interface DifferingSeed {
  readonly index: number
  readonly src: string
  readonly dest: string
  /** The state a history match gives the entry, `stale` for a seed the toolkit still ships. */
  readonly attributed?: SeedState
}

/**
 * Second pass over the seeds that differ, matching installed content against every version the toolkit
 * published. A match proves the toolkit moved and the entry becomes `stale`, or stays `retired` with its
 * revision, in one git call for the set. A registry install has no git, so the index the publish job
 * shipped answers in its place.
 */
function attribute(
  toolkitRoot: string,
  entries: SeedReportEntry[],
  differing: readonly DifferingSeed[],
): boolean {
  if (differing.length === 0) return false

  const index =
    readGitHistory(toolkitRoot, differing) ?? readShippedHistory(toolkitRoot)

  if (index === undefined) return true

  for (const file of differing) {
    const since = findInstalledOrigin(
      index,
      relative(toolkitRoot, file.src),
      file.dest,
    )

    if (since === undefined) continue
    entries[file.index] = {
      ...entries[file.index],
      state: file.attributed ?? 'stale',
      since,
    }
  }

  return false
}

/**
 * The git history of the differing seeds, or `undefined` when it names none of them. A package
 * untracked inside an enclosing repository reads git cleanly and finds nothing, which is no history.
 */
function readGitHistory(
  toolkitRoot: string,
  differing: readonly DifferingSeed[],
): HistoryIndex | undefined {
  const paths = differing.map((file) =>
    toRepoPath(relative(toolkitRoot, file.src)),
  )
  const index = readHistoryIndex(toolkitRoot, paths)

  return paths.some((path) => index?.has(path)) ? index : undefined
}

/**
 * Compares the target against what an install would write, not the seed source, which differs for a
 * markdown seed carrying the stub marker the install strips.
 */
function sameContent(source: string, dest: string): boolean {
  const installed = readFileSync(dest)

  if (!rewritesOnInstall(source)) {
    return readFileSync(source).equals(installed)
  }

  return (
    stripSeedMarker(readFileSync(source, 'utf8')) === installed.toString('utf8')
  )
}
