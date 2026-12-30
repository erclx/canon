import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { PromptRole } from '@/dispatch/prompts'

export interface LinesRefused {
  readonly ok: false
  /** `malformed-launch` is a hand edit the reader cannot place in the list. */
  readonly reason: 'bad-input' | 'malformed-launch'
  readonly message: string
}

export interface LinesListed {
  readonly ok: true
  readonly path: string
  readonly role: PromptRole
  readonly lines: readonly string[]
}

export type LinesOutcome = LinesListed | LinesRefused

/** The lines each role's prompt ends with, in file order. */
export type SavedLines = Readonly<Record<PromptRole, readonly string[]>>

/** How `launch.md` names each role, which the operator reads and edits. */
const LAUNCH_NAMES: Record<PromptRole, string> = {
  worker: 'Builders',
  planner: 'Planner',
  reviewer: 'Code reviewer',
  'ui-reviewer': 'UI reviewer',
  judge: 'Judge',
  fixer: 'Review fixer',
}
const ROLES = Object.keys(LAUNCH_NAMES) as PromptRole[]

/** One heading of `launch.md`, its marks and its title. */
export const HEADING = /^(#{1,6})(?!#)\s*(.+?)[\s:]*#*$/
const LIST_TITLE = 'in every prompt'
const STRAY_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
/** What an item outside the list may say, which is where a role runs. */
const ROUTE = /^[^:]+:\**\s*(?:by hand|background)\b/i
const ITEM = /^(?:[-*+]|\d+[.)])(?:\s+(.*))?$/
const NAMED_ITEM = /^(\*\*)?([^:*]+)(?::\1|\1:)(?:\s+(.*))?$/

export function launchPath(root: string): string {
  return join(root, '.canon', 'dispatch', 'launch.md')
}

function isRole(value: string): value is PromptRole {
  return Object.hasOwn(LAUNCH_NAMES, value)
}

/** Splits a role name off an item, which reaches every role without one. */
function readItem(item: string): { roles: PromptRole[]; text: string } {
  const named = NAMED_ITEM.exec(item)
  const name = named?.[2].trim().toLowerCase()
  const role = ROLES.find((r) => LAUNCH_NAMES[r].toLowerCase() === name)

  return role === undefined
    ? { roles: ROLES, text: item }
    : { roles: [role], text: named?.[3] ?? '' }
}

export function refuseLine(
  path: string,
  index: number,
  line: string,
  problem: string,
): LinesRefused {
  return {
    ok: false,
    reason: 'malformed-launch',
    message: `Line ${index + 1} of ${path} reads "${line}" ${problem}`,
  }
}

/**
 * Reads the list under `## In every prompt`. Other text there is refused by
 * line number, and so is a list item elsewhere that states no route, since a
 * slip in the heading would otherwise drop every wish unnoticed.
 */
function parseLaunch(text: string, path: string): SavedLines | LinesRefused {
  const saved: Record<PromptRole, string[]> = {
    worker: [],
    planner: [],
    reviewer: [],
    'ui-reviewer': [],
    judge: [],
    fixer: [],
  }
  let listDepth = 0

  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trimEnd()
    const heading = HEADING.exec(line)
    if (heading && (listDepth === 0 || heading[1].length <= listDepth)) {
      const isList = heading[2].toLowerCase() === LIST_TITLE
      listDepth = isList ? heading[1].length : 0
      continue
    }
    if (line === '') continue
    if (listDepth === 0) {
      const stray = STRAY_ITEM.exec(line)
      if (stray === null || ROUTE.test(stray[1])) continue
      return refuseLine(
        path,
        index,
        line,
        'outside the "## In every prompt" list, and says neither "by hand" nor "background" for a role. Move it under that heading, or fix the heading above it.',
      )
    }

    const item = ITEM.exec(line)
    const { roles, text: wish } = readItem(item?.[1] ?? '')
    const isBareBullet = item !== null && item[1] === undefined
    if (isBareBullet) continue
    if (item === null || wish === '' || /```|~~~/.test(wish)) {
      return refuseLine(
        path,
        index,
        line,
        'where one list item of plain text belongs. Write each wish on one line opening on "- ".',
      )
    }
    for (const role of roles) {
      if (!saved[role].includes(wish)) saved[role].push(wish)
    }
  }

  return saved
}

/** Reads every role's saved lines, all empty when the file is missing. */
export async function readSavedLines(
  root: string,
): Promise<SavedLines | LinesRefused> {
  const path = launchPath(root)
  const text = existsSync(path) ? await readFile(path, 'utf8') : ''

  return parseLaunch(text, relative(root, path))
}

export async function listSavedLines(
  root: string,
  role: string,
): Promise<LinesOutcome> {
  if (!isRole(role)) {
    return {
      ok: false,
      reason: 'bad-input',
      message: `--role takes ${ROLES.join(', ')}, not ${role}.`,
    }
  }
  const saved = await readSavedLines(root)
  if ('ok' in saved) return saved

  return {
    ok: true,
    path: relative(root, launchPath(root)),
    role,
    lines: saved[role],
  }
}
