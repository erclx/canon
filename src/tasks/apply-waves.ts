import {
  type EvenSplit,
  type LeftRow,
  readWaveNumber,
} from '@/tasks/even-waves'
import { PLANNED_WAITING } from '@/tasks/board'
import { isOperatorHeld } from '@/tasks/validate'
import { linkedTask } from '@/tasks/validate/read-board'

/** One Up next row as the split is written onto it. */
export interface NoteRow {
  readonly stem: string
  /** The `Waiting on` cell as the board holds it. */
  readonly waiting: string
  /** Tasks the cell waits on that have merged. */
  readonly settled: readonly string[]
  /** Tasks the cell waits on that read as neither merged nor open. */
  readonly unconfirmed: readonly string[]
  readonly cut: Cut
}

/** A cell's text past its wave marker, and the settled tasks no longer in it. */
export interface Cut {
  readonly reason: string
  readonly removed: readonly string[]
}

export interface NoteChange {
  readonly stem: string
  readonly old: string
  readonly new: string
}

/** A row whose whole note stayed as it was, and why. */
export interface LeftNote {
  readonly stem: string
  readonly reason: LeftRow['reason'] | 'search-stopped'
}

/** A wait that stayed on a note: no merge confirms it, or its wording has no safe cut. */
export interface KeptWait {
  readonly stem: string
  readonly task: string
  readonly reason: 'unconfirmed' | 'wording'
}

export interface SplitNotes {
  /** The number the split's first wave takes. */
  readonly start: number
  readonly changed: readonly NoteChange[]
  readonly left: readonly LeftNote[]
  readonly kept: readonly KeptWait[]
}

/** The wave marker a cell opens with, taken loosely so a new number never lands beside an old one. */
const WAVE_MARKER = /^\s*Wave \d+(?:[.,:;](?:\s+|$)|\s*$)/i

const CITED = String.raw`(?:\[[^\]]*\]\([^)]*\)|\bv\d+\.\d+(?:-[\w-]+)?)`
const JOINED = String.raw`(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)`
const LISTED = String.raw`${CITED}(?:${JOINED}${CITED})*`

/** A wait that can be cut whole: a waiting verb, its tasks, and the end of the clause. */
const WAIT = new RegExp(
  String.raw`(?<open>^|[,;.]\s+|\s+)` +
    String.raw`(?<verb>(?:(?:launch(?:es)?|builds?|starts?|runs?)\s+)?(?:after|behind|waits?\s+(?:on|for)|waiting\s+on|depends\s+on|blocked\s+(?:by|on)|needs|once|until)\s+)` +
    String.raw`(?<tasks>${LISTED})` +
    String.raw`(?<tail>(?:\s+(?:has|have))?\s+(?:merges?|merged|merging|lands?|landed))?` +
    String.raw`(?=[,;.](?:\s|$)|\s*$)`,
  'gi',
)

/** A note that is nothing but a list of tasks. */
const BARE = new RegExp(String.raw`^(?<tasks>${LISTED})\.?\s*$`, 'i')

/** The settled task a citation names, by its link or by its label. */
function settledBy(
  citation: string,
  settled: readonly string[],
): string | undefined {
  const link = /\]\(([^)]+)\)/.exec(citation)
  if (link) {
    const cited = linkedTask(link[1].trim())
    return settled.find((stem) => stem === cited)
  }

  const label = /^v\d+\.\d+/i.exec(citation)?.[0]
  return settled.find((stem) => label && stem.startsWith(`${label}-`))
}

function listTasks(tasks: readonly string[]): string {
  if (tasks.length < 3) return tasks.join(' and ')
  return `${tasks.slice(0, -1).join(', ')}, and ${tasks.at(-1)}`
}

/** A word that ties what follows a wait to the wait, so cutting it would strand the rest. */
const TIED =
  /^[,;.]?\s*(?:and|or|but|nor|so|then|yet|plus|which|who|whose|that|because|since|while|where|when|unless|if|though|although)\b/i

