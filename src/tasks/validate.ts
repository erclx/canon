import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import {
  declinedDir,
  readPlanTargets,
  resolveLivePlan,
  tasksDir,
} from '@/tasks/archive'
import { branchOfPlan } from '@/tasks/branch'
import { compareBoard, type Uneven } from '@/tasks/even-waves'
import type { HolderReader, LiveReaders, MergedReader } from '@/tasks/holders'
import { backlogDir, liveTasks, locateTask } from '@/tasks/locate'
import { gitTrunkReader } from '@/tasks/trunk'
import { readSplitRows } from '@/tasks/waves'
import {
  BOARD_GROUPS,
  type ValidateRefusal,
  type Finding,
  type BacklogRow,
  type BoardRow,
  type LiveState,
  type LiveReading,
  type ValidateRefused,
  type ValidateOutcome,
  type ValidateOptions,
} from '@/tasks/validate/types'
import {
  ORDERING_FILE,
  orderingPath,
  readBoard,
  readBacklogLines,
  listTaskStems,
} from '@/tasks/validate/read-board'
import {
  checkOrdering,
  checkMapping,
  checkPlanAgreement,
  checkSessions,
  checkFrontmatter,
  checkSharedFiles,
  checkFolderClaims,
  checkWideTokens,
  checkUnplaced,
  checkCellWidth,
  checkStaleTouches,
  declaredRows,
  groupRuleFindings,
} from '@/tasks/validate/rows'
import { checkParked } from '@/tasks/validate/blockers'

export {
  isOperatorHeld,
  type BlockerClause,
  readBlockerClauses,
  type BlockerState,
  readBlockerState,
} from '@/tasks/validate/blockers'
export {
  RETIRED_HEADINGS,
  groupToken,
  groupTokens,
  groupOfHeading,
  orderingPath,
  backlogPath,
  readPaths,
  isFolder,
  RANK_WORDING,
  statesRank,
  readBoard,
  readBacklog,
  readBacklogLines,
} from '@/tasks/validate/read-board'
export { rowPlan, declaredRows, groupRuleFindings } from '@/tasks/validate/rows'
export {
  BOARD_GROUPS,
  type BoardGroup,
  VALIDATE_REFUSALS,
  type ValidateRefusal,
  FINDING_KINDS,
  type FindingKind,
  type Finding,
  type Untested,
  type FolderClaim,
  type SharedFiles,
  type WideToken,
  type Unplaced,
  type BacklogRow,
  type BoardRow,
  type LiveState,
  type LiveReading,
  type ValidateReport,
  type ValidateRefused,
  type ValidateOutcome,
  type ValidateOptions,
} from '@/tasks/validate/types'

/**
 * Reports a row outside `## In flight` held by a live session or open pull
 * request on its plan's branch, skipping a session whose branch already merged.
 */
async function checkHeld(
  rows: readonly BoardRow[],
  live: LiveRead,
  root: string,
): Promise<{ readonly findings: Finding[]; readonly mergedUnread: boolean }> {
  let mergedUnread = false

  const holdersOf = async (branch: string): Promise<string[]> => {
    const session = live.sessions?.get(branch)
    const merged = session ? await live.merged?.(branch) : false
    if (merged === undefined) mergedUnread = true

    return [session && !merged ? session : undefined, live.pulls?.get(branch)]
      .filter((name): name is string => name !== undefined)
      .map((name) => `${name} on ${branch}`)
  }

  const found = await Promise.all(
    rows.map(async (row): Promise<Finding | undefined> => {
      if (row.group === 'In flight' || !row.stem) return undefined
      const task = locateTask(root, row.stem)
      if (!task) return undefined

      const targets = readPlanTargets(await readFile(task.path, 'utf8'))
      const branches = targets.flatMap((target) => {
        const path = target.split('#')[0] || target
        return resolveLivePlan(path, task.dir, root) === undefined
          ? []
          : [branchOfPlan(path)]
      })
      const held = (await Promise.all(branches.map(holdersOf))).flat()
      if (held.length === 0) return undefined

      return {
        kind: 'row-held',
        group: row.group,
        subject: row.stem,
        message: `sits under ${row.group} and is held by ${held.join(' and ')}. A row with a worker belongs under In flight.`,
      }
    }),
  )

  return {
    findings: found.filter(
      (finding): finding is Finding => finding !== undefined,
    ),
    mergedUnread,
  }
}

