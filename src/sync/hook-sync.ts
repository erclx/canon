/**
 * Plans and applies the hook script writes `canon claude sync` makes, off the seeds report. Most are
 * deletes, since the canon plugin runs the checks projects once held as scripts. A hook the project
 * edited is held, and one it declined or customized is never touched.
 */

import { existsSync } from 'node:fs'
import { readdir, rm, rmdir } from 'node:fs/promises'
import { basename, join, posix } from 'node:path'
import {
  findPluginGap,
  listPluginInstalls,
  type PluginGap,
} from '@/claude/plugin-installed'
import { applySeeds } from '@/claude/seeds'
import { writeSettings } from '@/claude/settings'
import {
  holdsHookScript,
  planHookRemoval,
  planHookWiring,
  readSeededHooks,
  type RemovedHook,
  type UnwiredHook,
} from '@/migrate/hook-wiring'
import { readSessionDefaults } from '@/migrate/session-defaults'
import { applySettingsEdits } from '@/migrate/settings-edit'
import type { SeedReportEntry, SeedsReport } from '@/sync/seeds-report'
import {
  type DomainDispositions,
  hashFile,
  readStamp,
  stampedDispositions,
  toStampKey,
} from '@/sync/stamp'
import { normalizeGoldenPath, type Transition } from '@/tooling/disposition'

const HOOKS_PREFIX = '.claude/hooks/'
const SEEDS_DIR = join('tooling', 'claude', 'seeds')

/** Each retired script whose check the canon plugin runs, mapped to that check's name. */
export const PLUGIN_RUN_HOOKS: Readonly<Record<string, string>> = {
  'board-validate.sh': 'board-validate',
  'path-form.sh': 'reply-check',
  'plan-guard.sh': 'plan-guard',
  'pr-create-log.sh': 'pr-create-log',
  'records-index.sh': 'records-index',
  'records-push.sh': 'records-push',
  'reply-check.sh': 'reply-check',
  'reply-links.sh': 'reply-check',
  'review-post-scan.sh': 'review-post-scan',
  'scratch-guard.sh': 'scratch-guard',
  'search-reminder.sh': 'search-reminder',
  'session-name.sh': 'reply-check',
  'silent-turn.sh': 'reply-check',
  'standards-audit.sh': 'standards-audit',
}

/** One file the sync writes, by its target-relative posix path. */
export interface HookWrite {
  readonly action: 'add' | 'update' | 'delete'
  readonly rel: string
}

/**
 * A hook the sync leaves in place. The project edited a `drifted` or `retired` one, which matches no
 * shipped version, so a write could lose that edit. A `waiting` one stays until the canon plugin runs its
 * check, or until the settings file running it can be read, since a delete sooner would leave either broken.
 */
export interface HeldHook {
  readonly rel: string
  readonly state: 'drifted' | 'retired' | 'waiting'
}

export interface HookSyncPlan {
  /** In seeds report order, shipped hooks first and retired ones after. */
  readonly writes: readonly HookWrite[]
  readonly held: readonly HeldHook[]
  /** Why the plugin does not run the checks of the `waiting` hooks, present only when one is held. */
  readonly pluginGap?: PluginGap
}

/** Whether a seeds report entry is a script only the plugin can take over from. */
function needsPlugin(
  entry: SeedReportEntry,
  dispositions: DomainDispositions,
): boolean {
  const rel = toStampKey(entry.rel)
  return (
    entry.state === 'retired' &&
    dispositions[rel] === undefined &&
    Object.hasOwn(PLUGIN_RUN_HOOKS, basename(rel))
  )
}

export function planHookSync(
  report: SeedsReport,
  dispositions: DomainDispositions,
  pluginGap?: PluginGap,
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
        if (pluginGap !== undefined && needsPlugin(entry, dispositions)) {
          held.push({ rel, state: 'waiting' })
        } else if (entry.since === undefined)
          held.push({ rel, state: 'retired' })
        else writes.push({ action: 'delete', rel })
        break
      case 'matching':
        break
    }
  }

  return {
    writes,
    held,
    ...(pluginGap !== undefined && held.some((hook) => hook.state === 'waiting')
      ? { pluginGap }
      : {}),
  }
}

