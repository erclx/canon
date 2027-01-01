import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { shellQuote } from '@/cli/shell-quote'
import { type PlanResolved, resolvePlanReference } from '@/tasks/answers'
import {
  describeUnmatchedStem,
  fenceMask,
  linkTo,
  otherTasksCitingPlan,
  OUTCOME_PATTERN,
  planLineIndex,
  readPlanTargets,
  resolveLivePlan,
  STRUCK_BODY_PATTERN,
  tasksDir,
} from '@/tasks/archive'
import {
  type Board,
  type BoardRefusal,
  checkWaiting,
  findRow,
  type LinkPromotion,
  moveToBacklog,
  placeTask,
  PLANNED_WAITING,
  promoteOnLink,
  rerenderRow,
  withBoardLock,
} from '@/tasks/board'
import { readIssues } from '@/tasks/closes'
import { readFanInIntegrators, readFanInMembers } from '@/tasks/fan-in'
import {
  hasStarted,
  readOrdering,
  rowsWaitingOn,
  sectionSpan,
  unreadableLines,
} from '@/tasks/fold'
import {
  CHECK_PREFIX,
  fileTask,
  planOpening,
  planOutcomes,
  wording,
} from '@/tasks/from-plan'
import type { ListLine } from '@/tasks/list-line'
import { type LocatedTask, liveTasks, locateTask } from '@/tasks/locate'
import { appendOutcomeLines, writePlanLine } from '@/tasks/record'
import { orderingPath, readBacklogLines } from '@/tasks/validate'

/** `label-contended`, `task-changed`, and `board-busy` can follow a write, and every other one precedes them all. */
export const SPLIT_REFUSALS = [
  'no-board',
  'no-match',
  'ambiguous',
  'bad-input',
  'not-several',
  'started',
  'fan-in',
  'no-plan',
  'archived',
  'plan-held',
  'no-outcomes',
  'unreadable-line',
  'unreadable-row',
  'label-contended',
  'task-changed',
  'board-busy',
] as const

export type SplitRefusal = (typeof SPLIT_REFUSALS)[number]

export interface SplitRefused {
  readonly ok: false
  readonly reason: SplitRefusal | BoardRefusal
  readonly message: string
  readonly detail: readonly string[]
}

/** Where a new row landed, or the command that places it. */
export interface SplitPlacement {
  readonly placed: boolean
  readonly note: string
  readonly next?: string
}

/** The line is there only when `action` is `filed`. */
export interface SplitRow extends Partial<ListLine> {
  readonly stem: string
  readonly path: string
  readonly plan: string
  /** `held` is a plan another live task already linked, so none was filed. */
  readonly action: 'filed' | 'held'
  /** The outcomes of this plan alone, as the row carries them. */
  readonly outcomes: readonly string[]
  readonly board: SplitPlacement
}

export interface SplitSuccess {
  readonly ok: true
  readonly stem: string
  readonly path: string
  /** The plan left on the task. */
  readonly kept: string
  readonly rows: readonly SplitRow[]
  /** Outcomes the task gained, which its own plan or several plans state. */
  readonly added: readonly string[]
  /** Open outcomes left on the task because no single plan's row holds them. */
  readonly unplaced: readonly string[]
  /** Issue numbers left on the task, which its own merge would close. */
  readonly issues: readonly number[]
  /** Rows whose `Waiting on` cell blocks on the task, left as written. */
  readonly waiting: readonly string[]
  readonly board: LinkPromotion
}

export type SplitOutcome = SplitSuccess | SplitRefused

export interface SplitOptions {
  /** The plan the task keeps, defaulting to the first one it links. */
  readonly keep?: string
  readonly today?: string
  /** Runs between the last placed row and the trim, so a test can stop or race there. */
  readonly beforeTrim?: () => Promise<void>
}

/** One plan the task links, read whole before anything is written. */
interface LinkedPlan extends PlanResolved {
  /** The path two spellings of one plan share. */
  readonly id: string
  readonly title: string
  readonly intro: string
  readonly outcomes: readonly string[]
}

/** A plan's row before it is placed. */
type FiledRow = Omit<SplitRow, 'board'>

interface PlannedRow {
  readonly plan: LinkedPlan
  readonly outcomes: readonly string[]
  /** The live task already linking the plan, and the outcomes it holds. */
  readonly holder: Pick<LocatedTask, 'stem' | 'path'> | undefined
}

