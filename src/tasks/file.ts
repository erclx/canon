import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { shellQuote } from '@/cli/shell-quote'
import { regenOne } from '@/indexes/regen'
import { removePriorityRow, tasksDir } from '@/tasks/archive'
import {
  type BoardRefusal,
  checkRank,
  checkWaiting,
  moveToBacklog,
  placeTask,
  withBoardLock,
} from '@/tasks/board'
import { findingLine } from '@/tasks/finding'
import { CLOSING_WAITING, type FoldRefusal, readOrdering } from '@/tasks/fold'
import {
  CHECK_PREFIX,
  fileTask,
  type FromPlanRefusal,
  originLines,
  type TaskDraft,
  type TaskOrigins,
} from '@/tasks/from-plan'
import type { ListLine } from '@/tasks/list-line'
import { backlogDir } from '@/tasks/locate'
import { OUTCOME_PREFIX_PATTERN } from '@/tasks/record'
import { orderingPath } from '@/tasks/validate'
import { slugify } from '@/transcripts/metadata'

export const FILE_GROUPS = ['needs-a-plan', 'backlog'] as const

type FileGroup = (typeof FILE_GROUPS)[number]

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Openings a board reader takes as a heading, a box, a quote, a fence, or a record line. */
const READ_AS_BOARD =
  /^(?:#|>|\||[-*+] |`{3}|~{3}|(?:Plan|Groundwork|Intake|Issue|Ready|Pull request|Pending branch|Sessions|Declined):)/

export interface FileOptions extends TaskOrigins {
  readonly title: string
  /** What is wrong or missing and who it affects, on one line. */
  readonly problem: string
  readonly outcomes?: readonly string[]
  /** Outcomes only the operator can check. */
  readonly checks?: readonly string[]
  /** The operator's own words, for work no record holds. */
  readonly origin?: string
  /** One of `FILE_GROUPS`, or undefined to file the task with no row. */
  readonly group?: string
  readonly waiting?: string
  /** The file name's words, defaulting to the title's. */
  readonly slug?: string
}

export interface FileRefused {
  readonly ok: false
  readonly reason: FromPlanRefusal | BoardRefusal | FoldRefusal | 'write-failed'
  readonly message: string
  readonly detail: readonly string[]
}

export interface TaskPlaced extends ListLine {
  readonly ok: true
  readonly stem: string
  readonly path: string
  /** Each outcome as the task carries it, its prefix included. */
  readonly outcomes: readonly string[]
  /** Null for a task filed with no row. */
  readonly group: 'Needs a plan' | 'backlog' | null
  /** The row's 1-based place in its group, null off the board. */
  readonly position: number | null
  /** False when the task list could not be refreshed, so it may miss the task. */
  readonly indexed: boolean
  /** The command that places a task filed with no row. */
  readonly next?: string
}

export type FileOutcome = TaskPlaced | FileRefused

function refuse(
  reason: FileRefused['reason'],
  message: string,
  detail: readonly string[] = [],
): FileRefused {
  return { ok: false, reason, message, detail }
}

const isOneLine = (text: string): boolean =>
  text.trim() !== '' && !text.trim().includes('\n')

const prefixed = (prefix: string, text: string): string =>
  OUTCOME_PREFIX_PATTERN.test(text) ? text : `${prefix} ${text}`

/** Every text checked and shaped as the task carries it, or the first that does not read. */
function draftOf(
  root: string,
  options: FileOptions,
  date: string,
): (TaskDraft & { readonly slug: string }) | FileRefused {
  const { outcomes = [], checks = [], origin } = options
  const title = options.title.trim()
  const problem = options.problem.trim()

  if (!isOneLine(title) || /[|[\]]/.test(title)) {
    return refuse(
      'bad-input',
      'A task title is one line of text carrying no pipe or square bracket.',
      [title],
    )
  }
  if (!isOneLine(problem) || READ_AS_BOARD.test(problem)) {
    return refuse(
      'bad-input',
      'A problem is one line opening on a plain sentence, not on a list mark, a heading, or a label such as Issue:.',
      [problem],
    )
  }
  const texts = [
    ...outcomes,
    ...checks,
    ...(origin === undefined ? [] : [origin]),
  ]
  const broken = texts.filter((text) => !isOneLine(text))
  if (broken.length > 0) {
    return refuse(
      'bad-input',
      'Each --outcome, --check, and --origin is one non-empty line.',
      broken,
    )
  }

  const slug = options.slug ?? slugify(title)
  if (!SLUG.test(slug)) {
    return refuse(
      'bad-input',
      `--slug takes lowercase words joined by hyphens, not ${slug}.`,
      [slug],
    )
  }

  const origins = originLines(root, options)
  if (!Array.isArray(origins)) return origins
  if (origins.length === 0 && origin === undefined) {
    return refuse(
      'no-origin',
      "Name where this task comes from with --issue, --intake, --groundwork, or --origin and the operator's words.",
    )
  }

  return {
    slug,
    title,
    intro: problem,
    outcomes: [
      ...(outcomes.length === 0 ? [title] : outcomes).map((text) =>
        prefixed('Outcome:', text.trim()),
      ),
      ...checks.map((text) => prefixed(CHECK_PREFIX, text.trim())),
    ],
    origins,
    findings:
      origin === undefined
        ? []
        : [findingLine(origin.trim(), 'operator', date)],
  }
}

/** Tests the row the way `placeTask` will, so a refusal it can foresee costs no label. */
async function checkPlacement(
  root: string,
  slug: string,
  group: FileGroup | undefined,
  waiting: string | undefined,
): Promise<FileRefused | undefined> {
  if (group !== 'needs-a-plan') {
    return waiting === undefined
      ? undefined
      : refuse(
          'bad-input',
          '--waiting fills a cell only a row under needs-a-plan carries. Pass --group needs-a-plan or drop --waiting.',
          [waiting],
        )
  }
  if (waiting === undefined) {
    return refuse(
      'bad-input',
      'A row under needs-a-plan carries a Waiting on cell. Pass --waiting.',
    )
  }
  const bad = checkWaiting(waiting)
  if (bad) return bad

  const board = await readOrdering(root)
  if ('ok' in board) return board
  const row = { stem: slug, label: slug, waiting }
  return checkRank([...board.groups['Needs a plan'], row], slug)
}

const isFileGroup = (group: string): group is FileGroup =>
  (FILE_GROUPS as readonly string[]).includes(group)

/** Refreshes each task list and says whether every one took. */
async function refreshLists(root: string): Promise<boolean> {
  const dirs = [backlogDir(root), tasksDir(root)].filter((dir) =>
    existsSync(dir),
  )
  try {
    for (const dir of dirs) {
      const { action } = await regenOne(dir, { dryRun: false })
      if (action === 'error') return false
    }
  } catch {
    return false
  }
  return true
}

/** Takes the file back out, from whichever folder a stopped move left it in. */
async function removeTask(root: string, stem: string): Promise<void> {
  for (const dir of [tasksDir(root), backlogDir(root)]) {
    await rm(join(dir, `${stem}.md`), { force: true })
  }
}

/** Drops the row a placement wrote before it threw, which would point at no file. */
async function removeRow(root: string, stem: string): Promise<void> {
  const path = orderingPath(root)
  await withBoardLock(path, async () => {
    if (!existsSync(path)) return
    const row = removePriorityRow(await readFile(path, 'utf8'), stem)
    if (row.removed) await writeFile(path, row.text)
  })
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Undoes a filing whose placement threw, naming the task when the undo fails too. */
async function undoThrown(
  root: string,
  stem: string,
  error: unknown,
): Promise<FileRefused> {
  try {
    await removeTask(root, stem)
    await removeRow(root, stem)
    await refreshLists(root)
  } catch (failed) {
    return refuse(
      'write-failed',
      `${messageOf(error)}. Taking ${stem} back out failed too, so remove its file and row by hand: ${messageOf(failed)}`,
      [stem],
    )
  }
  return refuse('write-failed', messageOf(error))
}

async function placeFiled(
  root: string,
  stem: string,
  group: FileGroup,
  waiting: string | undefined,
) {
  return group === 'backlog'
    ? moveToBacklog(root, stem)
    : placeTask(root, stem, 'Needs a plan', { waiting })
}

/**
 * Files a task no plan describes yet and places it on the board. Every input is
 * checked before a label is claimed, and a refusal that comes later takes back
 * out the file this call wrote.
 */
export async function fileNewTask(
  root: string,
  options: FileOptions,
  date: string,
): Promise<FileOutcome> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${relative(root, dir)}.`)
  }

  const { group, waiting } = options
  if (group !== undefined && !isFileGroup(group)) {
    return refuse(
      'bad-input',
      `A task with no plan goes under ${FILE_GROUPS.join(' or ')}, not ${group}.`,
      [group],
    )
  }

  const draft = draftOf(root, options, date)
  if ('ok' in draft) return draft
  const unplaceable = await checkPlacement(root, draft.slug, group, waiting)
  if (unplaceable) return unplaceable

  const filed = await fileTask(root, draft).catch((error: unknown) =>
    refuse('write-failed', messageOf(error)),
  )
  if (!filed.ok) return filed

  const { stem, path, listed } = filed
  const { outcomes } = draft
  if (group === undefined) {
    return {
      ok: true,
      stem,
      path,
      outcomes,
      group: null,
      position: null,
      indexed: await refreshLists(root),
      ...listed,
      next: `canon tasks place ${stem} --group needs-a-plan --waiting ${shellQuote(CLOSING_WAITING)}`,
    }
  }

  const placed = await placeFiled(root, stem, group, waiting).catch(
    (error: unknown) => undoThrown(root, stem, error),
  )
  if (!placed.ok) {
    if (placed.reason !== 'write-failed') {
      await removeTask(root, stem)
      await refreshLists(root)
    }
    return placed
  }

  return {
    ok: true,
    stem,
    path: group === 'backlog' ? placed.path : path,
    outcomes,
    group: group === 'backlog' ? 'backlog' : 'Needs a plan',
    position: 'position' in placed ? placed.position : null,
    indexed: await refreshLists(root),
    ...listed,
  }
}