/** Opens a sentence with a capital, sparing a task label, which the board reads in lowercase alone. */
function capitalized(text: string): string {
  if (/^v\d/.test(text)) return text
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Joins what surrounds a cut wait, `open` being the break that led into it. */
function closeGap(before: string, open: string, rest: string): string {
  const following = rest.replace(/^[,;.]\s*/, '')
  if (before === '') return capitalized(following)
  if (open.startsWith('.') && /^[,;]/.test(rest)) {
    return `${before}${open}${capitalized(following)}`
  }
  return `${before}${rest}`
}

/** Cuts the settled tasks out of a reason, a whole wait once none of its tasks is left. */
function clearSettled(reason: string, settled: readonly string[]): Cut {
  const wait = [
    ...reason.matchAll(WAIT),
    ...reason.matchAll(new RegExp(BARE, 'gi')),
  ]
  for (const match of wait) {
    const { open = '', verb = '', tasks = '', tail = '' } = match.groups ?? {}
    const before = reason.slice(0, match.index)
    // Cutting a wait out of the middle of a clause leaves a verb with no object, so only the operator's own phrase may lead in.
    const midClause = before !== '' && !/^[,;.]/.test(open)
    if (midClause && !isOperatorHeld(before.split(/[,;.]\s/).at(-1) ?? ''))
      continue

    const cited = tasks.match(new RegExp(CITED, 'gi')) ?? []
    const removed = cited.flatMap((task) => settledBy(task, settled) ?? [])
    if (removed.length === 0) continue

    const live = cited.filter((task) => !settledBy(task, settled))
    const rest = reason.slice(match.index + match[0].length)
    if (TIED.test(rest)) continue

    const next =
      live.length > 0
        ? `${before}${open}${verb}${listTasks(live)}${tail}${rest}`
        : closeGap(before, open, rest)
    const further = clearSettled(next, settled)
    return {
      reason: further.reason,
      removed: [...removed, ...further.removed],
    }
  }
  return { reason, removed: [] }
}

/** Cuts the settled tasks out of a `Waiting on` cell, whose wave marker goes with them. */
export function cutSettled(waiting: string, settled: readonly string[]): Cut {
  return clearSettled(waiting.replace(WAVE_MARKER, ''), settled)
}

/**
 * Renders each row's note under a split, changing its wave number and settled
 * waits alone. A row left out keeps its note, as every row does when the search
 * was cut short. The first wave takes `first`, else the board's lowest number.
 */
export function splitNotes(
  rows: readonly NoteRow[],
  split: EvenSplit,
  first?: number,
): SplitNotes {
  const numbers = rows.flatMap((row) => readWaveNumber(row.waiting) ?? [])
  const start = first ?? (numbers.length > 0 ? Math.min(...numbers) : 1)
  if (split.stopped) {
    const left = rows.map(({ stem }): LeftNote => ({
      stem,
      reason: 'search-stopped',
    }))
    return { start, changed: [], left, kept: [] }
  }

  const waves = new Map(
    split.waves.flatMap(({ wave, rows: members }) =>
      members.map(({ stem }) => [stem, wave + start - 1] as const),
    ),
  )
  const changed: NoteChange[] = []
  const kept: KeptWait[] = []

  for (const { stem, waiting, settled, unconfirmed, cut } of rows) {
    const wave = waves.get(stem)
    if (wave === undefined) continue

    const { reason, removed } = cut
    kept.push(
      ...unconfirmed.map((task) => ({
        stem,
        task,
        reason: 'unconfirmed' as const,
      })),
      ...settled
        .filter((task) => !removed.includes(task))
        .map((task) => ({ stem, task, reason: 'wording' as const })),
    )
    if (removed.length === 0 && readWaveNumber(waiting) === wave) continue
    changed.push({
      stem,
      old: waiting,
      new: `Wave ${wave}. ${reason.trim() || PLANNED_WAITING}`,
    })
  }

  return { start, changed, left: split.left, kept }
}
