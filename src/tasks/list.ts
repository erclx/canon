import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tasksDir } from '@/tasks/archive'
import { liveTasks } from '@/tasks/locate'
import {
  type BoardGroup,
  orderingPath,
  readBacklogLines,
  readBoard,
} from '@/tasks/validate'

/**
 * One value per board group plus the states outside them, a machine contract,
 * so `## In flight` still reports as the `Run now` scripts parse.
 */
export const READINESS_VALUES = [
  'Run now',
  'Up next',
  'Needs a plan',
  'backlog',
  'unplaced',
  'both',
] as const

const READINESS_OF: Readonly<Record<BoardGroup, Readiness>> = {
  'In flight': 'Run now',
  'Up next': 'Up next',
  'Needs a plan': 'Needs a plan',
}

export type Readiness = (typeof READINESS_VALUES)[number]

export interface ListedTask {
  readonly stem: string
  readonly readiness: Readiness
}

export interface TaskList {
  readonly ok: true
  readonly tasks: readonly ListedTask[]
}

export interface ListRefused {
  readonly ok: false
  readonly reason: 'no-board'
  readonly message: string
}

export type ListOutcome = TaskList | ListRefused

/**
 * Reports each live task file's readiness from the board and the backlog folder,
 * through the readers `validate` uses so the two verbs cannot disagree. An old
 * board's `backlog.md` counts too, and a loose file with no row is `unplaced`.
 */
export async function listTasks(root: string): Promise<ListOutcome> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return {
      ok: false,
      reason: 'no-board',
      message: `No task board at ${dir}.`,
    }
  }

  const ordering = orderingPath(root)
  const { rows } = existsSync(ordering)
    ? readBoard(await readFile(ordering, 'utf8'))
    : { rows: [] }

  const groupOf = new Map<string, BoardGroup>()
  for (const row of rows) {
    if (row.stem) groupOf.set(row.stem, row.group)
  }
  const listed = new Set((await readBacklogLines(root)).map(({ stem }) => stem))
  const tasks = await liveTasks(root)

  return {
    ok: true,
    tasks: tasks.map(({ stem, parked }) => ({
      stem,
      readiness: readinessOf(groupOf.get(stem), parked || listed.has(stem)),
    })),
  }
}

function readinessOf(
  group: BoardGroup | undefined,
  isParked: boolean,
): Readiness {
  if (group && isParked) return 'both'
  if (group) return READINESS_OF[group]
  if (isParked) return 'backlog'

  return 'unplaced'
}
