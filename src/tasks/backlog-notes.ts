import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { rebaseRelativeLinks, tasksDir } from '@/tasks/archive'
import { appendFindings } from '@/tasks/fold'
import { type LocatedTask, locateTask, parkedPath } from '@/tasks/locate'
import {
  type CopiesDiffer,
  relinkTasks,
  type Relocated,
  relocateTask,
} from '@/tasks/relocate'
import { linkedTask } from '@/tasks/validate/read-board'

const NOTE_LABEL = 'Backlog note'

/** A bullet past this reads as a paragraph, per `claude/skills/task-create/references/tasks.md`. */
const BULLET_LIMIT = 200

/** Every heading and opening sentence canon has put in a `backlog.md`, so no other words are taken for its own. */
const OWN_TEXT =
  /^(?:# Backlog$|Unordered\.(?: Nothing here is scheduled(?:, and a task rises to `priority\.md` when it becomes near-term)?\.)?(?=\s|$))/

/** One bullet of a `backlog.md` with its wrapped lines, or one line of prose. */
export interface BacklogEntry {
  readonly text: string
  /** The task the bullet's first link names, undefined when it names none. */
  readonly stem: string | undefined
  /** The words beside that link, links written from the board folder. */
  readonly note: string
  /** The entry's lines in the file, counted from zero. */
  readonly lines: readonly number[]
}

/** The task a bullet's first link names and the words around that link, undefined for any other line. */
function linkOf(text: string): Pick<BacklogEntry, 'stem' | 'note'> | undefined {
  const match = /^[-*]\s+(.*?)\[[^\]]*\]\(([^)]+)\)(.*)$/.exec(text)
  if (!match) return undefined

  const [, before, target, after] = match
  const words = [before.trim(), after.replace(/^[\s:;,.–—-]+/, '').trim()]
  return {
    stem: linkedTask(target.trim()),
    note: words.filter((part) => part !== '').join(' '),
  }
}

/** Reads everything a person wrote in a `backlog.md`, leaving out the frontmatter and canon's own text. */
export function readBacklogEntries(text: string): BacklogEntry[] {
  const frontmatter = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text)?.[0] ?? ''
  const opensAt = frontmatter.split('\n').length - 1
  const read: { text: string; lines: number[] }[] = []

  for (const [at, line] of text.split('\n').entries()) {
    const isIndented = /^\s/.test(line)
    const words = (isIndented ? line : line.replace(OWN_TEXT, '')).trim()
    if (at < opensAt || words === '') continue

    const last = read.at(-1)
    if (last && isIndented && linkOf(words)?.stem === undefined) {
      last.text += ` ${words.replace(/^[-*] /, '')}`
      last.lines.push(at)
    } else {
      read.push({ text: words, lines: [at] })
    }
  }

  return read.map((entry) => ({
    ...entry,
    stem: undefined,
    note: '',
    ...linkOf(entry.text),
  }))
}

/** The words every entry about one task holds, undefined when none holds more than its link. */
export function noteOf(entries: readonly BacklogEntry[]): string | undefined {
  const notes = entries.map(({ note }) => note).filter((note) => note !== '')
  return notes.length > 0 ? notes.join(' ') : undefined
}

export function withoutEntries(
  text: string,
  entries: readonly BacklogEntry[],
): string {
  const dropped = new Set(entries.flatMap(({ lines }) => lines))
  return text
    .split('\n')
    .filter((_, at) => !dropped.has(at))
    .join('\n')
}

/** A note as it reads whatever folder its links are written from. */
function plain(text: string): string {
  return text.replace(/\]\((?:[^)/]*\/)*([^)]*)\)/g, ']($1)')
}

const DATED_NOTE = new RegExp(
  `^(?:- )?\\*\\*${NOTE_LABEL}, (\\d{4}-\\d{2}-\\d{2}):\\*\\* (.*)$`,
)

/** The day the text already carries this note under, undefined when it does not hold it. */
export function notedOn(text: string, note: string): string | undefined {
  return text
    .split('\n')
    .map((line) => DATED_NOTE.exec(line))
    .find((match) => match && plain(match[2]) === plain(note))?.[1]
}

/** Adds the note under `## Findings`, unless an earlier run that stopped already did. */
export function withNote(text: string, note: string, date: string): string {
  if (notedOn(text, note) !== undefined) return text

  const finding = `**${NOTE_LABEL}, ${date}:** ${note}`
  return appendFindings(text, [
    finding.length > BULLET_LIMIT ? finding : `- ${finding}`,
  ])
}

/** Writes the note into the task's own file, its links pointed at where each task sits now. */
export async function keepNote(
  root: string,
  task: LocatedTask,
  note: string,
  today: string,
): Promise<void> {
  const text = await readFile(task.path, 'utf8')
  const linked = rebaseRelativeLinks(
    relinkTasks(root, note),
    tasksDir(root),
    task.dir,
  )
  const noted = withNote(text, linked, today)
  if (noted !== text) await writeFile(task.path, noted)
}

/**
 * Moves a task's file to the backlog folder with the note its old line holds. A
 * stopped run can leave a noted copy there beside the loose file, so the note is
 * written the same way, date included, for the two to agree.
 */
export async function parkTask(
  root: string,
  stem: string,
  note: string | undefined,
  today: string,
): Promise<Relocated | CopiesDiffer> {
  if (!note) return relocateTask(root, stem, 'backlog')

  const parked = parkedPath(root, stem)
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
