import { existsSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isReservedStem, tasksDir } from '@/tasks/archive'
import {
  BUILDING_PREFIX,
  GROUP_COLUMNS,
  PLANNING,
  readLaunch,
  RETIRED_COLUMNS,
} from '@/tasks/board'
import {
  BOARD_GROUPS,
  type BoardGroup,
  type Finding,
  type BacklogRow,
  type BoardRow,
  ORDINAL_WORDS,
  type OrdinalWord,
} from '@/tasks/validate/types'
import {
  readWaveSection,
  restoreMarker,
  type SectionWave,
} from '@/tasks/wave-headings'

export const ORDERING_FILE = 'priority.md'
const BACKLOG_FILE = 'backlog.md'

/** The opening `touchesCell` writes, as in `12 files under` or a bare `2 files`. */
const DERIVED_COUNT = /^\d+ files?(?: under |$)/

/** The count `touchesCell` links when a row has one live plan. */
const LINKED_COUNT = /^\[(\d+ files?)\]\([^)]*\)/

/** The plans `touchesCell` names after the count when a row has several. */
const NAMED_PLANS = / in \[[^\]]*\]\([^)]*\)(?:, \[[^\]]*\]\([^)]*\))*$/

/**
 * Headings a board written before a rename still carries, read as the group
 * they became. No verb writes one, so the first board write migrates the file.
 */
export const RETIRED_HEADINGS: Readonly<Record<string, BoardGroup>> = {
  'Run now': 'In flight',
}

/**
 * The value a `group` or `from` field carries in a JSON record. Scripts parse
 * those values, so the group renamed `In flight` still reports as `Run now`.
 */
export function groupToken(group: BoardGroup): string {
  return group === 'In flight' ? 'Run now' : group
}

/** A `JSON.stringify` replacer writing every `group` and `from` field through `groupToken`. */
export function groupTokens(key: string, value: unknown): unknown {
  return (key === 'group' || key === 'from') && value === 'In flight'
    ? groupToken(value)
    : value
}

/** The group a `##` heading names under either spelling, undefined for any other section. */
export function groupOfHeading(heading: string): BoardGroup | undefined {
  if ((BOARD_GROUPS as readonly string[]).includes(heading)) {
    return heading as BoardGroup
  }
  return RETIRED_HEADINGS[heading]
}

export function orderingPath(root: string): string {
  return join(tasksDir(root), ORDERING_FILE)
}

/** The list a board kept its parked tasks in before each one had a file in the backlog folder. */
export function backlogPath(root: string): string {
  return join(tasksDir(root), BACKLOG_FILE)
}

/**
 * Every link target in a cell, in order. `linkTarget` reads only the first,
 * which is what the single-link `Task` and `Plan` columns need; `citedStem`
 * walks the rest to find a blocker cell's bare sibling pointer.
 */
export function linkTargets(cell: string): string[] {
  return [...cell.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map((match) =>
    match[1].trim(),
  )
}

/**
 * Pulls the target out of a markdown link, which is how both the `Task` and the
 * `Plan` column spell their pointer. A cell carrying prose instead of a link
 * yields nothing, and that absence is the finding rather than a parse failure.
 */
function linkTarget(cell: string): string | undefined {
  return linkTargets(cell)[0]
}

function linkText(cell: string): string {
  const match = /\[([^\]]*)\]\([^)]+\)/.exec(cell)
  return (match ? match[1] : cell).trim()
}