/** What each source answered, `undefined` where it was not asked or failed. */
interface LiveRead {
  readonly reading: LiveReading
  readonly sessions?: Awaited<ReturnType<HolderReader>>
  readonly pulls?: Awaited<ReturnType<HolderReader>>
  readonly merged?: MergedReader
}

/** Takes each source once, since a failed read answers undefined rather than throws. */
async function readLive(live: LiveReaders | undefined): Promise<LiveRead> {
  if (!live) {
    return { reading: { sessions: 'not-asked', pulls: 'not-asked' } }
  }

  const stateOf = (read: Awaited<ReturnType<HolderReader>>): LiveState =>
    read ? 'read' : 'unread'
  const [sessions, pulls] = await Promise.all([live.sessions(), live.pulls()])

  return {
    reading: { sessions: stateOf(sessions), pulls: stateOf(pulls) },
    sessions,
    pulls,
    merged: live.merged,
  }
}

/**
 * Reports waves a fairer split could even out. An uneven board can be a choice
 * the operator made, so it reports beside the findings and moves no exit code.
 */
async function checkWaves(
  rows: readonly BoardRow[],
  root: string,
): Promise<Uneven[]> {
  const inFlight = rows.some((row) => row.group === 'In flight')
  const uneven = compareBoard(await readSplitRows(rows, root), inFlight)
  return uneven ? [uneven] : []
}

interface Parked {
  /** The stems with a file in the backlog folder. */
  readonly parked: ReadonlySet<string>
  /** One row per parked task, an old board's lines first and none counted twice. */
  readonly backlog: readonly BacklogRow[]
}

async function readParked(root: string): Promise<Parked> {
  const dir = backlogDir(root)
  const [lines, stems] = await Promise.all([
    readBacklogLines(root),
    existsSync(dir) ? listTaskStems(dir) : [],
  ])
  const listed = new Set(lines.map(({ stem }) => stem))
  const files = stems
    .filter((stem) => !listed.has(stem))
    .map((stem) => ({ label: stem, stem }))

  return { parked: new Set(stems), backlog: [...lines, ...files] }
}

function refuse(reason: ValidateRefusal, message: string): ValidateRefused {
  return { ok: false, reason, message }
}

/**
 * Reports what every board row claims against what the tree holds. It writes
 * nothing: a row is a session's claim about readiness, and a validator that
 * repaired one would be asserting the claim it exists to test.
 */
export async function validateBoard(
  root: string,
  options: ValidateOptions = {},
): Promise<ValidateOutcome> {
  const trunk = options.trunk ?? gitTrunkReader(root)
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${dir}.`)
  }

  const ordering = orderingPath(root)
  if (!existsSync(ordering)) {
    return refuse('no-ordering', `No ordering file at ${ordering}.`)
  }

  const {
    rows: written,
    groups,
    findings: shapeFindings,
  } = readBoard(await readFile(ordering, 'utf8'))
  const rows = await declaredRows(written, root)

  if (groups.length === 0) {
    return refuse(
      'no-groups',
      `No readiness group in ${ORDERING_FILE}. Expected one of: ${BOARD_GROUPS.join(', ')}.`,
    )
  }

  const { parked: parkedStems, backlog } = await readParked(root)
  const tasks = await liveTasks(root)
  const declinedPath = declinedDir(root)
  const declined = existsSync(declinedPath)
    ? await listTaskStems(declinedPath)
    : []
  const parked = await checkParked(rows, root, trunk)
  const live = await readLive(options.live)
  const held = await checkHeld(rows, live, root)

  const findings = [
    ...shapeFindings,
    ...checkMapping(rows, backlog, parkedStems, root),
    ...(await groupRuleFindings(rows, root)),
    ...(await checkPlanAgreement(rows, root)),
    ...(await checkSessions(rows, root)),
    ...(await checkFrontmatter(tasks)),
    ...(await checkStaleTouches(rows, root)),
    ...checkCellWidth(rows),
    ...checkOrdering(rows),
    ...parked.findings,
    ...held.findings,
  ]

  return {
    ok: true,
    rows: rows.length,
    backlog: backlog.length,
    tasks: tasks.length,
    declined: declined.length,
    findings,
    untested: parked.untested,
    claims: checkFolderClaims(rows, root),
    shared: checkSharedFiles(rows),
    wide: checkWideTokens(rows),
    unplaced: checkUnplaced(
      rows,
      backlog,
      tasks.map(({ stem }) => stem),
    ),
    uneven: await checkWaves(rows, root),
    live: held.mergedUnread
      ? { ...live.reading, pulls: 'unread' }
      : live.reading,
  }
}
