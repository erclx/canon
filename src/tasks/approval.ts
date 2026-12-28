import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { listClusters } from '@/intake/folder'
import { readItems } from '@/intake/items'
import { linesOutsideFences } from '@/markdown/scan'
import { recordDir } from '@/roots/record'
import {
  listTaskStems,
  readPlanTargets,
  resolveLivePlan,
  tasksDir,
} from '@/tasks/archive'

/** The one wording for a plan the operator read, being a session name and perhaps their quoted words. */
const PLAIN_APPROVAL = /^operator, \d{4}-\d{2}-\d{2}, in ([^,/`]+)(?:, ".*")?$/
const OPENS_ON_ARTICLE = /^(?:the|their|this|that|its|an?)\s/i
const CITED_FOLDER = /\bintake\/(\d+-[\w.-]+)\/00-overview\.md\b/

/** Any marks may surround the word, so a line typed another way refuses. A bullet of prose opening on it is no reach. */
const REACH_ROW = /^[^a-z]*reach\b(?:\W*:|.*\boperator\b)/i
const REACH_LINE =
  /^-\s+Reach:\s+(rows|plans|builds), covering (\d+) items?, agreed by the operator on (\d{4}-\d{2}-\d{2})$/

const WEIGHT_HEADING = /^(?:##\s+Weight|\*\*Weight:\*\*)\s*$/
const WEIGHT_LINE = /^-\s+\*\*Weight:\*\*\s*(.*)$/

export type Reach = 'rows' | 'plans' | 'builds'

export interface ReachLine {
  readonly reach: Reach
  readonly covers: number
  readonly date: string
}

export function isReach(value: string): value is Reach {
  return value === 'rows' || value === 'plans' || value === 'builds'
}

/**
 * Whether the operator approved the plan itself. A name holding an intake
 * folder's is a yes to the intake, whatever words stand around it.
 */
export function isPlainApproval(root: string, approved: string): boolean {
  const name = PLAIN_APPROVAL.exec(approved)?.[1]
  if (name === undefined || OPENS_ON_ARTICLE.test(name)) return false

  return !name
    .split(/\s+/)
    .some((word) => existsSync(recordDir(root, 'intake', word)))
}

function readWeight(text: string): string | undefined {
  const lines = linesOutsideFences(text).map((line) => line.trim())
  const heading = lines.findIndex((line) => WEIGHT_HEADING.test(line))
  if (heading === -1) return undefined

  const after = lines.slice(heading + 1)
  const end = after.findIndex((line) => line.startsWith('## '))
  const section = end === -1 ? after : after.slice(0, end)

  return section
    .map((line) => WEIGHT_LINE.exec(line)?.[1].trim())
    .find((value) => value !== undefined)
}

/**
 * The newest reach an overview records, by date and then by position. One
 * unreadable `Reach:` row leaves the whole answer unread, since it may be the
 * operator narrowing the line above it.
 */
export function readReach(
  overview: string,
): ReachLine | 'unreadable' | undefined {
  let newest: ReachLine | undefined

  for (const raw of linesOutsideFences(overview)) {
    const line = raw.trim()
    if (!REACH_ROW.test(line)) continue

    const match = REACH_LINE.exec(line)
    if (!match || !isReach(match[1])) return 'unreadable'
    if (!newest || match[3] >= newest.date) {
      newest = { reach: match[1], covers: Number(match[2]), date: match[3] }
    }
  }

  return newest
}

/** The intake folders named on the `Intake:` line of every live task linking this plan. */
async function linkedIntakes(root: string, plan: string): Promise<string[]> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) return []

  const tasks = await Promise.all(
    (await listTaskStems(dir)).map((stem) =>
      readFile(join(dir, `${stem}.md`), 'utf8'),
    ),
  )

  return tasks
    .filter((text) =>
      readPlanTargets(text).some(
        (target) => resolveLivePlan(target, dir, root) === plan,
      ),
    )
    .flatMap((text) => linesOutsideFences(text))
    .filter((line) => line.startsWith('Intake:'))
    .flatMap((line) =>
      [...line.matchAll(/\bintake\/([\w.-]+)/g)].map((match) => match[1]),
    )
}

async function readFolderReach(
  root: string,
  folder: string,
): Promise<ReachLine | 'unreadable' | undefined> {
  const overview = recordDir(root, 'intake', folder, '00-overview.md')
  if (!existsSync(overview)) return undefined

  return readReach(await readFile(overview, 'utf8'))
}

async function countItems(root: string, folder: string): Promise<number> {
  const dir = recordDir(root, 'intake', folder)
  const files = await Promise.all(
    (await listClusters(dir)).map((name) => readFile(join(dir, name), 'utf8')),
  )

  return files.reduce((total, text) => total + readItems(text).length, 0)
}

/**
 * Why a plan waits on the operator over how far their yes to its intake goes,
 * or `null` when it does not. An operator who recorded a reach is owed an
 * approval on every plan from that intake, and anything unread refuses.
 */
export async function reachRefusal(
  root: string,
  plan: { readonly path: string; readonly text: string },
  approved: string | null,
  openCalls: number,
): Promise<string | null> {
  const intakes = await linkedIntakes(root, plan.path)

  if (approved === null) {
    for (const folder of intakes) {
      if ((await readFolderReach(root, folder)) === undefined) continue

      return `comes from intake \`${folder}\`, which records how far the operator's yes goes, and carries no \`Approved:\` line under it.`
    }
    return null
  }

  if (isPlainApproval(root, approved)) return null

  const folder = CITED_FOLDER.exec(approved)?.[1]
  if (!folder) {
    return 'carries an approval that names neither the session the operator gave it in nor a `.canon/intake/<nn>-<slug>/00-overview.md`.'
  }

  const weight = readWeight(plan.text)
  if (weight !== 'light') {
    return `cites a reach, which covers a light plan alone, and this one reads ${weight ?? 'no weight'}. The operator approves it in session.`
  }

  if (openCalls > 0) {
    return 'cites a reach, which covers no plan with a question still waiting on the operator.'
  }

  const newest = await readFolderReach(root, folder)
  if (newest === undefined) {
    return `cites a reach intake \`${folder}\` never recorded.`
  }
  if (newest === 'unreadable') {
    return `cites intake \`${folder}\`, whose overview holds a \`Reach:\` line that cannot be read.`
  }
  if (newest.reach !== 'builds') {
    return `cites intake \`${folder}\`, whose newest reach stops at ${newest.reach}.`
  }

  const items = await countItems(root, folder)
  if (items !== newest.covers) {
    return `cites intake \`${folder}\`, whose reach covered ${newest.covers} items and which now holds ${items}. The operator says again how far their yes goes.`
  }

  if (!intakes.includes(folder)) {
    return `cites intake \`${folder}\`, and no live task linking this plan names that folder on its \`Intake:\` line.`
  }

  return null
}
