import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { LinesRefused } from '@/dispatch/lines'
import { readWaveLimit } from '@/dispatch/wave-limit'
import { type PlanResolved, resolvePlanReference } from '@/tasks/answers'
import {
  cutSettled,
  type NoteRow,
  type SplitNotes,
  splitNotes,
} from '@/tasks/apply-waves'
import { readPlanTargets } from '@/tasks/archive'
import {
  type BoardRefused,
  type NotesWritten,
  rewriteNotes,
} from '@/tasks/board'
import {
  type EvenSplit,
  evenSplit,
  type QueuedRow,
  readWaveNumber,
} from '@/tasks/even-waves'
import { locateTask } from '@/tasks/locate'
import { covers, otherPlans, readDeclarations } from '@/tasks/reach'
import { gitTrunkReader, type TrunkReader } from '@/tasks/trunk'
import {
  type BlockerClause,
  type BoardGroup,
  type BoardRow,
  isFolder,
  isOperatorHeld,
  orderingPath,
  readBoard,
  readBlockerClauses,
  readBlockerState,
} from '@/tasks/validate'

const UP_NEXT = 'Up next' as const
const IN_FLIGHT = 'In flight' as const
const FIRST_WAVE = 1

export const WAVES_REFUSALS = [
  'no-board',
  'bad-input',
  'no-plan',
  'archived',
  'malformed-launch',
] as const

export type WavesRefusal = (typeof WAVES_REFUSALS)[number]

export interface WavesRefused {
  readonly ok: false
  readonly reason: WavesRefusal
  readonly message: string
}

export interface WaveRow {
  readonly stem: string
  /** The filename stem of the plan the row's task links first, which the paths came from. */
  readonly plan: string
  /** Live tasks the row's `Waiting on` cell cites, so a row held by a sentence reads empty. */
  readonly after: readonly string[]
  /** Each clause of the `Waiting on` cell as read, and whether it blocks the row, so a misread shows. */
  readonly parse: readonly WaveParse[]
}

export interface WaveParse {
  readonly clause: string
  readonly blocks: boolean
}

export interface Wave {
  readonly wave: number
  readonly rows: readonly WaveRow[]
}

/**
 * A path two or more rows declare, as the broader of the two declarations.
 * `rebases` is the last Up next row to hold it, which merges second.
 */
export interface SharedPath {
  readonly path: string
  readonly stems: readonly string[]
  readonly rebases: string
}

/** One wait a row holds, from its `Waiting on` cell or from a path it shares with an earlier row. */
export type WaveEdge =
  | { readonly to: string; readonly source: 'waiting' }
  | { readonly to: string; readonly source: 'shared'; readonly path: string }

export interface WaveCycle {
  readonly stem: string
  readonly edges: readonly WaveEdge[]
  /** The cell's clauses as read, since a misread can be what closes the cycle. */
  readonly parse: readonly WaveParse[]
}

/** A row whose wait leads to a row held for the operator, directly or through other rows. */
export interface BehindRow {
  readonly stem: string
  /** The held rows its waits reach, in board order. */
  readonly held: readonly string[]
}

/** The most rows a wave of the split could hold, and whether the caller typed it or `launch.md` saved it. */
export interface SplitLimit {
  readonly most: number
  readonly source: 'typed' | 'saved'
}

export interface WavesReport {
  readonly ok: true
  readonly waves: readonly Wave[]
  readonly shared: readonly SharedPath[]
  /** Up next rows linking no live plan, which declare nothing to group on. */
  readonly unplanned: readonly string[]
  /** Up next rows in a wait cycle, or waiting on one, which no wave can hold. */
  readonly cyclic: readonly string[]
  /** Each cyclic row with the edges it waits on and where each came from, beside `cyclic`. */
  readonly cycles: readonly WaveCycle[]
  /** Up next rows whose `Waiting on` cell holds them for the operator's word, in no wave and in no other list. */
  readonly held: readonly string[]
  /** Planned Up next rows waiting on a held row, in no wave until that row launches. */
  readonly behind: readonly BehindRow[]
  /** The evenest split of every planned row, held ones included, which launches nothing. */
  readonly suggested: EvenSplit
  /** Null when no limit was typed or saved. */
  readonly limit: SplitLimit | null
}

export type WavesOutcome = WavesReport | WavesRefused