/** The task as read, the text the trim writes, and what the split reports. */
interface Filed {
  readonly ok: true
  readonly path: string
  readonly before: string
  readonly after: string
  readonly rows: readonly FiledRow[]
  readonly report: Pick<
    SplitSuccess,
    'kept' | 'added' | 'unplaced' | 'issues' | 'waiting'
  >
}

function refuse(
  reason: SplitRefusal,
  message: string,
  detail: readonly string[] = [],
): SplitRefused {
  return { ok: false, reason, message, detail }
}

/** An outcome's words with its kind, so an operator check never matches an outcome. */
function outcomeKey(body: string): string {
  return `${body.startsWith(CHECK_PREFIX) ? 'check' : 'outcome'} ${wording(body)}`
}

/** What a `Plan:` line says beside its links, which keeping one link would drop. */
function hasStrayText(line: string): boolean {
  const bare = line
    .slice('Plan:'.length)
    .replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
    .split(/[\s,]+/)
    .filter((word) => word !== '' && word !== 'and')
  const targets = readPlanTargets(line)

  return bare.some((word) => !targets.includes(word))
}

interface TaskOutcome {
  readonly index: number
  readonly body: string
  readonly isStruck: boolean
}

/** The outcome lines the split may move, being each one outside a fence and `## Findings`. */
function taskOutcomes(text: string): TaskOutcome[] {
  const lines = text.split('\n')
  const fenced = fenceMask(lines)
  const findings = sectionSpan(text, 'Findings')

  return lines.flatMap((line, index) => {
    const isFinding =
      findings && index >= findings.start && index < findings.end
    const match = OUTCOME_PATTERN.exec(line)
    if (!match || fenced[index] || isFinding) return []

    const body = match[2].trim()
    const isStruck = STRUCK_BODY_PATTERN.test(body)
    return [
      { index, isStruck, body: isStruck ? body.split('~~')[1].trim() : body },
    ]
  })
}

async function readLinked(
  root: string,
  targets: readonly string[],
  dir: string,
): Promise<LinkedPlan[] | SplitRefused> {
  const linked: LinkedPlan[] = []

  for (const target of targets) {
    const [file] = target.split('#')
    const resolved = resolvePlanReference(root, file, dir)
    if (!resolved.ok) return refuse(resolved.reason, resolved.message, [target])

    const id = resolveLivePlan(file, dir, root) ?? resolved.path
    if (linked.some((plan) => plan.id === id)) continue

    const text = await readFile(resolved.path, 'utf8')
    if ([...readFanInIntegrators(text), ...readFanInMembers(text)].length > 0) {
      return refuse(
        'fan-in',
        `${resolved.plan} belongs to a fan-in set, which ships as one pull request and is archived through this one Plan: line. Leave the task whole.`,
        [target],
      )
    }
    linked.push({
      ...resolved,
      id,
      ...planOpening(text),
      outcomes: planOutcomes(text),
    })
  }

  return linked
}

function pickKept(
  root: string,
  linked: readonly LinkedPlan[],
  keep: string | undefined,
): LinkedPlan | SplitRefused {
  if (keep === undefined) return linked[0]

  const resolved = resolvePlanReference(root, keep)
  if (!resolved.ok) return resolved

  const id =
    resolveLivePlan(resolved.path, tasksDir(root), root) ?? resolved.path
  return (
    linked.find((plan) => plan.id === id) ??
    refuse(
      'bad-input',
      `The task does not link ${resolved.plan}. Pass --keep with a plan it links.`,
      linked.map(({ plan }) => plan),
    )
  )
}

/** Each plan's row to be, holding its own outcomes, or the refusal for one that cannot be filed. */
async function planRows(
  root: string,
  stem: string,
  others: readonly LinkedPlan[],
  isOwn: (body: string) => boolean,
): Promise<PlannedRow[] | SplitRefused> {
  const rows: PlannedRow[] = []

  for (const plan of others) {
    const own = plan.outcomes.filter(isOwn)
    const [citing] = await otherTasksCitingPlan(root, plan.id, stem)
    const holder = citing === undefined ? undefined : locateTask(root, citing)
    if (holder) {
      const held = new Set(
        taskOutcomes(await readFile(holder.path, 'utf8'))
          .filter(({ isStruck }) => !isStruck)
          .map(({ body }) => outcomeKey(body)),
      )
      const outcomes = own.filter((body) => held.has(outcomeKey(body)))
      rows.push({ plan, outcomes, holder })
      continue
    }

    if (plan.title === '') {
      return refuse('bad-input', `${plan.plan} has no title to file under.`, [
        plan.plan,
      ])
    }
    if (own.every((body) => body.startsWith(CHECK_PREFIX))) {
      return refuse(
        'no-outcomes',
        `${plan.plan} leaves no outcome for its own row. Give its ## Outcomes section a bullet that no other plan here states and the task has not cut.`,
        [plan.plan],
      )
    }
    rows.push({ plan, outcomes: own, holder: undefined })
  }

  return rows
}

