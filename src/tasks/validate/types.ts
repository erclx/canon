import type { Uneven } from '@/tasks/even-waves'
import type { LiveReaders } from '@/tasks/holders'
import type { TrunkReader } from '@/tasks/trunk'

/**
 * The readiness headings `claude/skills/task-create/references/board.md` fixes.
 * The names are the contract, so a board grouping under its own names reads as
 * carrying no group, and the run refuses instead of reporting it clean.
 */
export const BOARD_GROUPS = ['In flight', 'Up next', 'Needs a plan'] as const

export type BoardGroup = (typeof BOARD_GROUPS)[number]

export const VALIDATE_REFUSALS = [
  'no-board',
  'no-ordering',
  'no-groups',
] as const

export type ValidateRefusal = (typeof VALIDATE_REFUSALS)[number]

export const FINDING_KINDS = [
  'plan-unstated',
  'plan-unresolved',
  'plan-uncited',
  'plan-mismatched',
  'plan-parked',
  'plan-absent',
  'plan-several',
  'task-unresolved',
  'row-duplicated',
  'row-misshapen',
  'row-untabled',
  'row-misordered',
  'row-unranked',
  'row-held',
  'touches-unstated',
  'touches-stale',
  'columns-mismatched',
  'group-doubled',
  'launch-misshapen',
  'launch-unstated',
  'cell-long',
  'blocker-settled',
  'blocker-unresolved',
  'blocker-declined',
  'sessions-misshapen',
  'frontmatter-invalid',
] as const

export type FindingKind = (typeof FINDING_KINDS)[number]

export interface Finding {
  readonly kind: FindingKind
  readonly group: BoardGroup | undefined
  readonly subject: string
  readonly message: string
}

/**
 * A parked row neither half of the blocker check reached. Three of the five
 * blocker kinds put no fact on disk, so a run reporting findings alone would
 * read as a board with nothing stale on it.
 */
export interface Untested {
  readonly group: BoardGroup
  readonly subject: string
  readonly message: string
}

/**
 * A `Touches` cell naming a bare folder, which claims every file under it and
 * so collides with every row a later session writes there. The claim is often
 * correct, so it reports beside the findings and moves no exit code.
 */
export interface FolderClaim {
  readonly group: BoardGroup
  readonly subject: string
  readonly message: string
}

/**
 * A path two `## In flight` rows both name. It is no hold and moves no exit
 * code, and stays listed for merge order and the dispatcher's conflict check.
 */
export interface SharedFiles {
  readonly group: BoardGroup
  readonly subject: string
  readonly message: string
}

/**
 * A code span in a board cell that the preview cannot break, pushing the table
 * past the pane: a whitespace-free run wider than `WIDE_LIMIT`, or a brace-glob,
 * which is written out as separate paths. It reports beside the findings only.
 */
export interface WideToken {
  readonly group: BoardGroup
  readonly subject: string
  readonly message: string
}

/**
 * A task file neither surface names, the normal state between a session filing
 * it and an orchestrator placing it, so it moves no exit code. It is still the
 * only local detector for a row lost to a hand-edit or an ended orchestrator.
 */
export interface Unplaced {
  readonly subject: string
  readonly message: string
}

/**
 * A backlog line, which carries a pointer and nothing else. The backlog is
 * explicitly unordered, so a line has no position to read and no columns to
 * resolve.
 */
export interface BacklogRow {
  readonly label: string
  readonly stem: string | undefined
}

export interface BoardRow {
  readonly group: BoardGroup
  readonly label: string
  readonly stem: string | undefined
  /** The Plan cell's target on a board still carrying one, which the task's own `Plan:` line replaced. */
  readonly plan: string | undefined
  readonly hasPlanCell: boolean
  /**
   * Absent when the group fixes no `Touches` column, empty when it read none.
   * `readBoard` reads the written cell, and `declaredRows` replaces it with the
   * paths the task's plans declare.
   */
  readonly touches: readonly string[] | undefined
  /** The `Touches` cell as written, which the stale check compares against the derivation. */
  readonly touchesText: string | undefined
  /** Absent when the group fixes no `Waiting on` column, which is `## In flight`. */
  readonly waiting: string | undefined
  /** The ordinal phrase a `Waiting on` cell states about its own position, undefined when the cell carries none. */
  readonly ordinal: OrdinalWord | 'last' | undefined
  /** Whether a `Waiting on` cell ranks its row against a sibling row or a class of rows, false when the group fixes no such column. */
  readonly ranked: boolean
  /** The `Launch` cell as written, absent when the group fixes no such column. */
  readonly launch: string | undefined
  /** Every cell of the row as `splitCells` read it, which the wide-token scan walks. */
  readonly cells: readonly string[]
}

/**
 * What each source behind the held-row check answered. `unread` is a source the
 * run asked and could not read, so a board carrying no `row-held` finding beside
 * it is untested rather than clean. `not-asked` is a run without the live read.
 */
export type LiveState = 'read' | 'unread' | 'not-asked'

export interface LiveReading {
  readonly sessions: LiveState
  readonly pulls: LiveState
}

export interface ValidateReport {
  readonly ok: true
  readonly rows: number
  readonly backlog: number
  readonly tasks: number
  readonly declined: number
  readonly findings: readonly Finding[]
  readonly untested: readonly Untested[]
  readonly claims: readonly FolderClaim[]
  readonly shared: readonly SharedFiles[]
  readonly wide: readonly WideToken[]
  readonly unplaced: readonly Unplaced[]
  /** At most one entry, on how the waves the board numbers compare with an even split. */
  readonly uneven: readonly Uneven[]
  readonly live: LiveReading
}

export interface ValidateRefused {
  readonly ok: false
  readonly reason: ValidateRefusal
  readonly message: string
}

export type ValidateOutcome = ValidateReport | ValidateRefused

export const ORDINAL_WORDS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
  'twentieth',
] as const

export type OrdinalWord = (typeof ORDINAL_WORDS)[number]

export interface ValidateOptions {
  /** Overridden by tests, which supply the trunk rather than reaching for git. */
  readonly trunk?: TrunkReader
  /**
   * The roster and GitHub reads behind the held-row check. Absent by default,
   * since the board's write hook runs this on every edit and a network read
   * there costs every write.
   */
  readonly live?: LiveReaders
}
