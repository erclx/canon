import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { readGroupRow } from '@/intake/bundles'
import { type IntakeRefused, openFolder } from '@/intake/folder'
import { answeredCall, type Call, INDEX_FILE } from '@/intake/items'
import { itemKey, readClusterFiles } from '@/intake/overview'
import { linesOutsideFences } from '@/markdown/scan'
import {
  archiveDir,
  declinedDir,
  listTaskStems,
  tasksDir,
} from '@/tasks/archive'
import { readIssues } from '@/tasks/closes'

/** The parenthesis an item heading closes on, holding its issue numbers and perhaps a word on which part. */
const HEADING_ISSUES = /\((#\d+\b[^()]*)\)\s*$/

export interface IssueItem {
  readonly cluster: string
  readonly label: string
  readonly title: string
  readonly call: Call
  readonly holds: boolean
}

export interface IssueTask {
  readonly stem: string
  readonly path: string
  readonly state: 'live' | 'shipped' | 'declined'
  readonly holds: boolean
}

export interface IssueHold {
  readonly issue: number
  /** Whether any item or task below still holds the issue open. */
  readonly held: boolean
  readonly items: readonly IssueItem[]
  readonly tasks: readonly IssueTask[]
}

export interface IssuesRead {
  readonly ok: true
  readonly slug: string
  readonly issues: readonly IssueHold[]
}

interface CitingTask extends IssueTask {
  readonly issues: readonly number[]
}

async function readTasks(
  root: string,
  dir: string,
  state: IssueTask['state'],
): Promise<CitingTask[]> {
  if (!existsSync(dir)) return []

  return Promise.all(
    (await listTaskStems(dir)).map(async (stem) => {
      const path = join(dir, `${stem}.md`)
      return {
        stem,
        path: relative(root, path),
        state,
        holds: state === 'live',
        issues: readIssues(await readFile(path, 'utf8')),
      }
    }),
  )
}

/** The agreed group each item sits in, by name, since one task ships a whole group. */
async function readGroups(folder: string): Promise<Map<string, string>> {
  const path = join(folder, INDEX_FILE)
  if (!existsSync(path)) return new Map()

  const rows = linesOutsideFences(await readFile(path, 'utf8')).map(
    readGroupRow,
  )
  return new Map(
    rows.flatMap((row) => {
      if (!row || 'failed' in row || !row.agreed) return []
      const { name } = row
      if (name === undefined) return []
      return row.refs.flatMap(({ file, labels }) =>
        labels.map((label) => [itemKey(file, label), name] as const),
      )
    }),
  )
}

function headingIssues(title: string): number[] {
  const cited = HEADING_ISSUES.exec(title)?.[1] ?? ''
  return [
    ...new Set([...cited.matchAll(/#(\d+)/g)].map((match) => Number(match[1]))),
  ]
}

/**
 * Pairs each issue an item heading cites with that item's answer and with the
 * tasks whose `Issue:` line carries it, reading the folder and the board alone.
 *
 * An accepted item stops holding once as many tasks cite the issue as its
 * accepted items need, counting a group as one. Which task took which item is
 * written nowhere, so short of that count every accepted item still holds.
 */
export async function readFolderIssues(
  root: string,
  slug: string,
): Promise<IssuesRead | IntakeRefused> {
  const folder = await openFolder(root, slug)
  if (typeof folder !== 'string') return folder

  const [clusters, groups, ...boards] = await Promise.all([
    readClusterFiles(folder),
    readGroups(folder),
    readTasks(root, tasksDir(root), 'live'),
    readTasks(root, archiveDir(root), 'shipped'),
    readTasks(root, declinedDir(root), 'declined'),
  ])
  const tasks = boards.flat()

  const cited = clusters.flatMap(({ name, items }) =>
    items.flatMap((item) =>
      headingIssues(item.title).map((issue) => ({
        issue,
        cluster: name,
        label: item.label,
        title: item.title,
        call: answeredCall(item),
      })),
    ),
  )

  const numbers = [...new Set(cited.map(({ issue }) => issue))].sort(
    (a, b) => a - b,
  )
  const issues = numbers.map((issue): IssueHold => {
    const own = cited.filter((entry) => entry.issue === issue)
    const citing = tasks
      .filter((task) => task.issues.includes(issue))
      .map(({ stem, path, state, holds }) => ({ stem, path, state, holds }))

    const isAccepted = (call: Call) => call === 'plan' || call === 'other'
    const units = new Set(
      own
        .filter(({ call }) => isAccepted(call))
        .map(({ cluster, label }) => {
          const key = itemKey(cluster, label)
          return groups.get(key) ?? key
        }),
    )
    const filed = citing.filter(({ state }) => state !== 'declined').length

    const items = own.map(({ cluster, label, title, call }) => ({
      cluster,
      label,
      title,
      call,
      holds: call !== 'decline' && !(isAccepted(call) && filed >= units.size),
    }))

    return {
      issue,
      held: [...items, ...citing].some(({ holds }) => holds),
      items,
      tasks: citing,
    }
  })

  return { ok: true, slug: basename(folder), issues }
}