/**
 * The task holding one plan, without the outcomes another row now holds. What
 * its own plan or several plans state and it lacks is added, so nothing any
 * plan states goes missing.
 */
function trimTask(
  text: string,
  target: string,
  moved: ReadonlySet<string>,
  owed: readonly string[],
): { readonly text: string; readonly added: readonly string[] } | undefined {
  const outcomes = taskOutcomes(text)
  const leaving = new Set(
    outcomes
      .filter(({ body, isStruck }) => !isStruck && moved.has(outcomeKey(body)))
      .map(({ index }) => index),
  )
  const held = new Set(outcomes.map(({ body }) => outcomeKey(body)))
  const lacking = owed.filter((body) => {
    const key = outcomeKey(body)
    return !held.has(key) && held.add(key)
  })

  const rest = text.split('\n').filter((_, index) => !leaving.has(index))
  const linked = writePlanLine(rest.join('\n'), target, 'replace')
  if (!linked.ok) return undefined
  if (lacking.length === 0) return { text: linked.text, added: [] }

  const grown = appendOutcomeLines(linked.text, lacking)
  return grown.section ? { text: grown.text, added: grown.added } : undefined
}

async function fileRows(
  root: string,
  origin: LocatedTask,
  rows: readonly PlannedRow[],
  today: string,
): Promise<FiledRow[] | SplitRefused> {
  const filed: FiledRow[] = []
  const back = `[${origin.stem}](${linkTo(tasksDir(root), origin.path)})`

  for (const { plan, outcomes, holder } of rows) {
    if (holder) {
      filed.push({
        stem: holder.stem,
        path: holder.path,
        plan: plan.plan,
        action: 'held',
        outcomes,
      })
      continue
    }

    const written = await fileTask(root, {
      plan: plan.path,
      title: plan.title,
      intro: plan.intro,
      outcomes,
      findings: [
        `- **Split out, ${today}:** ${back} held this plan beside others, and keeps the findings from before the split.`,
      ],
    })
    if (!written.ok) return written
    filed.push({
      stem: written.stem,
      path: written.path,
      plan: plan.plan,
      action: 'filed',
      outcomes,
      ...written.listed,
    })
  }

  return filed
}

/** A task the split may touch, read with the board it sits on. */
interface OpenedTask {
  readonly task: LocatedTask
  readonly board: Board
  readonly text: string
  readonly targets: readonly string[]
}

async function openTask(
  root: string,
  stem: string,
): Promise<OpenedTask | SplitRefused> {
  const task = locateTask(root, stem)
  if (!task) {
    const stems = (await liveTasks(root)).map((each) => each.stem)
    const { reason, message, detail } = describeUnmatchedStem(stems, stem)
    return refuse(reason, message, detail)
  }

  const board = await readOrdering(root)
  if ('ok' in board) {
    return refuse('unreadable-row', board.message, board.detail)
  }

  const text = await readFile(task.path, 'utf8')
  const targets = readPlanTargets(text)
  if (targets.length < 2) {
    return refuse(
      'not-several',
      `${stem} links ${targets.length === 0 ? 'no plan' : 'one plan'}, so there is nothing to split.`,
      targets,
    )
  }
  if (findRow(board, stem)?.group === 'In flight' || hasStarted(text)) {
    return refuse(
      'started',
      `${stem} has started, being in flight or holding a branch, a pull request, or a ticked outcome. Let it ship its plans on one row.`,
      [stem],
    )
  }

  const unreadable = unmovableLines(text)
  if (unreadable.length > 0) {
    return refuse(
      'unreadable-line',
      'A line would not carry whole. Write each outcome on one line, Plan: as links alone, Issue: as bare #NNN numbers, and Sessions: as name (sessionId) pairs, then run this again.',
      unreadable,
    )
  }

  return { task, board, text, targets }
}