export interface WavesOptions {
  /** How many waves `suggested` uses, defaulting to as many as the board numbers with no limit set. */
  readonly waves?: number
  /** The most rows a suggested wave may hold, defaulting to the limit `launch.md` saves. */
  readonly most?: number
}

interface Holder {
  readonly stem: string
  readonly plan: string | undefined
  readonly declared: readonly string[]
  readonly queued: boolean
  readonly waiting: string
}

/** The cells of a row this module reads, which both board parsers carry. */
type QueueRow = Pick<BoardRow, 'group' | 'stem' | 'label' | 'waiting'>

function rowStem(row: QueueRow): string {
  return row.stem ?? row.label
}

/** The live plans a row's task links, in the order its `Plan:` line names them. */
async function rowPlans(
  row: Pick<BoardRow, 'stem'>,
  root: string,
): Promise<PlanResolved[]> {
  const task = row.stem && locateTask(root, row.stem)
  if (!task) return []

  return readPlanTargets(await readFile(task.path, 'utf8'))
    .map((target) => resolvePlanReference(root, target, task.dir))
    .flatMap((resolved) => (resolved.ok ? [resolved] : []))
}

function planStem(plan: string): string {
  return basename(plan, '.md')
}

/**
 * Reads the paths every live plan a row's task links declares. A plan that
 * resolves to no live file leaves the row without one, which reads as unplanned.
 */
async function readHolder(
  row: QueueRow,
  root: string,
  queued: boolean,
): Promise<Holder> {
  const stem = rowStem(row)
  const waiting = row.waiting ?? ''
  const none = { stem, plan: undefined, declared: [], queued, waiting }
  const plans = await rowPlans(row, root)
  if (plans.length === 0) return none

  const declared = await Promise.all(
    plans.map(async ({ path }) =>
      readDeclarations(await readFile(path, 'utf8')),
    ),
  )

  return {
    ...none,
    plan: planStem(plans[0].plan),
    declared: [...new Set(declared.flat())],
  }
}

/** The broader of two declarations when one covers the other. */
function broader(left: string, right: string): string | undefined {
  if (covers(left, right)) return left
  return covers(right, left) ? right : undefined
}

/** Every path two declared sets share, sorted and each as the broader declaration. */
function commonPaths(a: readonly string[], b: readonly string[]): string[] {
  const common = a.flatMap((left) =>
    b.flatMap((right) => broader(left, right) ?? []),
  )
  return [...new Set(common)].sort()
}

function overlap(a: Holder, b: Holder): string | undefined {
  for (const left of a.declared) {
    for (const right of b.declared) {
      const path = broader(left, right)
      if (path !== undefined) return path
    }
  }
  return undefined
}

/**
 * Collects every path two holders both declare, grouped by the broader
 * declaration, so a folder in one plan and a file under it in another read as
 * one entry named for the folder.
 */
