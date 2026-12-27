import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { linesOutsideFences } from '@/markdown/scan'
import { recordDir } from '@/roots/record'
import {
  listTaskStems,
  readPlanTargets,
  resolveLivePlan,
  tasksDir,
} from '@/tasks/archive'

/** Any mention counts, so a citation worded another way is refused, not read as a plain approval. */
const CITES_REACH = /\bintake\/|\b00-overview\b|\bthe reach\b/i
const CITED_FOLDER = /\bintake\/(\d+-[\w.-]+)\/00-overview\.md\b/

const REACH_ROW = /^-\s+Reach:/i
const REACH_LINE =
  /^-\s+Reach:\s+(rows|plans|builds), agreed by the operator on (\d{4}-\d{2}-\d{2})$/

const WEIGHT_HEADING = /^(?:##\s+Weight|\*\*Weight:\*\*)\s*$/
const WEIGHT_LINE = /^-\s+\*\*Weight:\*\*\s*(.*)$/

type Reach = 'rows' | 'plans' | 'builds'

function isReach(value: string): value is Reach {
  return value === 'rows' || value === 'plans' || value === 'builds'
}

/** Whether an `Approved:` value rests on an intake's reach rather than on the operator reading the plan. */
export function citesReach(approved: string): boolean {
  return CITES_REACH.test(approved)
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
function readReach(overview: string): Reach | 'unreadable' | undefined {
  let newest: { readonly reach: Reach; readonly date: string } | undefined

  for (const raw of linesOutsideFences(overview)) {
    const line = raw.trim()
    if (!REACH_ROW.test(line)) continue

    const match = REACH_LINE.exec(line)
    if (!match || !isReach(match[1])) return 'unreadable'
    if (!newest || match[2] >= newest.date) {
      newest = { reach: match[1], date: match[2] }
    }
  }

  return newest?.reach
}

/** Whether a live task links this plan and names the intake folder on its `Intake:` line. */
async function comesFromIntake(
  root: string,
  plan: string,
  folder: string,
): Promise<boolean> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) return false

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
    .some((text) =>
      linesOutsideFences(text).some(
        (line) =>
          line.startsWith('Intake:') && line.includes(`intake/${folder}/`),
      ),
    )
}

/**
 * Why an approval citing a reach does not cover this plan, or `null` when it
 * does. The operator never read such a plan, so anything unread refuses rather
 * than passing.
 */
export async function reachRefusal(
  root: string,
  plan: { readonly path: string; readonly text: string },
  approved: string,
  openCalls: number,
): Promise<string | null> {
  const weight = readWeight(plan.text)
  if (weight !== 'light') {
    return `cites a reach, which covers a light plan alone, and this one reads ${weight ?? 'no weight'}. The operator approves it in session.`
  }

  if (openCalls > 0) {
    return 'cites a reach, which covers no plan with a question still waiting on the operator.'
  }

  const folder = CITED_FOLDER.exec(approved)?.[1]
  if (!folder) {
    return 'cites a reach and names no `.canon/intake/<nn>-<slug>/00-overview.md` to read it from.'
  }

  const overview = recordDir(root, 'intake', folder, '00-overview.md')
  if (!existsSync(overview)) {
    return `cites the reach in intake \`${folder}\`, which holds no overview here.`
  }

  const reach = readReach(await readFile(overview, 'utf8'))
  if (reach === undefined) {
    return `cites a reach intake \`${folder}\` never recorded.`
  }
  if (reach === 'unreadable') {
    return `cites intake \`${folder}\`, whose overview holds a \`Reach:\` line that cannot be read.`
  }
  if (reach !== 'builds') {
    return `cites intake \`${folder}\`, whose newest reach stops at ${reach}.`
  }

  if (!(await comesFromIntake(root, plan.path, folder))) {
    return `cites intake \`${folder}\`, and no live task linking this plan names that folder on its \`Intake:\` line.`
  }

  return null
}
