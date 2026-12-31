import { existsSync } from 'node:fs'
import { shellQuote } from '@/cli/shell-quote'
import {
  archivedTasks,
  archiveDir,
  type ArchiveRefusal,
  checkArchive,
  listTaskStems,
  matchByPullRequest,
  stoppedArchives,
} from '@/tasks/archive'

/** Where the board stands on one merged pull request. `next` is the archive command to run. */
export type TaskSettlement =
  | { readonly state: 'archived'; readonly tasks: readonly string[] }
  | {
      readonly state: 'ready'
      readonly tasks: readonly string[]
      readonly next: string
    }
  | {
      readonly state: 'blocked'
      /** Several stems only on `ambiguous`, where no one task can be picked. */
      readonly tasks: readonly string[]
      readonly reason: ArchiveRefusal
      readonly message: string
      /** Refuses the same way until the reason is cleared. */
      readonly next: string
    }
  | { readonly state: 'no-task' }
  | { readonly state: 'no-board' }
  | { readonly state: 'unread'; readonly message: string }

/**
 * Names the task a merged pull request leaves behind and what settles it,
 * moving nothing. `root` is the main worktree, where the board lives. It never
 * throws, since its caller has already merged.
 */
export async function settleTask(
  root: string,
  number: number,
): Promise<TaskSettlement> {
  try {
    return await readSettlement(root, number)
  } catch (error) {
    return {
      state: 'unread',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

async function readSettlement(
  root: string,
  number: number,
): Promise<TaskSettlement> {
  const next = `canon tasks archive --pull-request ${number} --root ${shellQuote(root)}`
  const check = await checkArchive(root, { kind: 'pull-request', number })
  if (check.ok) return { state: 'ready', tasks: [check.task.stem], next }

  const { reason, message, detail } = check.refusal
  if (reason === 'no-board') return { state: 'no-board' }
  if (reason === 'no-match') return readArchived(root, number, next)

  return {
    state: 'blocked',
    tasks: check.task ? [check.task.stem] : detail,
    reason,
    message,
    next,
  }
}

async function readArchived(
  root: string,
  number: number,
  next: string,
): Promise<TaskSettlement> {
  const dir = archiveDir(root)
  if (!existsSync(dir)) return { state: 'no-task' }

  const matched = await matchByPullRequest(
    archivedTasks(root, await listTaskStems(dir)),
    number,
  )
  const tasks = matched.map(({ stem }) => stem)
  if (tasks.length === 0) return { state: 'no-task' }

  const stopped = await stoppedArchives(root)
  const left = tasks.filter((stem) => stopped.includes(stem))
  return left.length > 0
    ? { state: 'ready', tasks: left, next }
    : { state: 'archived', tasks }
}
