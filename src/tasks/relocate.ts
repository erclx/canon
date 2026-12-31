import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { INDEX_FILE } from '@/indexes/walk'
import {
  rebaseRelativeLinks,
  regenTaskIndexes,
  type RelinkFailure,
  repointInboundLinks,
  repointLinks,
  tasksDir,
} from '@/tasks/archive'
import { backlogDir, locateTask } from '@/tasks/locate'
import { linkedTask } from '@/tasks/validate/read-board'

const NEW_INDEX = `---
title: Backlog
subtitle: Tasks nobody is scheduling, unordered, each rising to the board when it becomes near-term
---
`

export interface Relocated {
  readonly ok: true
  /** False when the file already sat where it was sent. */
  readonly moved: boolean
  readonly path: string
  /** Task files whose links to the moved one could not be rewritten. */
  readonly failed: readonly RelinkFailure[]
}

/** Both folders hold the task and the two texts disagree, so neither can be dropped. */
export interface CopiesDiffer {
  readonly ok: false
  readonly reason: 'copies-differ'
  readonly message: string
  readonly detail: readonly string[]
}

export interface RelocateOptions {
  /** Edits the text on its way over, with its links still written from the old folder. */
  readonly revise?: (text: string) => string
}

/**
 * Moves a task's file between the board and the backlog folder, rewriting the
 * links in it and to it. The new copy is whole before the old one goes, so a
 * stop leaves two copies that agree, and running the move again finishes it.
 */
export async function relocateTask(
  root: string,
  stem: string,
  to: 'board' | 'backlog',
  { revise = (text) => text }: RelocateOptions = {},
): Promise<Relocated | CopiesDiffer> {
  const [target, source] =
    to === 'board'
      ? [tasksDir(root), backlogDir(root)]
      : [backlogDir(root), tasksDir(root)]
  const path = join(target, `${stem}.md`)
  const old = join(source, `${stem}.md`)
  if (!existsSync(old)) {
    await settleTaskIndexes(root)
    return { ok: true, moved: false, path, failed: [] }
  }

  const rebased = rebaseRelativeLinks(
    revise(await readFile(old, 'utf8')),
    source,
    target,
  )
  // A link the task holds to itself still names the old folder after the rebase.
  const { text } = repointLinks(rebased, target, old, path)

  if (existsSync(path)) {
    if ((await readFile(path, 'utf8')) !== text) {
      return {
        ok: false,
        reason: 'copies-differ',
        message: `${stem} has two files that differ, ${old} and ${path}. Keep the one that is right, delete the other, and run this again.`,
        detail: [old, path],
      }
    }
  } else {
    await writeWhole(path, text)
  }

  const { failed } = await repointInboundLinks(root, old, path)
  await rm(old)
  await settleTaskIndexes(root)

  return { ok: true, moved: true, path, failed }
}

/** Writes beside the destination and renames over, so no reader meets half a file. */
async function writeWhole(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const partial = `${path}.partial`
  await writeFile(partial, text)
  await rename(partial, path)
}

/**
 * Regenerates both indexes, giving the backlog folder one where it has none. A
 * move that finds its file already there runs this too, since an earlier run may
 * have stopped short of it.
 */
export async function settleTaskIndexes(root: string): Promise<void> {
  const dir = backlogDir(root)
  const index = join(dir, INDEX_FILE)
  if (existsSync(dir) && !existsSync(index)) await writeFile(index, NEW_INDEX)
  await regenTaskIndexes(root)
}

/**
 * Points each link a board line holds to a live task at the folder its file sits
 * in now. A link to an archived task, or to anything else, is left as written.
 */
export function relinkTasks(root: string, line: string): string {
  return line.replace(/\]\(([^)\s]+)\)/g, (whole, target: string) => {
    const stem = linkedTask(target)
    const task = stem === undefined ? undefined : locateTask(root, stem)
    if (!task) return whole

    const at = target.indexOf('#')
    const fragment = at === -1 ? '' : target.slice(at)
    return `](${task.parked ? 'backlog/' : ''}${task.stem}.md${fragment})`
  })
}
