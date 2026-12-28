import { covers } from '@/tasks/reach'

/**
 * How many placements one search may try. Splitting a board is exponential in
 * the worst case, and the board's write hook runs this on every edit.
 */
const TRIES = 200_000

/** One Up next row as the split reads it, held or not. */
export interface QueuedRow {
  readonly stem: string
  /** The `Waiting on` cell, which opens with the row's wave number. */
  readonly waiting: string
  /** Live tasks the cell waits on, on this board or off it. */
  readonly after: readonly string[]
  /** Whether the row's task links a live plan, without which it declares no path. */
  readonly planned: boolean
  readonly files: readonly string[]
  readonly folders: readonly string[]
}

export interface SplitRow {
  readonly stem: string
  readonly after: readonly string[]
}

export interface SplitWave {
  /** The wave's place in the split, counted from 1 whatever number the board uses. */
  readonly wave: number
  readonly rows: readonly SplitRow[]
}

/** A wait or a set of shared files the split had to honor. */
export type SplitStop =
  | { readonly source: 'waiting'; readonly stem: string; readonly to: string }
  | {
      readonly source: 'shared'
      readonly stems: readonly [string, string]
      readonly paths: readonly string[]
    }

export interface LeftRow {
  readonly stem: string
  readonly reason: 'unplanned' | 'cyclic'
}

/** A folder one row declares over another row's paths, which keeps nothing apart. */
export interface FolderOverlap {
  readonly path: string
  readonly stems: readonly string[]
}

export interface EvenSplit {
  readonly waves: readonly SplitWave[]
  /** The count the caller or the board asked for, null when neither did. The waits, files, and `most` can need more. */
  readonly asked: number | null
  /** Whether the largest and smallest waves differ by at most one row. */
  readonly even: boolean
  /** Empty on an even split. Dropping every one of these would allow an even split. */
  readonly stops: readonly SplitStop[]
  readonly folders: readonly FolderOverlap[]
  readonly left: readonly LeftRow[]
  /** Whether a search reached its limit, so a better split or a stop may go unnamed. */
  readonly stopped: boolean
}

export interface SplitOptions {
  /** How many waves to use, defaulting to as many as the board numbers. */
  readonly waves?: number
  /** The most rows one wave may hold. The board's own count is dropped for the fewest waves that fit. */
  readonly most?: number
  /** Overridden by tests, which reach the limit on a small board. */
  readonly tries?: number
}

/** What the board's own wave numbers say beside the split, when that is worth saying. */
export interface Uneven {
  readonly reason: 'fairer-split' | 'partly-numbered' | 'search-stopped'
  readonly message: string
  /** Rows per wave as the board numbers them. */
  readonly sizes: readonly number[]
  /** Rows per wave in the fairer split, empty when none was found. */
  readonly fairer: readonly number[]
}

/**
 * Reads the wave number a `Waiting on` cell opens with, as `Wave <n>.`. A number
 * anywhere else names some other wave, such as the release the row waits for.
 */
export function readWaveNumber(cell: string): number | undefined {
  const match = /^\s*Wave ([1-9]\d*)\.(?=\s|$)/.exec(cell)
  return match ? Number(match[1]) : undefined
}

/** One limit on the split between two rows, given by their place on the board. */
type Limit =
  | { readonly kind: 'after'; readonly row: number; readonly to: number }
  | {
      readonly kind: 'apart'
      readonly pair: readonly [number, number]
      readonly paths: readonly string[]
    }

/** The placements still allowed, shared by every search one split runs. */
interface Budget {
  left: number
}

interface Bounds {
  readonly count: number
  readonly smallest: number
  readonly largest: number
}

/** The wave of each row, by its place on the board and counted from 0. */
type Placement = readonly number[]

function sizesOf(placement: Placement): number[] {
  const sizes = Array<number>(Math.max(-1, ...placement) + 1).fill(0)
  for (const wave of placement) sizes[wave] += 1
  return sizes
}

function spread(sizes: readonly number[]): number {
  return sizes.length === 0 ? 0 : Math.max(...sizes) - Math.min(...sizes)
}

/** Rows in a wait cycle, or waiting on one, which are those no pass can settle. */
function cyclicStems(rows: readonly QueuedRow[]): Set<string> {
  const pending = new Map(rows.map((row) => [row.stem, row.after]))
  let settled: string[]
  do {
    settled = [...pending]
      .filter(([, after]) => !after.some((stem) => pending.has(stem)))
      .map(([stem]) => stem)
    for (const stem of settled) pending.delete(stem)
  } while (settled.length > 0)

  return new Set(pending.keys())
}

