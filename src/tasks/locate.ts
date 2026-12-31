import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { recordDir } from '@/roots/record'
import { listTaskStems, tasksDir } from '@/tasks/archive'

/** One task file nobody has archived or declined, and the folder its links are written against. */
export interface LocatedTask {
  readonly stem: string
  readonly dir: string
  readonly path: string
  /** Whether the file sits in the backlog folder rather than loose on the board. */
  readonly parked: boolean
}

/** The folder a parked task's file sits in, which nothing creates until a task is parked. */
export function backlogDir(root: string): string {
  return recordDir(root, 'tasks', 'backlog')
}

function located(root: string, stem: string, parked: boolean): LocatedTask {
  const dir = parked ? backlogDir(root) : tasksDir(root)
  return { stem, dir, path: join(dir, `${stem}.md`), parked }
}

/** Where a parked task's file sits, asked apart from `locateTask` since a stopped move leaves a loose copy too. */
export function parkedPath(root: string, stem: string): string {
  return located(root, stem, true).path
}

/**
 * Finds a task's file by its stem, or undefined when neither folder holds it.
 * A file in both folders reads as the loose one, which `validate` reports.
 */
export function locateTask(
  root: string,
  stem: string,
): LocatedTask | undefined {
  return [located(root, stem, false), located(root, stem, true)].find(
    ({ path }) => existsSync(path),
  )
}

/** Every live task across both folders, once each and in stem order. */
export async function liveTasks(root: string): Promise<LocatedTask[]> {
  const [loose, parked] = await Promise.all(
    [tasksDir(root), backlogDir(root)].map(async (dir) =>
      existsSync(dir) ? listTaskStems(dir) : [],
    ),
  )
  const onBoard = new Set(loose)

  return [
    ...loose.map((stem) => located(root, stem, false)),
    ...parked
      .filter((stem) => !onBoard.has(stem))
      .map((stem) => located(root, stem, true)),
  ].sort((a, b) => (a.stem < b.stem ? -1 : 1))
}
