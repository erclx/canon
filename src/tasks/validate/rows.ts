import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { readFrontmatterSource } from '@/indexes/frontmatter'
import { codeSpans, unbrokenRun } from '@/markdown/tables'
import {
  readPlanTargets,
  readSessions,
  resolveLivePlan,
  SESSIONS_PREFIX,
  tasksDir,
} from '@/tasks/archive'
import { type LocatedTask, locateTask } from '@/tasks/locate'
import {
  deriveCells,
  planningWorker,
  renderedLength,
  WAITING_LIMIT,
} from '@/tasks/board'
import {
  type Finding,
  type FolderClaim,
  type SharedFiles,
  type WideToken,
  type Unplaced,
  type BacklogRow,
  type BoardRow,
  ORDINAL_WORDS,
} from '@/tasks/validate/types'
import {
  sharesPath,
  isFolder,
  RANK_WORDING,
  unlinkedTouches,
} from '@/tasks/validate/read-board'

/**
 * Reports the two ways a `## Needs a plan` row's stated position fails, in one
 * walk: an ordinal checked against where the row sits, and a row with no
 * position claim beside a sibling, since arguing the task matters ranks nothing.
 */
export function checkOrdering(rows: readonly BoardRow[]): Finding[] {
  const findings: Finding[] = []
  const parked = rows.filter((row) => row.group === 'Needs a plan')

  parked.forEach((row, index) => {
    const position = index + 1

    if (!row.ordinal) {
      if (row.ranked || parked.length === 1) return

      findings.push({
        kind: 'row-unranked',
        group: row.group,
        subject: subjectOf(row),
        message: `names no row or class it is ranked against, so its position ${position} of ${parked.length} in ${row.group} records only when it was filed. ${RANK_WORDING}`,
      })

      return
    }

    const expected =
      row.ordinal === 'last'
        ? parked.length
        : ORDINAL_WORDS.indexOf(row.ordinal) + 1

    if (expected === position) return

    const phrase = row.ordinal === 'last' ? 'last' : `${row.ordinal} here`
    findings.push({
      kind: 'row-misordered',
      group: row.group,
      subject: subjectOf(row),
      message: `declares itself "${phrase}", but sits at position ${position} of ${parked.length} in ${row.group}.`,
    })
  })

  return findings
}

/**
 * Resolves a pointer against the board and against the project root both, the
 * way `task-complete` reads the same line. A fragment is dropped first, since an
 * anchor is part of the link and never part of the path.
 */
function resolves(target: string, dir: string, root: string): boolean {
  const path = target.split('#')[0]
  if (!path) return false

  return existsSync(resolve(dir, path)) || existsSync(resolve(root, path))
}

/**
 * Reports a task cited from two places on the board, which claims two
 * contradictory things about itself, since a task belongs to exactly one group.
 * A file neither surface names is not reported here, being the normal state.
 */
export function checkMapping(
  rows: readonly BoardRow[],
  backlog: readonly BacklogRow[],
  parked: ReadonlySet<string>,
  root: string,
): Finding[] {
  const findings: Finding[] = []
  const seen = new Map<string, number>()
  const listed = new Set<string>()

  for (const row of backlog) {
    if (!row.stem) {
      findings.push({
        kind: 'task-unresolved',
        group: undefined,
        subject: row.label,
        message: 'is a backlog line naming no task file.',
      })
      continue
    }

    listed.add(row.stem)

    if (!locateTask(root, row.stem)) {
      findings.push({
        kind: 'task-unresolved',
        group: undefined,
        subject: row.stem,
        message: 'has a backlog line and no task file.',
      })
    }
  }

  for (const row of rows) {
    if (!row.stem) {
      findings.push({
        kind: 'task-unresolved',
        group: row.group,
        subject: row.label,
        message: 'names no task file, so the row points at nothing.',
      })
      continue
    }

    seen.set(row.stem, (seen.get(row.stem) ?? 0) + 1)

    if (!locateTask(root, row.stem)) {
      findings.push({
        kind: 'task-unresolved',
        group: row.group,
        subject: row.stem,
        message: 'has a row and no task file.',
      })
    }
  }

  for (const [stem, count] of seen) {
    if (count > 1) {
      findings.push({
        kind: 'row-duplicated',
        group: undefined,
        subject: stem,
        message: `carries ${count} rows. A task belongs to exactly one group.`,
      })
    }

    if (listed.has(stem)) {
      findings.push({
        kind: 'row-duplicated',
        group: undefined,
        subject: stem,
        message: parked.has(stem)
          ? 'carries a row on the board and its file sits in the backlog folder. Run canon tasks place with the group it belongs to.'
          : 'carries a row on the board and a line on the backlog. A task sits on one surface.',
      })
    }
  }

  for (const stem of parked) {
    if (locateTask(root, stem)?.parked) continue

    findings.push({
      kind: 'row-duplicated',
      group: undefined,
      subject: stem,
      message:
        'has a file loose in the tasks folder and another in the backlog folder. Run canon tasks place with the group it belongs to, which leaves one.',
    })
  }

  return findings
}

