import { existsSync } from 'node:fs'
import { readSettings } from '@/claude/settings'
import { MERGE_VERB, settingsPath } from '@/migrate/session-defaults'

/** The settings lists a permission entry can sit in, in the order a report names them. */
const LISTS = ['allow', 'ask', 'deny'] as const

export type PermissionList = (typeof LISTS)[number]

interface RetiredPermission {
  readonly list: PermissionList
  readonly entry: string
  /** What the project gains or gives up by removing it, as a sentence. */
  readonly effect: string
}

export interface LeftoverPermission {
  readonly list: PermissionList
  readonly entry: string
  /** The hand edit that takes it out, saying what that changes. */
  readonly removal: string
}

/**
 * Permission entries `settings.json` still holds that the toolkit once wrote and has since dropped.
 * `unreadable` carries a `reason` and no entries, which says nothing was looked at rather than clean.
 */
export interface PermissionsReport {
  readonly state: 'read' | 'absent' | 'unreadable' | 'skipped'
  readonly leftovers: readonly LeftoverPermission[]
  readonly reason?: string
}

export const RETIRED_MERGE_ASK: RetiredPermission = {
  list: 'ask',
  entry: MERGE_VERB,
  effect:
    'While it stays, every `canon pr merge` prompts in every permission mode but dontAsk, which denies it. Removing it lets a merge the operator named run.',
}

export const RETIRED_MERGE_DENY: RetiredPermission = {
  list: 'deny',
  entry: MERGE_VERB,
  effect:
    "While it stays, the orchestrator cannot run `canon pr merge` even on the operator's word. Removing it lets a merge the operator named run.",
}

function checkAllow(script: string): RetiredPermission {
  return {
    list: 'allow',
    entry: `Bash(bun run ${script})`,
    effect: `Removing it makes \`bun run ${script}\` prompt unless the user settings allow it, which \`canon claude setup\` writes.`,
  }
}

function envDeny(entry: string, files: string): RetiredPermission {
  return {
    list: 'deny',
    entry,
    effect: `It guards secrets: removing it lets Claude read ${files} unless the user settings deny it, which \`canon claude setup\` writes on one machine only.`,
  }
}

/** Every entry a shipped settings seed carried and today's does not, each in the list it was dropped from. */
export const RETIRED_PERMISSIONS: readonly RetiredPermission[] = [
  checkAllow('check:spell'),
  checkAllow('check:format'),
  checkAllow('check:shell'),
  RETIRED_MERGE_ASK,
  RETIRED_MERGE_DENY,
  envDeny('Read(.env.local)', '`.env.local`'),
  envDeny('Read(./.env.local)', '`.env.local`'),
  envDeny('Read(.env.*)', 'every `.env.*` file'),
  envDeny('Read(./.env.*)', 'every `.env.*` file'),
]

/** Never calls the entry wrong, since a project may have typed the same one on purpose. */
export function permissionRemoval(retired: RetiredPermission): string {
  return `The toolkit once wrote \`${retired.entry}\` to permissions.${retired.list} and no longer does. Remove it from .claude/settings.json by hand if the project does not want it. ${retired.effect}`
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads a settings `permissions` value, matching an entry only in the list the toolkit wrote it to. */
export function findRetiredPermissions(
  permissions: Readonly<Record<string, unknown>>,
): LeftoverPermission[] {
  return RETIRED_PERMISSIONS.filter(({ list, entry }) => {
    const held = permissions[list]
    return Array.isArray(held) && held.includes(entry)
  }).map((retired) => ({
    list: retired.list,
    entry: retired.entry,
    removal: permissionRemoval(retired),
  }))
}

function unreadable(reason: string): PermissionsReport {
  return { state: 'unreadable', leftovers: [], reason }
}

/** Reads the target's committed settings alone, since `settings.local.json` is gitignored and never seeded. */
export async function buildPermissionsReport(
  toolkitRoot: string,
  target: string,
): Promise<PermissionsReport> {
  if (target === toolkitRoot) return { state: 'skipped', leftovers: [] }

  const path = settingsPath(target)
  if (!existsSync(path)) return { state: 'absent', leftovers: [] }

  let permissions: unknown
  try {
    permissions = (await readSettings(path)).value.permissions ?? {}
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : String(error))
  }

  if (!isObject(permissions)) {
    return unreadable(`${path}: permissions is not an object`)
  }
  const lists: Record<string, unknown> = permissions
  const malformed = LISTS.find(
    (list) => lists[list] !== undefined && !Array.isArray(lists[list]),
  )
  if (malformed !== undefined) {
    return unreadable(`${path}: permissions.${malformed} is not a list`)
  }
  return { state: 'read', leftovers: findRetiredPermissions(lists) }
}