/** Lines the split would cut in part or misread, `## Findings` aside since it never moves. */
function unmovableLines(text: string): string[] {
  const lines = text.split('\n')
  const planLine = lines[planLineIndex(lines)]
  const findings = sectionSpan(text, 'Findings')
  const movable = lines.filter(
    (_, index) => !findings || index < findings.start || index >= findings.end,
  )

  return [
    ...(hasStrayText(planLine) ? [planLine] : []),
    ...unreadableLines(movable.join('\n')),
  ]
}

/** What the split will write, settled before the first write. */
interface Decided {
  readonly after: string
  readonly planned: readonly PlannedRow[]
  readonly kept: string
  readonly added: readonly string[]
  readonly unplaced: readonly string[]
}

async function decide(
  root: string,
  stem: string,
  { task: { dir }, text, targets }: OpenedTask,
  keep: string | undefined,
): Promise<Decided | SplitRefused> {
  const linked = await readLinked(root, targets, dir)
  if ('ok' in linked) return linked
  const kept = pickKept(root, linked, keep)
  if ('reason' in kept) return kept

  const holders = await otherTasksCitingPlan(root, kept.id, stem)
  if (holders.length > 0) {
    return refuse(
      'plan-held',
      `${kept.plan} already has a row of its own, ${holders.join(' and ')}, so ${stem} cannot keep it. Pass --keep with another plan.`,
      holders,
    )
  }

  const isShared = (body: string): boolean =>
    linked.filter(({ outcomes }) =>
      outcomes.some((other) => outcomeKey(other) === outcomeKey(body)),
    ).length > 1

  const cut = new Set(
    taskOutcomes(text)
      .filter(({ isStruck }) => isStruck)
      .map(({ body }) => outcomeKey(body)),
  )
  const isOwn = (body: string): boolean =>
    !isShared(body) && !cut.has(outcomeKey(body))

  const others = linked.filter((plan) => plan !== kept)
  const planned = await planRows(root, stem, others, isOwn)
  if ('ok' in planned) return planned

  const moved = new Set(
    planned.flatMap(({ outcomes }) => outcomes.map(outcomeKey)),
  )
  const shared = others.flatMap(({ outcomes }) => outcomes.filter(isShared))
  const trimmed = trimTask(text, linkTo(dir, kept.path), moved, [
    ...kept.outcomes,
    ...shared,
  ])
  if (!trimmed) {
    return refuse(
      'no-outcomes',
      `${stem} carries no ## Outcomes section to add to. Add the heading, then run this again.`,
    )
  }

  const own = new Set(
    kept.outcomes.filter((body) => !isShared(body)).map(outcomeKey),
  )
  const unplaced = taskOutcomes(trimmed.text)
    .filter(({ body, isStruck }) => !isStruck && !own.has(outcomeKey(body)))
    .map(({ body }) => body)

  return {
    after: trimmed.text,
    planned,
    kept: kept.plan,
    added: trimmed.added,
    unplaced,
  }
}

async function fileLocked(
  root: string,
  stem: string,
  keep: string | undefined,
  today: string,
): Promise<Filed | SplitRefused> {
  const opened = await openTask(root, stem)
  if ('ok' in opened) return opened
  const decided = await decide(root, stem, opened, keep)
  if ('ok' in decided) return decided

  const waiting = await rowsWaitingOn(root, opened.board, stem)
  const { after, planned, ...report } = decided
  const rows = await fileRows(root, opened.task, planned, today)
  if ('ok' in rows) return rows

  return {
    ok: true,
    path: opened.task.path,
    before: opened.text,
    after,
    rows,
    report: { ...report, issues: readIssues(opened.text), waiting },
  }
}

/** The words after `canon tasks place <row>` that land a row where the split could not. */
function upNextFlags(waiting: string, after?: string): string {
  const position = after === undefined ? '' : ` --after ${after}`
  return `--group up-next${position} --waiting ${waiting}`
}

/** Whether the task is parked, by its file or by an old board's `backlog.md` line. */
async function isOnBacklog(root: string, stem: string): Promise<boolean> {
  if (locateTask(root, stem)?.parked) return true

  return (await readBacklogLines(root)).some((row) => row.stem === stem)
}