function limitsOf(rows: readonly QueuedRow[]): Limit[] {
  const limits: Limit[] = []

  rows.forEach((row, index) => {
    for (const stem of row.after) {
      const to = rows.findIndex((other) => other.stem === stem)
      if (to >= 0) limits.push({ kind: 'after', row: index, to })
    }
  })

  rows.forEach((row, index) => {
    rows.slice(0, index).forEach((other, earlier) => {
      const paths = other.files.filter((path) => row.files.includes(path))
      if (paths.length > 0) {
        limits.push({ kind: 'apart', pair: [earlier, index], paths })
      }
    })
  })

  return limits
}

function folderOverlaps(rows: readonly QueuedRow[]): FolderOverlap[] {
  const folders = [...new Set(rows.flatMap((row) => row.folders))].sort()

  return folders
    .map((path) => ({
      path,
      stems: rows
        .filter((row) =>
          [...row.files, ...row.folders].some((declared) =>
            covers(path, declared),
          ),
        )
        .map((row) => row.stem),
    }))
    .filter((overlap) => overlap.stems.length > 1)
}

/** The longest chain of waits on each side of every row, which bounds its wave. */
function depths(rows: number, limits: readonly Limit[]) {
  const before = Array<number>(rows).fill(0)
  const behind = Array<number>(rows).fill(0)
  for (let pass = 0; pass < rows; pass += 1) {
    for (const limit of limits) {
      if (limit.kind !== 'after') continue
      before[limit.row] = Math.max(before[limit.row], before[limit.to] + 1)
      behind[limit.to] = Math.max(behind[limit.to], behind[limit.row] + 1)
    }
  }
  return { before, behind }
}

function allows(
  limits: readonly Limit[],
  wave: readonly (number | undefined)[],
): boolean {
  return limits.every((limit) => {
    const [left, right] =
      limit.kind === 'after' ? [limit.to, limit.row] : limit.pair
    const first = wave[left]
    const second = wave[right]
    if (first === undefined || second === undefined) return true
    return limit.kind === 'after' ? first < second : first !== second
  })
}

/**
 * Searches for the placement inside `bounds` that moves the fewest rows out of
 * board order, filling the earliest waves first among equals. `first` settles
 * for any placement, for a caller asking only whether one exists.
 */
function search(
  rows: number,
  limits: readonly Limit[],
  { count, smallest, largest }: Bounds,
  budget: Budget,
  first = false,
): Placement | undefined {
  const { before, behind } = depths(rows, limits)
  const touching = Array.from({ length: rows }, (_, index) =>
    limits.filter((limit) =>
      limit.kind === 'after'
        ? limit.row === index || limit.to === index
        : limit.pair.includes(index),
    ),
  )
  const wave = Array<number | undefined>(rows).fill(undefined)
  const sizes = Array<number>(count).fill(0)
  let best: Placement | undefined
  let fewest = rows + 1

  // `kept[w]` is the most rows left in board order among those placed so far, ending at wave w or earlier.
  const visit = (index: number, kept: readonly number[]): void => {
    if (index === rows) {
      best = wave.map(Number)
      fewest = first ? 0 : rows - kept[count - 1]
      return
    }

    for (let to = before[index]; to < count - behind[index]; to += 1) {
      if (fewest === 0 || budget.left <= 0) return
      budget.left -= 1
      if (sizes[to] === largest) continue

      const longest = kept[to] + 1
      const next = kept.map((length, at) =>
        at < to ? length : Math.max(length, longest),
      )
      if (index + 1 - next[count - 1] >= fewest) continue

      wave[index] = to
      sizes[to] += 1
      const owed = sizes.reduce(
        (sum, size) => sum + Math.max(0, smallest - size),
        0,
      )
      if (owed <= rows - index - 1 && allows(touching[index], wave)) {
        visit(index + 1, next)
      }
      wave[index] = undefined
      sizes[to] -= 1
    }
  }

  visit(0, Array<number>(count).fill(0))
  return best
}

/** Places each row in the earliest wave with room that its limits allow, which is safe and seldom even. */
function earliest(
  rows: number,
  limits: readonly Limit[],
  most: number,
): Placement {
  const { before } = depths(rows, limits)
  const wave = Array<number | undefined>(rows).fill(undefined)
  const isFull = (to: number) => wave.filter((at) => at === to).length > most
  const order = before
    .map((depth, index) => ({ depth, index }))
    .sort((a, b) => a.depth - b.depth || a.index - b.index)

  for (const { index } of order) {
    let to = 0
    wave[index] = to
    while (isFull(to) || !allows(limits, wave)) {
      to += 1
      wave[index] = to
    }
  }

  return wave.map(Number)
}

