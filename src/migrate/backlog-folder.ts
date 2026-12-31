import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  archiveDir,
  declinedDir,
  rebaseRelativeLinks,
  regenTaskIndexes,
  type RelinkFailure,
  removePriorityRow,
  tasksDir,
} from '@/tasks/archive'
import { type BoardRefused, withBoardLock } from '@/tasks/board'
import { appendFindings } from '@/tasks/fold'
import { backlogDir, locateTask } from '@/tasks/locate'
import { relinkTasks, relocateTask } from '@/tasks/relocate'
import { backlogPath, orderingPath } from '@/tasks/validate'
import { linkedTask } from '@/tasks/validate/read-board'

const NOTE_LABEL = 'Backlog note'

/** A bullet past this reads as a paragraph, per `claude/skills/task-create/references/tasks.md`. */
const BULLET_LIMIT = 200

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
      readonly moved: number
      /** Task files whose links to a moved task could not be rewritten. */
      readonly failed: readonly RelinkFailure[]
    }
  | { readonly ok: false; readonly message: string }

/** The list's own text, which is a bullet with its wrapped lines or one line of prose. */
function readEntries(text: string): string[] {
  const body = text.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '')
  const entries: string[] = []

  for (const line of body.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || /^# |^Unordered\./.test(trimmed)) continue

    const isWrapped = /^\s/.test(line) && entries.length > 0
    if (isWrapped && linkOf(trimmed)?.stem === undefined) {
      entries.push(`${entries.pop()} ${trimmed.replace(/^[-*] /, '')}`)
    } else {
      entries.push(trimmed)
    }
  }

  return entries
}

interface EntryLink {
  readonly stem: string | undefined
  readonly note: string
}

/** The task a bullet's first link names and the words around that link, undefined for any other line. */
function linkOf(entry: string): EntryLink | undefined {
  const match = /^[-*]\s+(.*?)\[[^\]]*\]\(([^)]+)\)(.*)$/.exec(entry)
  if (!match) return undefined

  const [, before, target, after] = match
  const words = [before.trim(), after.replace(/^[\s:;,.–—-]+/, '').trim()]
  return {
    stem: linkedTask(target.trim()),
    note: words.filter((part) => part !== '').join(' '),
  }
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
  const path = backlogPath(root)
  if (!existsSync(path)) return { pending: false, moves: [], refusals: [] }

  const ordering = orderingPath(root)
  const [text, board] = await Promise.all([
    readFile(path, 'utf8'),
    existsSync(ordering) ? readFile(ordering, 'utf8') : '',
  ])
  const notes = new Map<string, string[]>()
  const refusals: BacklogRefusal[] = []

  for (const line of readEntries(text)) {
    const link = linkOf(line)
    if (link?.stem === undefined) {
      const message =
        'names no task, so its text would be lost with the list. Move it into a task or delete it.'
      refusals.push({ line, message })
      continue
    }

    const { stem, note } = link
    if (!locateTask(root, stem)) {
      refusals.push({ line, message: missing(root, stem) })
    } else if (removePriorityRow(board, stem).removed) {
      refusals.push({
        line,
        message: `names ${stem}, which also holds a row on the board. Run canon tasks place ${stem} with the group it belongs to.`,
      })
    } else {
      notes.set(stem, [...(notes.get(stem) ?? []), ...(note ? [note] : [])])
    }
  }

  return {
    pending: true,
    moves: [...notes].map(([stem, held]) => ({
      stem,
      note: held.length > 0 ? held.join(' ') : undefined,
    })),
    refusals,
  }
}

/** A note as it reads whatever folder its links are written from. */
function plain(text: string): string {
  return text.replace(/\]\([^)]*\)/g, ']')
}

/** Adds the note under `## Findings`, unless an earlier run that stopped already did. */
function withNote(text: string, note: string, date: string): string {
  const finding = `**${NOTE_LABEL}, ${date}:** ${note}`
  if (plain(text).includes(plain(finding))) return text

  return appendFindings(text, [
    finding.length > BULLET_LIMIT ? finding : `- ${finding}`,
  ])
}

/** The day an earlier run stamped on the parked copy, so a later one writes the same text. */
async function notedOn(path: string): Promise<string | undefined> {
  if (!existsSync(path)) return undefined
  const pattern = new RegExp(`\\*\\*${NOTE_LABEL}, (\\d{4}-\\d{2}-\\d{2}):`)
  return pattern.exec(await readFile(path, 'utf8'))?.[1]
}

async function parkOne(
  root: string,
  { stem, note }: BacklogMove,
  today: string,
) {
  const dir = backlogDir(root)
  const parked = join(dir, `${stem}.md`)
  const date = (await notedOn(parked)) ?? today
  const moved = await relocateTask(root, stem, 'backlog', {
    revise: (text) => (note ? withNote(text, note, date) : text),
  })
  if (!moved.ok || moved.moved || !note) return moved

  const text = await readFile(parked, 'utf8')
  const noted = withNote(
    text,
    rebaseRelativeLinks(note, tasksDir(root), dir),
    date,
  )
  if (noted !== text) await writeFile(parked, noted)
  return moved
}

/**
 * Moves every listed task into the backlog folder with its line's note, then
 * deletes the list. The list goes last, so a stop anywhere leaves a plan the
 * same call finishes.
 */
export async function applyBacklogFolder(
  root: string,
  plan: BacklogFolderPlan,
  today: string,
): Promise<BacklogFolderResult> {
  if (plan.refusals.length > 0) {
    return { ok: false, message: 'A line was refused, so nothing moved.' }
  }

  const ordering = orderingPath(root)
  const applied = await withBoardLock<
    Extract<BacklogFolderResult, { ok: true }> | BoardRefused
  >(ordering, async () => {
    let moved = 0
    const failed: RelinkFailure[] = []

    for (const move of plan.moves) {
      const parked = await parkOne(root, move, today)
      if (!parked.ok) return parked
      if (parked.moved) moved += 1
      failed.push(...parked.failed)
    }

    if (existsSync(ordering)) {
      const text = await readFile(ordering, 'utf8')
      const relinked = relinkTasks(root, text)
      if (relinked !== text) await writeFile(ordering, relinked)
    }

    await rm(backlogPath(root), { force: true })
    await regenTaskIndexes(root)
    return { ok: true, moved, failed }
  })

  return applied.ok ? applied : { ok: false, message: applied.message }
}