/** A row's plan pointer and the folder it is written from, the board's own for a Plan cell. */
interface RowPlan {
  readonly plan: string | undefined
  readonly dir: string
}

/**
 * An `## In flight` row's plan pointer, off a retired Plan cell or else the
 * task's `Plan:` line. A gone task file answers undefined for `task-unresolved`.
 */
export async function rowPlan(
  row: BoardRow,
  root: string,
): Promise<RowPlan | undefined> {
  const board = tasksDir(root)
  if (row.hasPlanCell) return { plan: row.plan, dir: board }
  if (!row.stem) return { plan: undefined, dir: board }

  const task = locateTask(root, row.stem)
  if (!task) return undefined

  const [plan] = readPlanTargets(await readFile(task.path, 'utf8'))
  return { plan, dir: task.dir }
}

async function checkPlans(
  rows: readonly BoardRow[],
  planning: ReadonlySet<BoardRow>,
  root: string,
): Promise<Finding[]> {
  const running = rows.filter((row) => row.group === 'In flight')

  const found = await Promise.all(
    running.map(async (row): Promise<Finding | undefined> => {
      const read = await rowPlan(row, root)
      if (read === undefined) return undefined

      if (!read.plan) {
        if (planning.has(row)) return undefined
        return {
          kind: 'plan-unstated',
          group: row.group,
          subject: row.stem ?? row.label,
          message: row.hasPlanCell
            ? 'states no plan pointer, so the readiness claim cannot be checked.'
            : 'has a task carrying no Plan: line, so the readiness claim cannot be checked.',
        }
      }

      if (resolves(read.plan, read.dir, root)) return undefined

      return {
        kind: 'plan-unresolved',
        group: row.group,
        subject: row.stem ?? row.label,
        message: `points at ${read.plan}, which resolves to no file.`,
      }
    }),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

/**
 * Compares a retired Plan cell with the task's `Plan:` line, which the archive
 * reads, after resolving both, since two spellings can name one file.
 */
export async function checkPlanAgreement(
  rows: readonly BoardRow[],
  root: string,
): Promise<Finding[]> {
  const ready = rows.filter((row) => row.group === 'In flight' && row.plan)

  const found = await Promise.all(
    ready.map(async (row) => planDisagreement(row, root)),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

async function planDisagreement(
  row: BoardRow,
  root: string,
): Promise<Finding | undefined> {
  const subject = row.stem ?? row.label
  if (!row.stem || !row.plan) return undefined

  const task = locateTask(root, row.stem)
  if (!task) return undefined

  const { dir } = task
  const text = await readFile(task.path, 'utf8')
  const targets = readPlanTargets(text)
  if (targets.length === 0) {
    return {
      kind: 'plan-uncited',
      group: 'In flight',
      subject,
      message: `is rowed against ${row.plan}, and the task file carries no Plan: line, so the archive settles no plan when it ships.`,
    }
  }

  const twice = duplicatePlans(targets, 'In flight', subject, dir, root)
  if (twice) return twice

  const rowed = planPath(row.plan, tasksDir(root), root)
  if (targets.some((target) => planPath(target, dir, root) === rowed)) {
    return undefined
  }

  return {
    kind: 'plan-mismatched',
    group: 'In flight',
    subject,
    message:
      targets.length === 1
        ? `is rowed against ${row.plan} and cites ${targets[0]} in its own Plan: line. One task names one plan.`
        : `is rowed against ${row.plan}, which is none of the links on its own Plan: line (${targets.join(', ')}).`,
  }
}

/**
 * Reports a `Sessions:` line that does not parse as name and id pairs, since
 * the reader takes such a line as naming nobody and a retro would find the
 * sessions gone. A row whose task file is gone is left to `task-unresolved`.
 */
export async function checkSessions(
  rows: readonly BoardRow[],
  root: string,
): Promise<Finding[]> {
  const found = await Promise.all(
    rows.map(async (row): Promise<Finding | undefined> => {
      if (!row.stem) return undefined
      const task = locateTask(root, row.stem)
      if (!task) return undefined

      const text = await readFile(task.path, 'utf8')
      const line = text
        .split('\n')
        .find((entry) => entry.startsWith(SESSIONS_PREFIX))
      if (line === undefined || readSessions(text).length > 0) return undefined

      return {
        kind: 'sessions-misshapen',
        group: row.group,
        subject: row.stem,
        message: `carries "${line}", which does not read as name (sessionId) pairs, so no session it names can be recovered. Rewrite it through canon tasks session.`,
      }
    }),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

/**
 * Reports a task file whose frontmatter block will not parse, which the index
 * regeneration would otherwise surface only after the row was placed. A file
 * with no block is left alone, since the index walker owns that report.
 */
export async function checkFrontmatter(
  tasks: readonly LocatedTask[],
): Promise<Finding[]> {
  const found = await Promise.all(
    tasks.map(async ({ stem, path }): Promise<Finding | undefined> => {
      const reading = readFrontmatterSource(await readFile(path, 'utf8'))
      if (reading.kind !== 'invalid') return undefined

      return {
        kind: 'frontmatter-invalid',
        group: undefined,
        subject: stem,
        message: `frontmatter is not valid YAML: ${reading.message}. Double any apostrophe inside the single-quoted title.`,
      }
    }),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

/**
 * Tests the claim a group name makes about a plan: `## Needs a plan` says none
 * is live and `## Up next` says one is written, read against the task's `Plan:`
 * line. A live plan is one the archive accepts and the disk holds.
 */
async function checkGroupClaims(
  rows: readonly BoardRow[],
  root: string,
): Promise<Finding[]> {
  const parked = rows.filter(
    (row) => row.group === 'Needs a plan' || row.group === 'Up next',
  )

  const found = await Promise.all(
    parked.map(async (row) => groupClaimFinding(row, root)),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

async function groupClaimFinding(
  row: BoardRow,
  root: string,
): Promise<Finding | undefined> {
  if (!row.stem) return undefined

  const task = locateTask(root, row.stem)
  if (!task) return undefined

  const { dir } = task
  const text = await readFile(task.path, 'utf8')
  const targets = readPlanTargets(text)
  const twice = duplicatePlans(targets, row.group, row.stem, dir, root)
  if (twice) return twice

  const target = targets.find((link) => {
    const live = resolveLivePlan(link, dir, root)
    return live !== undefined && existsSync(live)
  })
  const hasLivePlan = target !== undefined

  if (row.group === 'Needs a plan' && hasLivePlan) {
    return {
      kind: 'plan-parked',
      group: row.group,
      subject: row.stem,
      message: `sits under ${row.group} and its task cites ${target}, a live plan. A row with a plan belongs under Up next or In flight. When the plan no longer describes the work, keep the row under Up next, amend the plan in place, hold the row with canon tasks block until the amended plan lands, and record why under the task's Findings.`,
    }
  }

  if (
    row.group === 'Up next' &&
    hasLivePlan &&
    row.launch !== undefined &&
    row.launch.trim() === ''
  ) {
    return {
      kind: 'launch-unstated',
      group: row.group,
      subject: row.stem,
      message: `sits under ${row.group} with a live plan and no Launch cell. Pick one through canon tasks launch.`,
    }
  }

  if (row.group === 'Up next' && !hasLivePlan) {
    return {
      kind: 'plan-absent',
      group: row.group,
      subject: row.stem,
      message:
        targets.length > 1
          ? `sits under ${row.group}, which claims a written plan, and its task cites ${targets.join(', ')}, none of which is a live plan.`
          : targets.length === 1
            ? `sits under ${row.group}, which claims a written plan, and its task cites ${targets[0]}, which is not a live plan.`
            : `sits under ${row.group}, which claims a written plan, and its task carries no Plan: line.`,
    }
  }

  return undefined
}

/**
 * Reports a `Plan:` line linking one plan more than once. Links to distinct
 * plans are the shape a sliced task carries, so only a repeat is a finding, and
 * links compare by resolved file, so two spellings of one path repeat.
 */
function duplicatePlans(
  targets: readonly string[],
  group: Finding['group'],
  subject: string,
  dir: string,
  root: string,
): Finding | undefined {
  const paths = targets.map((target) => planPath(target, dir, root))
  if (new Set(paths).size === paths.length) return undefined

  return {
    kind: 'plan-several',
    group,
    subject,
    message: `lists the same plan twice on its Plan: line (${targets.join(', ')}). Drop the repeat, or link a distinct plan per slice.`,
  }
}

/**
 * Where a plan pointer lands, resolved against the board and the project root
 * the way the archive resolves the line. Neither base existing leaves the
 * board-relative reading, so two pointers at one absent file compare equal.
 */
function planPath(target: string, dir: string, root: string): string {
  const path = target.split('#')[0] || target
  const fromBoard = resolve(dir, path)
  if (existsSync(fromBoard)) return fromBoard

  const fromRoot = resolve(root, path)
  return existsSync(fromRoot) ? fromRoot : fromBoard
}

/**
 * Reports a `## In flight` row stating no file set. The `Touches` column is the
 * only place a row's set is written down, so a row stating none drops out of
 * every pair `checkSharedFiles` reads, and its merge order and reach go unread.
 * A row being planned has no set to state yet.
 */
function checkTouches(
  rows: readonly BoardRow[],
  planning: ReadonlySet<BoardRow>,
): Finding[] {
  const findings: Finding[] = []

  for (const row of rows.filter(
    (candidate) => candidate.group === 'In flight' && !planning.has(candidate),
  )) {
    // An absent column and an unreadable one both leave the row out of every pair, so both are reported.
    if (!row.touches || row.touches.length === 0) {
      findings.push({
        kind: 'touches-unstated',
        group: row.group,
        subject: row.stem ?? row.label,
        message: 'names no file, so its collisions cannot be read.',
      })
    }
  }

  return findings
}

/**
 * Lists every path two `## In flight` rows both name, one entry per pair of
 * rows. It reports rather than fails, since sharing a file holds nothing.
 */
export function checkSharedFiles(rows: readonly BoardRow[]): SharedFiles[] {
  const pairs: SharedFiles[] = []
  const ready = rows.filter((row) => row.group === 'In flight')

  for (let i = 0; i < ready.length; i += 1) {
    for (let j = i + 1; j < ready.length; j += 1) {
      const left = ready[i]
      const right = ready[j]
      const shared = (left.touches ?? []).flatMap((path) => {
        const other = (right.touches ?? []).find((candidate) =>
          sharesPath(path, candidate),
        )
        return other === undefined
          ? []
          : [describeShared(path, other, left, right)]
      })

      if (shared.length === 0) continue

      pairs.push({
        group: 'In flight',
        subject: `${subjectOf(left)} and ${subjectOf(right)}`,
        message: `both touch ${joinShared(shared)}.`,
      })
    }
  }

  return pairs
}

function subjectOf(row: BoardRow): string {
  return row.stem ?? row.label
}

/**
 * Names one path two rows share, and the row that claimed it as a folder when
 * one side named a directory holding the other's file, since printing the
 * strings alone leaves an over-broad cell and a genuine overlap identical.
 */
function describeShared(
  path: string,
  other: string,
  left: BoardRow,
  right: BoardRow,
): string {
  if (path === other) return path

  const container = path.length < other.length ? path : other
  const owner = container === path ? left : right
  return `${container}, which ${subjectOf(owner)} claims as a folder`
}

/**
 * A folder clause carries a comma of its own, so a comma between clauses would
 * read as another path. The plain list keeps the comma it has always had.
 */
function joinShared(clauses: readonly string[]): string {
  const separator = clauses.some((clause) => clause.includes(',')) ? '; ' : ', '
  return clauses.join(separator)
}

/**
 * Reports an `## In flight` `Touches` cell naming a bare folder, as a reach
 * rather than a defect, since a row rewriting the folder claims it rightly.
 */
export function checkFolderClaims(
  rows: readonly BoardRow[],
  root: string,
): FolderClaim[] {
  const claims: FolderClaim[] = []

  for (const row of rows.filter(
    (candidate) => candidate.group === 'In flight',
  )) {
    for (const path of row.touches ?? []) {
      if (!isFolder(path, root)) continue

      claims.push({
        group: row.group,
        subject: subjectOf(row),
        message: `claims the whole ${path} folder, so it collides with every row written under it.`,
      })
    }
  }

  return claims
}

/**
 * The widest the longest unbroken run in a code span may be before a table
 * scrolls in the preview pane. A 57-character span fit and a 78-character one
 * did not. Table cells read the same measure at 30, and the board keeps 60.
 */
const WIDE_LIMIT = 60

/**
 * Reports a code span a table cell cannot wrap, measured by `unbrokenRun`,
 * which `canon markdown audit` reads for a table too. Every group is scanned,
 * since the overflow happened under `## Up next`, and only a span is read.
 */
export function checkWideTokens(rows: readonly BoardRow[]): WideToken[] {
  const wide: WideToken[] = []

  for (const row of rows) {
    for (const cell of row.cells) {
      for (const text of codeSpans(cell)) {
        const span = `\`${text}\``
        const run = unbrokenRun(text)

        if (/\{[^}]*,[^}]*\}/.test(text)) {
          wide.push({
            group: row.group,
            subject: subjectOf(row),
            message: `holds the brace-glob ${span}, which renders as one unbroken token. Write it out as separate paths.`,
          })
        } else if (run > WIDE_LIMIT) {
          wide.push({
            group: row.group,
            subject: subjectOf(row),
            message: `holds a ${run}-character token, ${span}, past the ${WIDE_LIMIT} a preview pane fits, so its table scrolls sideways.`,
          })
        }
      }
    }
  }

  return wide
}

/**
 * Reports a task file neither the board nor the backlog names. Filing a task
 * and placing its row are two acts a different session may perform, so this
 * moves no exit code, and it is the only local detector for a dropped row.
 */
export function checkUnplaced(
  rows: readonly BoardRow[],
  backlog: readonly BacklogRow[],
  stems: readonly string[],
): Unplaced[] {
  const seen = new Set(rows.flatMap((row) => (row.stem ? [row.stem] : [])))
  const listed = new Set(backlog.flatMap((row) => (row.stem ? [row.stem] : [])))

  return stems
    .filter((stem) => !seen.has(stem) && !listed.has(stem))
    .map((stem) => ({
      subject: stem,
      message:
        'is a loose task file with no row on the board, so nothing places it. Park or place it with canon tasks place.',
    }))
}

/**
 * Reports a `Waiting on` cell rendering past the cap. A verb refuses to write
 * one, so a cell this long is a hand edit, which is why it moves the exit code.
 */
export function checkCellWidth(rows: readonly BoardRow[]): Finding[] {
  return rows.flatMap((row) => {
    const width = row.waiting ? renderedLength(row.waiting) : 0
    if (width <= WAITING_LIMIT) return []

    return [
      {
        kind: 'cell-long' as const,
        group: row.group,
        subject: subjectOf(row),
        message: `carries a Waiting on cell rendering ${width} characters, past the ${WAITING_LIMIT} a board cell holds.`,
      },
    ]
  })
}

/**
 * Reports a `Touches` cell that differs from what the task's plans derive, a
 * hand edit or a changed plan. A missing link is not stale, since the next write
 * adds it, and an empty derivation is `plan-absent` or the like.
 */
export async function checkStaleTouches(
  rows: readonly BoardRow[],
  root: string,
): Promise<Finding[]> {
  const found = await Promise.all(
    rows.map(async (row): Promise<Finding | undefined> => {
      if (row.touchesText === undefined || !row.stem) return undefined

      const { touches } = await deriveCells(
        root,
        { stem: row.stem, label: row.label },
        row.group,
      )
      if (touches === '') return undefined
      if (unlinkedTouches(touches) === unlinkedTouches(row.touchesText)) {
        return undefined
      }

      return {
        kind: 'touches-stale',
        group: row.group,
        subject: row.stem,
        message: `states ${row.touchesText || 'no file'}, and its plan derives ${touches}. A board verb rewrites the cell.`,
      }
    }),
  )

  return found.filter((finding): finding is Finding => finding !== undefined)
}

/**
 * Gives each row the paths its task's live plans declare in place of the ones
 * read off its `Touches` cell. A row whose task is gone, or whose plans declare
 * nothing, keeps what its cell named, so a hand-written cell still feeds overlap.
 */
export async function declaredRows(
  rows: readonly BoardRow[],
  root: string,
): Promise<BoardRow[]> {
  return Promise.all(
    rows.map(async (row) => {
      if (row.touches === undefined || !row.stem) return row

      const { paths } = await deriveCells(root, {
        stem: row.stem,
        label: row.label,
      })
      return paths.length === 0 ? row : { ...row, touches: paths }
    }),
  )
}

/** The In flight rows whose session has still to link the plan it is writing. */
async function planningRows(
  rows: readonly BoardRow[],
  root: string,
): Promise<ReadonlySet<BoardRow>> {
  const read = await Promise.all(
    rows.map(async (row) =>
      row.group === 'In flight' && row.stem
        ? (await planningWorker(root, row.stem)) !== undefined
        : false,
    ),
  )
  return new Set(rows.filter((_, index) => read[index]))
}

/**
 * The claims a group name makes about a row, which the board verbs read off
 * the board they are about to write, so placing and validating cannot disagree.
 */
export async function groupRuleFindings(
  rows: readonly BoardRow[],
  root: string,
): Promise<Finding[]> {
  const planning = await planningRows(rows, root)
  return [
    ...(await checkPlans(rows, planning, root)),
    ...(await checkGroupClaims(rows, root)),
    ...checkTouches(rows, planning),
  ]
}