/** Halves the largest wave until there are `count`, which keeps every limit a placement met. */
function stretch(placement: Placement, count: number): Placement {
  let wave = placement
  for (let sizes = sizesOf(wave); sizes.length < count;) {
    const target = sizes.indexOf(Math.max(...sizes))
    const stays = Math.ceil(sizes[target] / 2)
    let seen = 0
    wave = wave.map((at) => {
      if (at < target) return at
      if (at > target) return at + 1
      seen += 1
      return seen <= stays ? at : at + 1
    })
    sizes = sizesOf(wave)
  }
  return wave
}

/** The fewest waves from `wanted` up that the limits allow, with one placement that fits. */
function openWaves(
  rows: number,
  limits: readonly Limit[],
  wanted: number,
  most: number,
  budget: Budget,
): Placement {
  const safe = earliest(rows, limits, most)
  const enough = sizesOf(safe).length

  for (let count = wanted; count < enough; count += 1) {
    const bounds = { count, smallest: 1, largest: most }
    const found = search(rows, limits, bounds, budget, true)
    if (found) return found
    if (budget.left <= 0) break
  }

  return stretch(safe, Math.max(wanted, enough))
}

function evenest(
  rows: number,
  limits: readonly Limit[],
  start: Placement,
  most: number,
  budget: Budget,
): Placement {
  const count = sizesOf(start).length
  const limit = spread(sizesOf(start))

  for (let gap = rows % count === 0 ? 0 : 1; gap <= limit; gap += 1) {
    let best: { placement: Placement; moved: number } | undefined
    for (
      let smallest = Math.floor(rows / count);
      smallest >= 1;
      smallest -= 1
    ) {
      const largest = smallest + gap
      if (largest * count < rows) break
      if (largest > most) continue
      const bounds = { count, smallest, largest }
      const placement = search(rows, limits, bounds, budget)
      if (!placement) continue
      const moved = movedRows(placement)
      if (!best || moved < best.moved) best = { placement, moved }
    }
    if (best) return best.placement
    if (budget.left <= 0) return start
  }

  return start
}

/** How many rows sit outside the longest run that keeps board order. */
function movedRows(placement: Placement): number {
  const longest = placement.reduce<number[]>((runs, wave, index) => {
    const ahead = runs.filter((_, earlier) => placement[earlier] <= wave)
    runs[index] = Math.max(0, ...ahead) + 1
    return runs
  }, [])
  return placement.length - Math.max(0, ...longest)
}

/**
 * The limits an even split cannot hold beside the rest. Each limit is put back
 * in turn onto a board with none, and stays off when no even split survives it.
 * Undefined once the budget is spent, since a limit left untried is no cause.
 */
function stopping(
  rows: number,
  limits: readonly Limit[],
  count: number,
  budget: Budget,
): Limit[] | undefined {
  const bounds = {
    count,
    smallest: Math.floor(rows / count),
    largest: Math.ceil(rows / count),
  }
  const kept: Limit[] = []

  const stops = limits.filter((limit) => {
    if (search(rows, [...kept, limit], bounds, budget, true)) {
      kept.push(limit)
      return false
    }
    return true
  })
  return budget.left > 0 ? stops : undefined
}

function askedWaves(
  rows: readonly QueuedRow[],
  { waves, most }: SplitOptions,
): number | null {
  if (waves !== undefined) return waves
  if (most !== undefined) return null
  const numbers = new Set(
    rows.flatMap((row) => readWaveNumber(row.waiting) ?? []),
  )
  return numbers.size > 0 ? numbers.size : null
}

/** The evenest placement found, and whether the search ran to its end. */
function arrange(
  rows: readonly QueuedRow[],
  limits: readonly Limit[],
  asked: number | null,
  { most = rows.length, tries = TRIES }: SplitOptions,
): { readonly placement: Placement; readonly finished: boolean } {
  const budget: Budget = { left: tries }
  const fewest = Math.ceil(rows.length / most)
  const wanted = Math.max(Math.min(asked ?? 1, rows.length), fewest)
  const start = openWaves(rows.length, limits, wanted, most, budget)
  const placement = evenest(rows.length, limits, start, most, budget)
  return { placement, finished: budget.left > 0 }
}

/**
 * Suggests the evenest split of the planned rows. A row follows what it waits
 * on, two rows naming one file never share a wave, and no wave passes `most`,
 * so a limit can open more waves than were asked for. It launches nothing,
 * so a row held for the operator is counted and stays held.
 */