/** Parks one new row, or answers the command that does when the move is refused. */
async function parkRow(root: string, row: FiledRow): Promise<SplitRow> {
  const note = 'parked beside it'
  if (locateTask(root, row.stem)?.parked) {
    return { ...row, board: { placed: true, note } }
  }

  const parked = await moveToBacklog(root, row.stem)
  if (parked.ok) {
    return { ...row, path: parked.path, board: { placed: true, note } }
  }

  const next = `canon tasks place ${row.stem} --group backlog`
  return { ...row, board: { placed: false, note: parked.message, next } }
}

/**
 * Puts each new row under the task's own with the same `Waiting on` cell, since
 * whatever held the task holds every slice of it until a person says otherwise.
 * A parked task's rows are parked beside it for the same reason.
 */
async function placeRows(
  root: string,
  stem: string,
  rows: readonly FiledRow[],
): Promise<Pick<SplitSuccess, 'rows' | 'board'>> {
  const promotion = await promoteOnLink(root, stem)
  const isParked = await isOnBacklog(root, stem)
  const ordering = await readOrdering(root)
  const board = 'ok' in ordering ? undefined : ordering
  const lead = board && findRow(board, stem)
  const waiting = lead?.row.waiting?.trim() || PLANNED_WAITING
  const tooLong = checkWaiting(waiting)?.message

  let anchor = stem
  const settle = async (row: string): Promise<SplitPlacement> => {
    const found = board && findRow(board, row)
    if (found) {
      if (found.group === 'Up next') anchor = row
      return { placed: true, note: `already under ${found.group}` }
    }

    const place = `canon tasks place ${row}`
    if (lead?.group !== 'Up next') {
      const flags = upNextFlags(shellQuote(PLANNED_WAITING))
      const note = `${stem} has no row under Up next to sit beside.`
      return { placed: false, note, next: `${place} ${flags}` }
    }
    if (tooLong !== undefined) {
      const flags = upNextFlags('"<what it waits on>"', stem)
      return { placed: false, note: tooLong, next: `${place} ${flags}` }
    }

    const position = { after: anchor }
    const written = await placeTask(root, row, 'Up next', { waiting, position })
    if (!written.ok) {
      const next = `${place} ${upNextFlags(shellQuote(waiting), stem)}`
      return { placed: false, note: written.message, next }
    }

    const note = `placed under ${anchor}`
    anchor = row
    return { placed: true, note }
  }

  const placed: SplitRow[] = []
  for (const row of rows) {
    const hasRow = board && findRow(board, row.stem)
    placed.push(
      isParked && !lead && !hasRow
        ? await parkRow(root, row)
        : { ...row, board: await settle(row.stem) },
    )
  }
  if (lead) return { rows: placed, board: promotion }

  const unplaced = { moved: false, from: undefined }
  return {
    rows: placed,
    board: isParked
      ? { ...unplaced, note: 'on the backlog' }
      : {
          ...unplaced,
          note: 'no row on the board',
          next: `canon tasks place ${stem} ${upNextFlags(shellQuote(PLANNED_WAITING))}`,
        },
  }
}

/**
 * Files each plan but one as a row of its own, then trims the task to the plan
 * it keeps. The trim comes last, so a stop leaves the task whole and a second
 * run skips each plan that already has a row and finishes.
 */
export async function splitTask(
  root: string,
  stem: string,
  {
    keep,
    today = new Date().toISOString().slice(0, 10),
    beforeTrim,
  }: SplitOptions = {},
): Promise<SplitOutcome> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${relative(root, dir)}.`)
  }

  const filed = await withBoardLock<Filed | SplitRefused>(
    orderingPath(root),
    () => fileLocked(root, stem, keep, today),
  )
  if (!filed.ok) return filed

  const { rows, board } = await placeRows(root, stem, filed.rows)
  await beforeTrim?.()

  const { path } = filed
  const trimmed = await withBoardLock<{ readonly ok: true } | SplitRefused>(
    orderingPath(root),
    async () => {
      if ((await readFile(path, 'utf8')) !== filed.before) {
        return refuse(
          'task-changed',
          `${stem} changed while its other plans were filed, so it still links them all. Run the same command again to finish.`,
          rows.map((row) => row.stem),
        )
      }
      await writeFile(path, filed.after)
      return { ok: true }
    },
  )
  if (!trimmed.ok) return trimmed

  if (board.next === undefined) await rerenderRow(root, stem)

  return { ok: true, stem, path, ...filed.report, rows, board }
}