/** Reads why the plugin runs no check in a target, or `undefined` where it runs them. */
export type PluginGapReader = (target: string) => Promise<PluginGap | undefined>

/** The plugin stays quiet in a project with no stamp, so that is a gap whatever is installed. */
const readPluginGap: PluginGapReader = async (target) =>
  readStamp(target) === undefined
    ? {
        reason: 'unstamped',
        message:
          'The canon plugin runs its checks only in a project canon has stamped. Run `canon gov install <stack>` or `canon tooling sync <stack> --write` to stamp this one.',
      }
    : findPluginGap(await listPluginInstalls(target))

/** What settles the hooks held for want of the plugin, naming the command that closes the gap. */
export function pluginGapNote(gap: PluginGap): string {
  return `The canon plugin takes over a waiting hook's check, so sync keeps the script until it can. ${gap.message} Then run \`canon sync\` again.`
}

/** Copies each added or updated hook with the executable bit, and deletes each retired one, with the folder once empty. */
export async function applyHookWrites(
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

  const deletes = writes.filter((write) => write.action === 'delete')
  for (const write of deletes) await rm(join(target, write.rel))
  if (deletes.length === 0) return

  const folder = join(target, HOOKS_PREFIX)
  if ((await readdir(folder)).length === 0) await rmdir(folder)
}

/**
 * The hook groups of `.claude/settings.json` once the sync's writes land. `absent` means no settings
 * file, which `canon claude init` seeds, and `unreadable` one the merge refuses to write over.
 */
export type HookSettings =
  | { readonly state: 'absent' }
  | { readonly state: 'unreadable'; readonly reason: string }
  | {
      readonly state: 'read'
      readonly path: string
      /** The whole file after the merge, every byte outside the hook groups as the project wrote it. */
      readonly text: string
      readonly changed: boolean
      /** Entries cut because the sync deletes the retired script they run. */
      readonly removed: readonly RemovedHook[]
      /** Seeded entries added for a script the target holds or the sync adds. */
      readonly wired: readonly UnwiredHook[]
    }

export interface HookSync extends HookSyncPlan {
  readonly settings: HookSettings
}

/**
 * Plans every hook write for the target from a seeds report built with the retired hook list, being the
 * scripts and the settings merge. Reads only, so `canon sync --check` and the sync share one plan. The
 * plugin is read only where a script would go to it, since the read starts `claude`.
 */
export async function readHookSync(
  toolkitRoot: string,
  target: string,
  report: SeedsReport,
  readGap: PluginGapReader = readPluginGap,
): Promise<HookSync> {
  const dispositions = stampedDispositions(readStamp(target), 'claude')
  const plan = planHookSync(
    report,
    dispositions,
    report.entries.some((entry) => needsPlugin(entry, dispositions))
      ? await readGap(target)
      : undefined,
  )
  const read = await readSessionDefaults(target, toolkitRoot)
  if (read.kind === 'refused') {
    return {
      ...holdDeletes(plan),
      settings: { state: 'unreadable', reason: read.reason },
    }
  }
  if (read.kind === 'absent') return { ...plan, settings: { state: 'absent' } }

  const scripts = (action: HookWrite['action']): Set<string> =>
    new Set(
      plan.writes
        .filter((write) => write.action === action)
        .map((write) => basename(write.rel)),
    )
  const adding = scripts('add')
  const held = holdsHookScript(target)
  const merged = mergeHookGroups(
    read.source,
    read.indent,
    await readSeededHooks(toolkitRoot),
    (script) => adding.has(script) || held(script),
    scripts('delete'),
  )
  return {
    ...plan,
    settings: {
      state: 'read',
      path: read.path,
      ...merged,
      changed: merged.text !== read.source,
    },
  }
}

/** Keeps each script the plan would delete, for a settings file whose entries running it cannot be cut. */
function holdDeletes(plan: HookSyncPlan): HookSyncPlan {
  const deletes = plan.writes.filter((write) => write.action === 'delete')
  return {
    ...plan,
    writes: plan.writes.filter((write) => write.action !== 'delete'),
    held: [
      ...plan.held,
      ...deletes.map(({ rel }) => ({ rel, state: 'waiting' as const })),
    ],
  }
}

/**
 * Cuts the deleted scripts' entries first and plans the wiring against what is left, so a seeded entry
 * never lands in a group the cut then removes.
 */