export function evenSplit(
  queued: readonly QueuedRow[],
  options: SplitOptions = {},
): EvenSplit {
  const cyclic = cyclicStems(queued.filter((row) => row.planned))
  const left = queued.flatMap((row): LeftRow[] => {
    if (!row.planned) return [{ stem: row.stem, reason: 'unplanned' }]
    return cyclic.has(row.stem) ? [{ stem: row.stem, reason: 'cyclic' }] : []
  })
  const rows = queued.filter((row) => row.planned && !cyclic.has(row.stem))
  const folders = folderOverlaps(rows)
  const asked = askedWaves(rows, options)

  if (rows.length === 0) {
    return {
      waves: [],
      asked,
      even: true,
      stops: [],
      folders,
      left,
      stopped: false,
    }
  }

  const limits = limitsOf(rows)
  const { placement, finished } = arrange(rows, limits, asked, options)
  const sizes = sizesOf(placement)
  const even = spread(sizes) <= 1
  // A search cut short proves nothing stops an even split, so it names nothing.
  const stops =
    even || !finished
      ? []
      : stopping(rows.length, limits, sizes.length, {
          left: options.tries ?? TRIES,
        })

  return {
    waves: sizes.map((_, wave) => ({
      wave: wave + 1,
      rows: rows
        .filter((_row, index) => placement[index] === wave)
        .map(({ stem, after }) => ({ stem, after })),
    })),
    asked,
    even,
    stops: (stops ?? []).map((limit) => describeLimit(limit, rows)),
    folders,
    left,
    stopped: !finished || stops === undefined,
  }
}

function describeLimit(limit: Limit, rows: readonly QueuedRow[]): SplitStop {
  if (limit.kind === 'after') {
    return {
      source: 'waiting',
      stem: rows[limit.row].stem,
      to: rows[limit.to].stem,
    }
  }
  const [left, right] = limit.pair
  return {
    source: 'shared',
    stems: [rows[left].stem, rows[right].stem],
    paths: limit.paths,
  }
}

/** Joins wave sizes for a message, as in `4, 5, and 1`. */
export function listSizes(sizes: readonly number[]): string {
  if (sizes.length < 3) return sizes.join(' and ')
  return `${sizes.slice(0, -1).join(', ')}, and ${sizes.at(-1)}`
}

/**
 * Compares the waves the board numbers with the evenest split, and returns
 * nothing when the board is fine. `inFlight` leaves out the lowest wave, whose
 * launched rows have left it, unless it is still the largest without them.
 */
export function compareBoard(
  queued: readonly QueuedRow[],
  inFlight: boolean,
  options: Pick<SplitOptions, 'tries'> = {},
): Uneven | undefined {
  const cyclic = cyclicStems(queued.filter((row) => row.planned))
  const planned = queued
    .filter((row) => row.planned)
    .map((row) => ({ row, wave: readWaveNumber(row.waiting) }))
  const bare = planned.filter(({ wave }) => wave === undefined)
  if (bare.length === planned.length) return undefined

  if (bare.length > 0) {
    return {
      reason: 'partly-numbered',
      message: `The wave check did not run, since ${bare.length} of ${planned.length} planned rows open with no \`Wave <n>.\`: ${bare.map(({ row }) => row.stem).join(', ')}.`,
      sizes: [],
      fairer: [],
    }
  }

  const placed = planned.filter(({ row }) => !cyclic.has(row.stem))
  const byWave = new Map<number, number>()
  for (const { wave } of placed) {
    if (wave !== undefined) byWave.set(wave, (byWave.get(wave) ?? 0) + 1)
  }
  const lowest = Math.min(...byWave.keys())
  const launching =
    inFlight && byWave.get(lowest) !== Math.max(...byWave.values())
      ? lowest
      : undefined
  if (launching !== undefined) byWave.delete(launching)
  const sizes = [...byWave].sort(([a], [b]) => a - b).map(([, size]) => size)
  if (spread(sizes) <= 1) return undefined

  const rows = placed
    .filter(({ wave }) => wave !== launching)
    .map(({ row }) => row)
  const { placement, finished } = arrange(
    rows,
    limitsOf(rows),
    sizes.length,
    options,
  )
  const fairer = sizesOf(placement)
  const aside =
    launching === undefined
      ? ''
      : `, leaving out wave ${launching} while rows are in flight`

  if (spread(fairer) < spread(sizes)) {
    return {
      reason: 'fairer-split',
      message: `The board numbers waves of ${listSizes(sizes)} rows${aside}, and a split of ${listSizes(fairer)} honors every wait and shared file.`,
      sizes,
      fairer,
    }
  }

  if (finished) return undefined
  return {
    reason: 'search-stopped',
    message: `The board numbers waves of ${listSizes(sizes)} rows${aside}, and the search stopped before it could tell whether a fairer split exists.`,
    sizes,
    fairer: [],
  }
}
