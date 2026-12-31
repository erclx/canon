import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  archiveDir,
  declinedDir,
  type RelinkFailure,
  removePriorityRow,
  tasksDir,
} from '@/tasks/archive'
import {
  type BacklogEntry,
  keepNote,
  notedOn,
  noteOf,
  readBacklogEntries,
  withNote,
} from '@/tasks/backlog-notes'
import { withBoardLock } from '@/tasks/board'
import { backlogDir, locateTask } from '@/tasks/locate'
import { relinkTasks, relocateTask, settleTaskIndexes } from '@/tasks/relocate'
import { backlogPath, orderingPath } from '@/tasks/validate'

/** One task the list parks, and what its line says beside the link. */
export interface BacklogMove {
  readonly stem: string
  readonly note: string | undefined
}

/** A line whose text would be lost with the list, since no task can take it. */
export interface BacklogRefusal {
  readonly line: string
  readonly message: string
}

export interface BacklogFolderPlan {
  /** Whether the board still holds a `backlog.md`, which `--write` deletes last. */
  readonly pending: boolean
  readonly moves: readonly BacklogMove[]
  /** Any one of these stops the whole move. */
  readonly refusals: readonly BacklogRefusal[]
}

export type BacklogFolderResult =
  | {
      readonly ok: true
      readonly plan: BacklogFolderPlan
      readonly moved: number
      /** Task files whose links to a moved task could not be rewritten. */
      readonly failed: readonly RelinkFailure[]
    }
  | {
      readonly ok: false
      /** The plan as read under the lock, undefined when the lock was never held. */
      readonly plan: BacklogFolderPlan | undefined
      readonly message: string
    }

export interface BacklogFolderOptions {
  readonly today?: string
  /** Runs once every task is parked, before the list is read a last time. */
  readonly beforeDelete?: () => Promise<void>
}

const NO_LIST: BacklogFolderPlan = { pending: false, moves: [], refusals: [] }

async function readList(root: string): Promise<string | undefined> {
  const path = backlogPath(root)
  return existsSync(path) ? readFile(path, 'utf8') : undefined
}

function missing(root: string, stem: string): string {
  const settled = [archiveDir(root), declinedDir(root)].find((dir) =>
    existsSync(join(dir, `${stem}.md`)),
  )
  return settled
    ? `names ${stem}, which already sits in ${settled}. Delete the line.`
    : `names ${stem}, and no task file carries that name. Restore the file or delete the line.`
}

/**
 * Reads what the move would do, and every line that stops it. A line's text goes
 * with the list, so anything no task can take refuses the move rather than
 * being dropped.
 */
export async function planBacklogFolder(
  root: string,
): Promise<BacklogFolderPlan> {
  const ordering = orderingPath(root)
  const [text, board] = await Promise.all([
    readList(root),
    existsSync(ordering) ? readFile(ordering, 'utf8') : '',
  ])
  if (text === undefined) return NO_LIST

  const parked = new Map<string, BacklogEntry[]>()
  const refusals: BacklogRefusal[] = []

  for (const entry of readBacklogEntries(text)) {
    const { text: line, stem } = entry
    if (stem === undefined) {
      const message =
        'names no task, so its text would be lost with the list. Move it into a task or delete it.'
      refusals.push({ line, message })
      continue
    }

    if (!locateTask(root, stem)) {
      refusals.push({ line, message: missing(root, stem) })
    } else if (removePriorityRow(board, stem).removed) {
      refusals.push({
        line,
        message: `names ${stem}, which also holds a row on the board. Run canon tasks place ${stem} with the group it belongs to.`,
      })
    } else {
      parked.set(stem, [...(parked.get(stem) ?? []), entry])
    }
  }

  return {
    pending: true,
    moves: [...parked].map(([stem, entries]) => ({
      stem,
      note: noteOf(entries),
    })),
    refusals,
  }
}

async function parkOne(
  root: string,
  { stem, note }: BacklogMove,
  today: string,
) {
  if (!note) return relocateTask(root, stem, 'backlog')

  // Read before the move, so a copy a stopped run left keeps the day it was stamped.
  const parked = join(backlogDir(root), `${stem}.md`)
  const stamped = existsSync(parked)
    ? notedOn(await readFile(parked, 'utf8'), note)
    : undefined
  const moved = await relocateTask(root, stem, 'backlog', {
    revise: (text) => withNote(text, relinkTasks(root, note), stamped ?? today),
  })

  const task = locateTask(root, stem)
  if (moved.ok && !moved.moved && task) await keepNote(root, task, note, today)
  return moved
}

/**
 * Moves every listed task into the backlog folder with its line's note, then
 * deletes the list. The list goes last, so a stop anywhere leaves a plan the
 * same call finishes, and with no list it only settles the indexes.
 */
export async function applyBacklogFolder(
  root: string,
  {
    today = new Date().toISOString().slice(0, 10),
    beforeDelete,
  }: BacklogFolderOptions = {},
): Promise<BacklogFolderResult> {
  if (!existsSync(tasksDir(root))) {
    return { ok: true, plan: NO_LIST, moved: 0, failed: [] }
  }

  const ordering = orderingPath(root)
  const applied = await withBoardLock<BacklogFolderResult>(
    ordering,
    async () => {
      // Read under the lock, since a list read before the wait may have changed.
      const list = await readList(root)
      const plan = await planBacklogFolder(root)
      if (plan.refusals.length > 0) {
        const message = 'A line was refused, so nothing moved.'
        return { ok: false, plan, message }
      }

      let moved = 0
      const failed: RelinkFailure[] = []
      for (const move of plan.moves) {
        const parked = await parkOne(root, move, today)
        if (!parked.ok) return { ok: false, plan, message: parked.message }
        if (parked.moved) moved += 1
        failed.push(...parked.failed)
      }

      if (existsSync(ordering)) {
        const text = await readFile(ordering, 'utf8')
        const relinked = relinkTasks(root, text)
        if (relinked !== text) await writeFile(ordering, relinked)
      }

      await beforeDelete?.()
      if ((await readList(root)) !== list) {
        const message =
          'backlog.md changed while its tasks were moving, so it was kept.'
        return { ok: false, plan, message }
      }
      await rm(backlogPath(root), { force: true })
      await settleTaskIndexes(root)
      return { ok: true, plan, moved, failed }
    },
  )

  return 'plan' in applied
    ? applied
    : { ok: false, plan: undefined, message: applied.message }
}