/** The live task a board link names, loose beside `priority.md` or parked in the backlog folder. */
export function linkedTask(target: string): string | undefined {
  return /^(?:backlog\/)?([^/#]+)\.md(?:#.*)?$/.exec(target)?.[1]
}

export function stemOf(target: string): string | undefined {
  const name = target.split('/').pop()
  if (!name || !name.endsWith('.md')) return undefined
  return name.slice(0, -'.md'.length)
}

/**
 * A derived `Touches` cell without its phase word or plan links, as every board
 * spelled it before either, so each form compares on count and folders.
 */
export function unlinkedTouches(cell: string): string {
  const trimmed = cell.trim()
  if (trimmed === PLANNING) return ''

  const counted = trimmed.startsWith(BUILDING_PREFIX)
    ? trimmed.slice(BUILDING_PREFIX.length)
    : trimmed
  return counted.replace(LINKED_COUNT, '$1').replace(NAMED_PLANS, '')
}

/**
 * Reads the file set out of a `Touches` cell written as prose: the backticked
 * spans minus skills and commands, an extension opening with a letter to tell
 * `commands.md` from a version. A cell a verb derived yields nothing.
 */
export function readPaths(cell: string): string[] {
  if (DERIVED_COUNT.test(unlinkedTouches(cell))) return []

  const spans = cell.match(/`[^`]+`/g) ?? []
  const paths = spans
    .map((span) => span.slice(1, -1).trim())
    .filter(
      (span) => span.includes('/') || /\.[A-Za-z][A-Za-z0-9]*$/.test(span),
    )
    .map((span) => span.replace(/^\.\//, '').replace(/\/+$/, ''))

  return [...new Set(paths)]
}

/**
 * Two paths touch the same work when they are equal or one contains the other.
 * A row naming a directory and a row naming a file inside it collide, which a
 * set intersection on the written strings alone would miss.
 */
export function sharesPath(left: string, right: string): boolean {
  return (
    left === right ||
    left.startsWith(`${right}/`) ||
    right.startsWith(`${left}/`)
  )
}

/**
 * Whether a `Touches` path names a directory. The tree answers for a path that
 * resolves, and the name decides for one the row has yet to create, where a span
 * surviving `readPaths` with no extension was let through by a slash.
 */
export function isFolder(path: string, root: string): boolean {
  const target = resolve(root, path)
  if (existsSync(target)) return statSync(target).isDirectory()

  return !/\.[A-Za-z][A-Za-z0-9]*$/.test(path)
}

function splitCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())
}

function isSeparator(cells: readonly string[]): boolean {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function columnIndex(header: readonly string[], name: string): number {
  return header.findIndex((cell) => cell.toLowerCase() === name)
}

/**
 * Whether a header is the set of columns its group owns now or owned before,
 * in any order, since the reader resolves every column by name.
 */
function ownsColumns(group: BoardGroup, header: readonly string[]): boolean {
  const named = header.map((cell) => cell.toLowerCase())

  return [GROUP_COLUMNS[group], RETIRED_COLUMNS[group]].some((columns) => {
    const owned = columns.map((column) => column.toLowerCase())
    return (
      named.length === owned.length &&
      owned.every((column) => named.includes(column))
    )
  })
}

const ORDINAL_HERE = new RegExp(
  `\\b(${ORDINAL_WORDS.join('|')})\\s+here\\b`,
  'i',
)
const LAST_AT_END = /\blast\.?\s*$/i

/**
 * Reads the ordinal phrase a `Waiting on` cell states about its own position.
 * `<ordinal> here` is found anywhere, but a bare `last` counts only at the end
 * of the cell, since the word is common in prose. A cell with neither is unordered.
 */
function readOrdinal(cell: string): OrdinalWord | 'last' | undefined {
  const here = ORDINAL_HERE.exec(cell)
  if (here?.[1]) return here[1].toLowerCase() as OrdinalWord

  return LAST_AT_END.test(cell) ? 'last' : undefined
}

/** The verbs that rank a row, as words, so the finding can print the list the pattern is built from. */
const RANK_VERB_WORDS = [
  'leads',
  'heads',
  'opens',
  'closes',
  'trails',
  'precedes',
  'follows',
  'outranks',
  'sits under',
  'sits above',
  'sits below',
  'ranked ahead of',
  'ranked above',
  'ranked below',
] as const

export const RANK_VERB = new RegExp(
  `\\b(?:${RANK_VERB_WORDS.map((verb) => verb.replaceAll(' ', '\\s+')).join('|')})\\b`,
  'i',
)

/** A phase label, the group a row opens or closes, or the sibling rows it is ranked among, each as the finding names it. */
const RANK_OBJECT_FORMS = [
  { named: 'a phase label such as v1.0', pattern: 'v\\d+\\.\\d+' },
  { named: 'the word group', pattern: 'groups?' },
  { named: 'the word row', pattern: 'rows?' },
] as const

const RANK_OBJECT = new RegExp(
  RANK_OBJECT_FORMS.map(({ pattern }) => `\\b${pattern}\\b`).join('|'),
  'i',
)

/** A list as prose, with `or` ahead of its last item. */
function oneOf(items: readonly string[]): string {
  return `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`
}

/** What clears a `row-unranked` finding, printed from the lists the check tests against. */
export const RANK_WORDING = `Its Waiting on cell clears this with one clause holding one of ${oneOf(RANK_VERB_WORDS)}, and one of ${oneOf(RANK_OBJECT_FORMS.map(({ named }) => named))}.`

/**
 * A clause boundary: the three punctuation marks that end one plus the two
 * conjunctions live cells use to hang a reason off a position claim. The marks
 * are bounded away from digits so `v80.4` stays one token.
 */
const CLAUSE_BREAK = /(?<!\d)[.;,](?!\d)|\band\b|\bbecause\b/i

/**
 * Whether a `Waiting on` cell ranks its row against something rather than
 * arguing it matters. The test is a closed verb vocabulary in one clause with a
 * positional object, and unusual phrasing reads as unranked, the safe direction.
 */
function readRank(cell: string): boolean {
  return cell
    .split(CLAUSE_BREAK)
    .some((clause) => RANK_VERB.test(clause) && RANK_OBJECT.test(clause))
}

/** Whether a `Waiting on` cell states its row's position, by naming what it ranks against or by an ordinal. */
export function statesRank(cell: string): boolean {
  return readOrdinal(cell) !== undefined || readRank(cell)
}

function isRowLine(line: string): boolean {
  return line.trimStart().startsWith('|')
}

/**
 * Whether a header candidate genuinely opens a table, meaning the line right
 * behind it is a separator with the same cell count, since a row landing after
 * a closed table looks identical to a fresh header until this read.
 */
function opensTable(
  header: readonly string[],
  next: string | undefined,
): boolean {
  if (next === undefined || !isRowLine(next)) return false
  const cells = splitCells(next)
  return isSeparator(cells) && cells.length === header.length
}

/**
 * Parses the ordering file into rows keyed by readiness group, reading columns
 * from each table's own header rather than by position. A blank or prose line
 * closes a table, so a row stranded behind it is checked as a candidate header.
 */
export function readBoard(text: string): {
  readonly rows: readonly BoardRow[]
  readonly groups: readonly BoardGroup[]
  readonly findings: readonly Finding[]
} {
  const rows: BoardRow[] = []
  const groups: BoardGroup[] = []
  const findings: Finding[] = []

  const lines = text.split('\n')

  let group: BoardGroup | undefined
  let header: string[] | undefined
  let wave: SectionWave

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      group = groupOfHeading(heading[1])
      header = undefined
      wave = undefined
      if (group && groups.includes(group)) {
        findings.push({
          kind: 'group-doubled',
          group,
          subject: line.trim(),
          message: `opens ${group} a second time. Merge the two tables by hand, since a board verb refuses to pick which one holds the group.`,
        })
      }
      if (group && !groups.includes(group)) groups.push(group)
      continue
    }

    if (!group) continue

    if (!isRowLine(line)) {
      const opened = group === 'Up next' ? readWaveSection(line) : undefined
      if (opened) wave = opened.wave
      header = undefined
      continue
    }

    const cells = splitCells(line)
    if (isSeparator(cells)) continue

    if (!header) {
      if (!opensTable(cells, lines[i + 1])) {
        findings.push({
          kind: 'row-untabled',
          group,
          subject: line.trim(),
          message:
            'sits outside a table. The table above it already closed at the line before it.',
        })
        continue
      }

      header = cells
      if (!ownsColumns(group, cells)) {
        findings.push({
          kind: 'columns-mismatched',
          group,
          subject: line.trim(),
          message: `is not the ${GROUP_COLUMNS[group].join(', ')} header ${group} owns.`,
        })
      }
      continue
    }

    if (cells.length !== header.length) {
      findings.push({
        kind: 'row-misshapen',
        group,
        subject: line.trim(),
        message: `carries ${cells.length} cell(s) against the ${header.length}-cell header above it.`,
      })
      continue
    }

    const taskAt = columnIndex(header, 'task')
    const planAt = columnIndex(header, 'plan')
    const touchesAt = columnIndex(header, 'touches')
    const waitingAt = columnIndex(header, 'waiting on')
    const launchAt = columnIndex(header, 'launch')

    const task = taskAt >= 0 ? (cells[taskAt] ?? '') : ''
    const target = linkTarget(task)
    const plan = planAt >= 0 ? linkTarget(cells[planAt] ?? '') : undefined
    const waiting =
      waitingAt >= 0 ? restoreMarker(wave, cells[waitingAt] ?? '') : undefined
    const launch = launchAt >= 0 ? (cells[launchAt] ?? '') : undefined

    if (launch && readLaunch(launch) === undefined) {
      findings.push({
        kind: 'launch-misshapen',
        group,
        subject: line.trim(),
        message: `carries the Launch cell "${launch}", which does not read as a role, model, effort, and route. Every board verb refuses the board until the cell is fixed or emptied by hand.`,
      })
    }

    rows.push({
      group,
      label: linkText(task) || task,
      stem: target ? stemOf(target) : undefined,
      plan,
      hasPlanCell: planAt >= 0,
      touches: touchesAt >= 0 ? readPaths(cells[touchesAt] ?? '') : undefined,
      touchesText: touchesAt >= 0 ? (cells[touchesAt] ?? '') : undefined,
      waiting,
      ordinal: waiting ? readOrdinal(waiting) : undefined,
      ranked: waiting ? readRank(waiting) : false,
      launch,
      cells,
    })
  }

  return { rows, groups, findings }
}

/**
 * Parses the backlog into one row per bullet carrying a link. It is a flat list,
 * so a bullet holding prose instead of a pointer is skipped, which keeps the
 * intro out of the findings, and `checkMapping` reports a stem no line reaches.
 */
export function readBacklog(text: string): readonly BacklogRow[] {
  const rows: BacklogRow[] = []

  for (const line of text.split('\n')) {
    if (!/^\s*[-*]\s/.test(line)) continue

    const target = linkTarget(line)
    if (!target) continue

    // A pointer carrying a directory names something other than a sibling task, as `citedStem` reads it.
    const path = target.split('#')[0] ?? ''
    if (path.includes('/')) continue

    const stem = stemOf(path)
    if (stem && isReservedStem(stem)) continue

    rows.push({ label: linkText(line) || line.trim(), stem })
  }

  return rows
}

/** The lines of an old board's `backlog.md`, empty once the board has moved to the folder. */
export async function readBacklogLines(
  root: string,
): Promise<readonly BacklogRow[]> {
  const path = backlogPath(root)
  return existsSync(path) ? readBacklog(await readFile(path, 'utf8')) : []
}

export async function listTaskStems(dir: string): Promise<string[]> {
  const entries = await readdir(dir)

  return entries
    .filter((entry) => entry.endsWith('.md'))
    .map((entry) => entry.slice(0, -'.md'.length))
    .filter((stem) => !isReservedStem(stem))
    .sort()
}