function mergeHookGroups(
  source: string,
  indent: string,
  seeded: Record<string, unknown>,
  holds: (script: string) => boolean,
  deleted: ReadonlySet<string>,
): Pick<
  Extract<HookSettings, { state: 'read' }>,
  'text' | 'removed' | 'wired'
> {
  // An empty file reads as `{}`, so the edits start from one in the file's own line ending.
  const start =
    source.trim() === ''
      ? `{}${source.includes('\r\n') ? '\r\n' : '\n'}`
      : source
  const removal = planHookRemoval(hooksOf(start), deleted)
  const cut = applySettingsEdits(start, removal.edits, indent)
  const wiring = planHookWiring(hooksOf(cut), seeded, holds)
  const edits = wiring.events.flatMap((event) => event.edits)
  return {
    text:
      removal.edits.length + edits.length === 0
        ? source
        : applySettingsEdits(cut, edits, indent),
    removed: removal.removed,
    wired: wiring.unwired,
  }
}

function hooksOf(source: string): unknown {
  const parsed: unknown = JSON.parse(source)
  return typeof parsed === 'object' && parsed !== null && 'hooks' in parsed
    ? parsed.hooks
    : undefined
}

/** Writes the scripts, then the settings merge, so no entry runs a script that is not there yet. */
export async function applyHookSync(
  toolkitRoot: string,
  target: string,
  sync: HookSync,
): Promise<void> {
  await applyHookWrites(toolkitRoot, target, sync.writes)
  if (sync.settings.state === 'read' && sync.settings.changed) {
    await writeSettings(sync.settings.path, sync.settings.text)
  }
}

/** A hook a disposition can name: shipped, with its seed's hash, or retired, with none. */
export interface ResolvedHook {
  readonly rel: string
  readonly hash?: string
}

/**
 * Resolves a target-relative path, or a check's bare name, to a seeded hook the toolkit ships or retired,
 * or `undefined` for anything else, since a disposition on a file the sync never writes would record nothing.
 */
export function resolveHook(
  toolkitRoot: string,
  input: string,
  retired: readonly string[],
): ResolvedHook | undefined {
  const rel = normalizeGoldenPath(
    /^[\w-]+$/.test(input) ? `${HOOKS_PREFIX}${input}.sh` : input,
  )
  if (rel === undefined || !rel.startsWith(HOOKS_PREFIX)) return undefined
  const name = rel.slice(HOOKS_PREFIX.length)
  if (name === '' || name.includes(posix.sep)) return undefined

  const src = join(toolkitRoot, SEEDS_DIR, rel)
  if (existsSync(src)) return { rel, hash: hashFile(src) }
  return retired.includes(name) ? { rel } : undefined
}

/**
 * Records a decline or a customization. Either keeps the sync off the hook for good, and a held one is
 * refused rather than overwritten, so a change of mind is a deliberate edit of the record.
 */
export function transitionHook(
  action: 'decline' | 'customize',
  dispositions: DomainDispositions,
  hook: ResolvedHook | undefined,
  present: boolean,
  reason?: string,
): Transition {
  if (hook === undefined) {
    return {
      ok: false,
      reason: 'not-hook',
      message:
        'No canon check or hook goes by that name. Pass a check such as `scratch-guard`, or a hook as `.claude/hooks/<script>`.',
    }
  }
  const { rel, hash } = hook
  const held = dispositions[rel]
  if (held !== undefined) {
    return {
      ok: false,
      reason: 'already-held',
      message: `${rel} is already ${held.disposition}. Remove its entry from domains.claude.dispositions in canon/config/config.json to change it.`,
    }
  }
  if (action === 'decline') {
    return {
      ok: true,
      dispositions: {
        ...dispositions,
        [rel]: {
          disposition: 'declined',
          ...(reason === undefined ? {} : { reason }),
        },
      },
    }
  }
  if (!present) {
    return {
      ok: false,
      reason: 'missing-file',
      message: `${rel} is not in the target, so there is no copy to keep. Decline it instead.`,
    }
  }
  return {
    ok: true,
    dispositions: {
      ...dispositions,
      [rel]: {
        disposition: 'customized',
        ...(hash === undefined ? {} : { base: hash }),
      },
    },
  }
}
