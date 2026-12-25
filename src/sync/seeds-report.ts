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
 * How an installed seed compares to the shipped one. Seeds carry no stamp, so there is no `customized`
 * and an unattributed file stays `drifted`. `retired` is a hook the toolkit dropped that the target holds.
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
 * Classifies every shipped seed, then each retired hook the target holds, and returns no change, since
 * the engine's copy path would overwrite a project's `CLAUDE.md` wholesale. Attribution reuses the
 * history reader, as the engine's recovery pass needs a `SyncAdapter`.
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

    if (matchesInstalledSeed(seed.src, seed.dest)) {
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
 * Matches each differing seed against every published version in one git call, so a match becomes
 * `stale`, or stays `retired` with its revision. A registry install reads the shipped index instead.
 */
function attribute(
  toolkitRoot: string,
  entries: SeedReportEntry[],
  differing: readonly DifferingSeed[],
): boolean {
  if (differing.length === 0) return false

  const index = readSeedHistory(
    toolkitRoot,
    differing.map((file) => toRepoPath(relative(toolkitRoot, file.src))),
  )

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
 * The published versions of the given seed paths, from git, or from the shipped index when git names none
 * of them. A package untracked inside an enclosing repository reads git cleanly and finds nothing.
 */
export function readSeedHistory(
  toolkitRoot: string,
  paths: readonly string[],
): HistoryIndex | undefined {
  const index = readHistoryIndex(toolkitRoot, paths)

  return paths.some((path) => index?.has(path))
    ? index
    : readShippedHistory(toolkitRoot)
}

/**
 * Compares the target against what an install would write, not the seed source, which differs for a
 * markdown seed carrying the stub marker the install strips.
 */
export function matchesInstalledSeed(source: string, dest: string): boolean {
  const installed = readFileSync(dest)

  if (!rewritesOnInstall(source)) {
    return readFileSync(source).equals(installed)
  }

  return (
    stripSeedMarker(readFileSync(source, 'utf8')) === installed.toString('utf8')
  )
}
