/**
 * Plans and applies the seeded hook writes `canon claude sync` makes, read off the seeds report. Hooks
 * are the one seed kept current, since a stale guard misbehaves where a stale document only reads old.
 * A hook the project edited is held, and one it declined or customized is never touched.
 */

import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { applySeeds } from '@/claude/seeds'
import type { SeedsReport } from '@/sync/seeds-report'
import { type DomainDispositions, toStampKey } from '@/sync/stamp'

const HOOKS_PREFIX = '.claude/hooks/'
const SEEDS_DIR = join('tooling', 'claude', 'seeds')

/** One file the sync writes, by its target-relative posix path. */
export interface HookWrite {
  readonly action: 'add' | 'update' | 'delete'
  readonly rel: string
}

/**
 * A hook the sync leaves in place because the project edited it: a `drifted` one differs from every
 * shipped version, and a `retired` one matches none, so deleting it could lose that edit.
 */
export interface HeldHook {
  readonly rel: string
  readonly state: 'drifted' | 'retired'
}

export interface HookSyncPlan {
  /** In seeds report order, shipped hooks first and retired ones after. */
  readonly writes: readonly HookWrite[]
  readonly held: readonly HeldHook[]
}

export function planHookSync(
  report: SeedsReport,
  dispositions: DomainDispositions,
): HookSyncPlan {
  const writes: HookWrite[] = []
  const held: HeldHook[] = []

  for (const entry of report.entries) {
    const rel = toStampKey(entry.rel)
    if (!rel.startsWith(HOOKS_PREFIX)) continue
    if (dispositions[rel] !== undefined) continue

    switch (entry.state) {
      case 'missing':
        writes.push({ action: 'add', rel })
        break
      case 'stale':
        writes.push({ action: 'update', rel })
        break
      case 'drifted':
        held.push({ rel, state: 'drifted' })
        break
      case 'retired':
        if (entry.since === undefined) held.push({ rel, state: 'retired' })
        else writes.push({ action: 'delete', rel })
        break
      case 'matching':
        break
    }
  }

  return { writes, held }
}

/** Copies each added or updated hook with the executable bit, and deletes each retired one. */
export async function applyHookSync(
  toolkitRoot: string,
  target: string,
  writes: readonly HookWrite[],
): Promise<void> {
  const copies = writes.filter((write) => write.action !== 'delete')
  await applySeeds(
    copies.map((write) => ({
      src: join(toolkitRoot, SEEDS_DIR, write.rel),
      dest: join(target, write.rel),
      scanLabel: write.rel.slice(HOOKS_PREFIX.length),
      applyLabel: write.rel,
      scope: 'claude',
      executable: true,
    })),
  )

  for (const write of writes) {
    if (write.action === 'delete') await rm(join(target, write.rel))
  }
}