function sharedPaths(holders: readonly Holder[]): SharedPath[] {
  const byPath = new Map<string, Set<string>>()

  for (let i = 0; i < holders.length; i += 1) {
    for (let j = i + 1; j < holders.length; j += 1) {
      const [left, right] = [holders[i], holders[j]]
      for (const path of commonPaths(left.declared, right.declared)) {
        const stems = byPath.get(path) ?? new Set<string>()
        stems.add(left.stem).add(right.stem)
        byPath.set(path, stems)
      }
    }
  }

  const queued = new Set(
    holders.filter((holder) => holder.queued).map((holder) => holder.stem),
  )

  return [...byPath]
    .flatMap(([path, set]) => {
      const stems = holders
        .map((holder) => holder.stem)
        .filter((stem) => set.has(stem))
      const rebases = stems.filter((stem) => queued.has(stem)).at(-1)
      return rebases === undefined ? [] : [{ path, stems, rebases }]
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** The rows a wave read works from, and the live tasks each queued row waits on. */
interface Queue {
  readonly queued: readonly Holder[]
  readonly running: readonly Holder[]
  readonly reads: ReadonlyMap<string, readonly BlockerClause[]>
}

/**
 * Reads the Up next and In flight rows, with each queued row's `Waiting on`
 * cell cut to the tasks still live. A task with no file left has merged.
 */
async function readQueue(
  rows: readonly QueueRow[],
  root: string,
): Promise<Queue> {
  const [queued, running] = await Promise.all([
    Promise.all(
      rows
        .filter((row) => row.group === UP_NEXT)
        .map((row) => readHolder(row, root, true)),
    ),
    Promise.all(
      rows
        .filter((row) => row.group === IN_FLIGHT)
        .map((row) => readHolder(row, root, false)),
    ),
  ])
  const onBoard = new Set([...queued, ...running].map((holder) => holder.stem))
  const live = (holder: Holder, stem: string) =>
    stem !== holder.stem &&
    (onBoard.has(stem) || locateTask(root, stem) !== undefined)

  const reads = await Promise.all(
    queued.map(async (holder) => {
      const clauses = await readBlockerClauses(holder.waiting, root)
      const cut = clauses.map(({ clause, stems }) => ({
        clause,
        stems: stems.filter((stem) => live(holder, stem)),
      }))
      return [holder.stem, cut] as const
    }),
  )

  return { queued, running, reads: new Map(reads) }
}

function splitRows({ queued, reads }: Queue, root: string): QueuedRow[] {
  return queued.map((holder) => ({
    stem: holder.stem,
    waiting: holder.waiting,
    after: waitsOf(reads.get(holder.stem) ?? []),
    planned: holder.plan !== undefined,
    files: holder.declared.filter((path) => !isFolder(path, root)),
    folders: holder.declared.filter((path) => isFolder(path, root)),
  }))
}

function waitsOf(clauses: readonly BlockerClause[]): string[] {
  return [...new Set(clauses.flatMap((clause) => clause.stems))]
}

/**
 * Finds the rows whose waits reach a held one. A held row's own waits are not
 * followed, since it stops the chain whatever it waits on, and a row waiting in
 * a cycle is left to `cyclic`.
 */
function behindRows(
  planned: readonly Holder[],
  held: readonly string[],
  waits: (stem: string) => readonly string[],
): BehindRow[] {
  const reach = (from: string): Set<string> => {
    const seen = new Set<string>()
    const pending = [...waits(from)]
    for (let stem = pending.pop(); stem !== undefined; stem = pending.pop()) {
      if (seen.has(stem)) continue
      seen.add(stem)
      if (!held.includes(stem)) pending.push(...waits(stem))
    }
    return seen
  }
  const cycles = (stem: string) => !held.includes(stem) && reach(stem).has(stem)

  return planned.flatMap(({ stem }) => {
    const reached = reach(stem)
    const stops = held.filter((other) => reached.has(other))
    const cyclic = cycles(stem) || [...reached].some(cycles)
    return stops.length === 0 || cyclic ? [] : [{ stem, held: stops }]
  })
}

/** Reads a board's Up next rows as the even split takes them. */
export async function readSplitRows(
  rows: readonly BoardRow[],
  root: string,
): Promise<QueuedRow[]> {
  return splitRows(await readQueue(rows, root), root)
}

async function readRows(
  root: string,
): Promise<readonly BoardRow[] | undefined> {
  const ordering = orderingPath(root)
  if (!existsSync(ordering)) return undefined
  return readBoard(await readFile(ordering, 'utf8')).rows
}

function noBoard(root: string): WavesRefused {
  return {
    ok: false,
    reason: 'no-board',
    message: `No board at ${orderingPath(root)}, so there are no rows to group.`,
  }
}

function checkCounts({
  waves,
  most,
  first,
}: ApplyOptions): WavesRefused | undefined {
  const counts = [
    ['wave count', waves],
    ['most rows per wave', most],
    ['first wave number', first],
  ] as const
  const bad = counts.find(
    ([, count]) =>
      count !== undefined && !(Number.isSafeInteger(count) && count >= 1),
  )
  if (!bad) return undefined
  return {
    ok: false,
    reason: 'bad-input',
    message: `The ${bad[0]} must be a whole number of 1 or more.`,
  }
}

async function settleLimit(
  root: string,
  typed: number | undefined,
): Promise<SplitLimit | null | LinesRefused> {
  if (typed !== undefined) return { most: typed, source: 'typed' }
  const saved = await readWaveLimit(root)
  if (!saved.ok) return saved
  return saved.most === null ? null : { most: saved.most, source: 'saved' }
}

/** Another live plan naming a file the read plan also names. */
export interface PlanShare {
  /** The other plan's filename stem. */
  readonly plan: string
  /** The row whose task links it, null for a plan no row links. */
  readonly stem: string | null
  readonly group: BoardGroup | null
  /** The number the row's `Waiting on` cell opens with, null when it carries none. */
  readonly wave: number | null
  /** Whether the row waits for the operator's word. */
  readonly held: boolean
  readonly paths: readonly string[]
}

export interface SharesReport {
  readonly ok: true
  readonly plan: string
  /** How many paths the read plan declares, since none shares nothing. */
  readonly declared: number
  /** Sorted by plan. */
  readonly shares: readonly PlanShare[]
}

/**
 * Lists every other live plan declaring a path this one declares, whatever
 * group its row sits in and whether or not that row is held. It writes nothing.
 */
export async function planShares(
  root: string,
  reference: string,
): Promise<SharesReport | WavesRefused> {
  const resolved = resolvePlanReference(root, reference)
  if (!resolved.ok) return resolved

  const rows = await readRows(root)
  if (rows === undefined) return noBoard(root)

  const declared = readDeclarations(await readFile(resolved.path, 'utf8'))
  const [others, linked] = await Promise.all([
    otherPlans(root, resolved.path),
    Promise.all(
      rows.map(async (row) => {
        const plans = await rowPlans(row, root)
        return { row, plans: plans.map(({ plan }) => planStem(plan)) }
      }),
    ),
  ])

  const shares = others.flatMap((other): PlanShare[] => {
    const paths = commonPaths(declared, other.declared)
    if (paths.length === 0) return []

    const row = linked.find(({ plans }) => plans.includes(other.stem))?.row
    const waiting = row?.waiting ?? ''
    return [
      {
        plan: other.stem,
        stem: row ? rowStem(row) : null,
        group: row?.group ?? null,
        wave: readWaveNumber(waiting) ?? null,
        held: isOperatorHeld(waiting),
        paths,
      },
    ]
  })

  return {
    ok: true,
    plan: planStem(resolved.plan),
    declared: declared.length,
    shares,
  }
}

/**
 * Groups the Up next rows into waves and writes nothing. A row lands one wave
 * after the rows it waits on and the earlier rows it shares a path with. A
 * declared set predicts what a branch writes and does not bound it.
 */
export async function planWaves(
  root: string,
  { waves, most }: WavesOptions = {},
): Promise<WavesOutcome> {
  const bad = checkCounts({ waves, most })
  if (bad) return bad

  const rows = await readRows(root)
  if (rows === undefined) return noBoard(root)

  const limit = await settleLimit(root, most)
  if (limit !== null && 'ok' in limit) return limit

  const queue = await readQueue(rows, root)
  const { queued, running, reads } = queue

  const held = queued
    .filter((holder) => isOperatorHeld(holder.waiting))
    .map((holder) => holder.stem)
  const open = queued.filter((holder) => !held.includes(holder.stem))
  const planned = open.filter((holder) => holder.plan !== undefined)
  const behind = behindRows(planned, held, (stem) =>
    waitsOf(reads.get(stem) ?? []),
  )
  const placeable = planned.filter(
    (holder) => !behind.some((row) => row.stem === holder.stem),
  )
  const unplanned = open
    .filter((holder) => holder.plan === undefined)
    .map((holder) => holder.stem)

  const after = new Map<string, string[]>()
  const parses = new Map<string, WaveParse[]>()

  for (const { stem } of planned) {
    const read = reads.get(stem) ?? []
    after.set(stem, waitsOf(read))
    parses.set(
      stem,
      read.map(({ clause, stems }) => ({ clause, blocks: stems.length > 0 })),
    )
  }

  const edgesOf = (holder: Holder): WaveEdge[] => {
    const waiting = (after.get(holder.stem) ?? []).map((to): WaveEdge => ({
      to,
      source: 'waiting',
    }))

    // An earlier row whose own cell cites this row already waits on it, so the shared path must not wait back.
    const shared = placeable
      .slice(0, placeable.indexOf(holder))
      .filter((other) => !after.get(other.stem)?.includes(holder.stem))
      .flatMap((other): WaveEdge[] => {
        const path = overlap(holder, other)
        return path === undefined
          ? []
          : [{ to: other.stem, source: 'shared', path }]
      })

    return [...waiting, ...shared]
  }

  const placed = new Map<string, number | null>()
  const visiting = new Set<string>()

  const place = (stem: string): number | null => {
    const known = placed.get(stem)
    if (known !== undefined) return known

    const holder = placeable.find((entry) => entry.stem === stem)
    if (holder === undefined) return unplanned.includes(stem) ? FIRST_WAVE : 0
    if (visiting.has(stem)) return null

    visiting.add(stem)
    const waves = edgesOf(holder).map((edge) => place(edge.to))
    visiting.delete(stem)

    const result = waves.includes(null)
      ? null
      : Math.max(0, ...(waves as number[])) + 1
    placed.set(stem, result)
    return result
  }

  const grouped = new Map<number, WaveRow[]>()
  const cyclic: string[] = []
  const cycles: WaveCycle[] = []

  for (const holder of placeable) {
    const wave = place(holder.stem)
    if (wave === null || wave === undefined) {
      cyclic.push(holder.stem)
      cycles.push({
        stem: holder.stem,
        edges: edgesOf(holder),
        parse: parses.get(holder.stem) ?? [],
      })
      continue
    }

    const row: WaveRow = {
      stem: holder.stem,
      plan: holder.plan as string,
      after: after.get(holder.stem) ?? [],
      parse: parses.get(holder.stem) ?? [],
    }
    grouped.set(wave, [...(grouped.get(wave) ?? []), row])
  }

  return {
    ok: true,
    waves: [...grouped]
      .sort(([a], [b]) => a - b)
      .map(([wave, members]) => ({ wave, rows: members })),
    shared: sharedPaths([...planned, ...running]),
    unplanned,
    cyclic,
    cycles,
    held,
    behind,
    suggested: evenSplit(splitRows(queue, root), { waves, most: limit?.most }),
    limit,
  }
}

export interface ApplyOptions extends WavesOptions {
  /** The number the first wave takes, defaulting to the lowest the board uses. */
  readonly first?: number
  /** Overridden by tests, which supply the trunk rather than reaching for git. */
  readonly trunk?: TrunkReader
}

export type AppliedWaves = NotesWritten<
  SplitNotes & {
    readonly suggested: EvenSplit
    readonly limit: SplitLimit | null
  }
>

/**
 * Writes the suggested split onto the Up next rows, one wave number each, and
 * cuts the waits whose task has merged. It launches nothing, moves no row, and
 * writes every note or none.
 */
export async function applyWaves(
  root: string,
  { waves, most, first, trunk = gitTrunkReader(root) }: ApplyOptions = {},
): Promise<AppliedWaves | WavesRefused | BoardRefused> {
  const bad = checkCounts({ waves, most, first })
  if (bad) return bad
  if (!existsSync(orderingPath(root))) return noBoard(root)

  const limit = await settleLimit(root, most)
  if (limit !== null && 'ok' in limit) return limit

  return rewriteNotes(root, async (board) => {
    const rows = board.groups[UP_NEXT].map((row) => ({
      ...row,
      group: UP_NEXT,
    }))
    const [queue, notes] = await Promise.all([
      readQueue(
        [
          ...rows,
          ...board.groups[IN_FLIGHT].map((row) => ({
            ...row,
            group: IN_FLIGHT,
          })),
        ],
        root,
      ),
      Promise.all(rows.map((row) => readNote(row, root, trunk))),
    ])

    // A wait this call clears must not shape the split, or the next run would move rows again.
    const settled = new Set(notes.flatMap((note) => note.settled))
    const suggested = evenSplit(
      splitRows(queue, root).map((row) => ({
        ...row,
        after: row.after.filter((stem) => !settled.has(stem)),
      })),
      { waves, most: limit?.most },
    )

    return { ...splitNotes(notes, suggested, first), suggested, limit }
  })
}

/** Reads one row's note with each task it waits on sorted by whether it merged. */
async function readNote(
  row: Pick<QueueRow, 'waiting'> & { readonly stem: string },
  root: string,
  trunk: TrunkReader,
): Promise<NoteRow> {
  const waiting = row.waiting ?? ''
  const cited = waitsOf(await readBlockerClauses(waiting, root))
  const states = await Promise.all(
    cited.map((stem) => readBlockerState(stem, root, trunk)),
  )
  const settled = cited.filter((_, index) => states[index] === 'settled')
  const cut = cutSettled(waiting, settled)

  // The cut note must still wait on every task not cut, or a row would read as free while its blocker is open.
  const left = waitsOf(await readBlockerClauses(cut.reason, root))
  const owed = cited.filter((stem) => !cut.removed.includes(stem))
  const isSafe =
    left.length === owed.length && owed.every((stem) => left.includes(stem))

  return {
    stem: row.stem,
    waiting,
    settled,
    cut: isSafe ? cut : cutSettled(waiting, []),
    unconfirmed: cited.filter((_, index) => states[index] === 'unconfirmed'),
  }
}
