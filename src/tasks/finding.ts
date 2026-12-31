import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import {
  archiveDir,
  declinedDir,
  describeUnmatchedStem,
  listTaskStems,
  tasksDir,
} from '@/tasks/archive'
import { appendFindings, sectionSpan } from '@/tasks/fold'
import { liveTasks } from '@/tasks/locate'

export const FINDING_REFUSALS = [
  'no-board',
  'no-match',
  'ambiguous',
  'bad-input',
  'no-source',
] as const

export type FindingRefusal = (typeof FINDING_REFUSALS)[number]

export interface FindingRefused {
  readonly ok: false
  readonly reason: FindingRefusal
  readonly message: string
  readonly detail: readonly string[]
}

export interface FindingAdded {
  readonly ok: true
  /** `unchanged` when the section already held this exact line. */
  readonly action: 'added' | 'unchanged'
  readonly stem: string
  readonly path: string
  /** The line as the task carries it, its label included. */
  readonly line: string
}

export type FindingOutcome = FindingAdded | FindingRefused

export interface FindingLabel {
  /** Who saw it, undefined when the caller could not name the session. */
  readonly source: string | undefined
  /** `YYYY-MM-DD`. */
  readonly date: string
}

function refuse(
  reason: FindingRefusal,
  message: string,
  detail: readonly string[] = [],
): FindingRefused {
  return { ok: false, reason, message, detail }
}

/** One finding as a task writes it, opening on its bold source-and-date label. */
export const findingLine = (
  text: string,
  source: string,
  date: string,
): string => `- **${source}, ${date}:** ${text}`

interface NamedTask {
  readonly stem: string
  readonly path: string
}

/** Every task on disk, the live ones first, since a finding can land after a task closed. */
async function everyTask(root: string): Promise<{
  readonly live: readonly NamedTask[]
  readonly closed: readonly NamedTask[]
}> {
  const folders = await Promise.all(
    [archiveDir(root), declinedDir(root)].map(async (dir) =>
      (existsSync(dir) ? await listTaskStems(dir) : []).map((stem) => ({
        stem,
        path: join(dir, `${stem}.md`),
      })),
    ),
  )
  return { live: await liveTasks(root), closed: folders.flat() }
}

/**
 * Adds one dated line under a task's `## Findings`, wherever the task sits, and
 * makes the section when it is missing.
 */
export async function addFinding(
  root: string,
  name: string,
  text: string,
  { source, date }: FindingLabel,
): Promise<FindingOutcome> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${relative(root, dir)}.`)
  }

  const body = text.trim()
  if (body === '' || body.includes('\n')) {
    return refuse(
      'bad-input',
      'A finding is one non-empty line. Join its lines, or add one finding for each.',
    )
  }
  if (source === undefined) {
    return refuse(
      'no-source',
      'No live session names who saw this. Pass --from <source>.',
    )
  }
  if (source.trim() === '' || /[*\n]/.test(source)) {
    return refuse(
      'bad-input',
      'A source is one line of text carrying no asterisk. Pass a name to --from.',
      [source],
    )
  }

  const { live, closed } = await everyTask(root)
  const task = [...live, ...closed].find(({ stem }) => stem === name)
  if (!task) {
    const { reason, message, detail } = describeUnmatchedStem(
      [
        ...live.map(({ stem }) => stem),
        // Listed only on a match, since an archive runs to hundreds of names.
        ...closed
          .map(({ stem }) => stem)
          .filter((stem) => stem.startsWith(name)),
      ],
      name,
    )
    return refuse(reason, message, detail)
  }

  const { stem, path } = task
  const line = findingLine(body, source.trim(), date)
  const held = await readFile(path, 'utf8')
  const section = sectionSpan(held, 'Findings')
  if (
    section &&
    held.split('\n').slice(section.start, section.end).includes(line)
  ) {
    return { ok: true, action: 'unchanged', stem, path, line }
  }

  await writeFile(path, appendFindings(held, [line]))
  return { ok: true, action: 'added', stem, path, line }
}
