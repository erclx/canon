import { existsSync } from 'node:fs'
import { execa } from 'execa'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { gitEnv } from '@/git/env'
import { regenOne } from '@/indexes/regen'
import { INDEX_FILE } from '@/indexes/walk'
import { rerenderRow } from '@/tasks/board'
import { planBranch } from '@/tasks/branch'
import {
  backlogDir,
  type LocatedTask,
  liveTasks,
  locateTask,
} from '@/tasks/locate'
import { isUnder } from '@/tasks/paths'
import { SESSION_MAP_PREFIX } from '@/records/session-map'
import { recordDir, recordDirs } from '@/roots/record'

const TASKS = 'tasks'
const PLANS = 'plans'
const READY = 'ready'
const ARCHIVE = 'archive'
const DECLINED = 'declined'
const BACKLOG = 'backlog.md'

/**
 * Siblings on the board that are no task: the index, the ordering, the backlog,
 * and an older session handoff, which now goes to the dispatch folder. `validate`
 * reads this list too, so neither verb counts a sibling the other does not.
 */
export const RESERVED_STEMS = [
  'index',
  'priority',
  'backlog',
  'session',
] as const

export function isReservedStem(stem: string): boolean {
  const reserved: readonly string[] = RESERVED_STEMS

  return reserved.includes(stem) || stem.startsWith(SESSION_MAP_PREFIX)
}

/**
 * `bad-input` describes the command line rather than the board, the split
 * `record.ts` draws. Answering two selectors as `ambiguous` would send a session
 * to repair a fine task citation, so the three task verbs answer one way.
 */
export const ARCHIVE_REFUSALS = [
  'no-board',
  'no-match',
  'ambiguous',
  'no-outcomes',
  'open-outcomes',
  'earlier-slice',
  'pending-branch',
  'bad-input',
] as const

export type ArchiveRefusal = (typeof ARCHIVE_REFUSALS)[number]

/**
 * Kept apart from `ARCHIVE_REFUSALS`, since `archive` and `decline` answer
 * different questions, and a shared set would let one archive a task that
 * cannot yet ship or decline one that already has.
 */
export const DECLINE_REFUSALS = [
  'no-board',
  'no-match',
  'ambiguous',
  'bad-input',
] as const

export type DeclineRefusal = (typeof DECLINE_REFUSALS)[number]

export type TaskSelector =
  | { readonly kind: 'stem'; readonly stem: string }
  | { readonly kind: 'pull-request'; readonly number: number }

/** A plan carried into the archive alongside the task that was its last citation. */
export interface PlanMove {
  readonly from: string
  readonly to: string
}

/** A ready folder carried into the archive alongside the plan that is its verbatim source. */
export interface ReadyMove {
  readonly from: string
  readonly to: string
}

/** A task file rewritten because it linked the task that moved. */
export interface InboundRelink {
  readonly file: string
  readonly links: number
}

/** A task file the pass could not read or write, left as it was. */
export interface RelinkFailure {
  readonly file: string
  readonly message: string
}

export interface RepointOutcome {
  readonly relinked: readonly InboundRelink[]
  readonly failed: readonly RelinkFailure[]
}

export interface ArchiveSuccess {
  readonly ok: true
  readonly stem: string
  readonly from: string
  readonly to: string
  readonly priorityRowRemoved: boolean
  readonly backlogRowRemoved: boolean
  readonly indexRegenerated: boolean
  /** Every live plan the task cited that no other live task still holds, in line order. */
  readonly plans: readonly PlanMove[]
  /** Undefined when no plan moves, or when no ready folder resolves and can move. */
  readonly ready: ReadyMove | undefined
  readonly closed: number
  readonly cut: number
  /** Unticked `Operator check:` outcomes the archive left as they were. */
  readonly operatorChecks: readonly string[]
  /** Every task file whose links to the moved task were rewritten. */
  readonly relinked: readonly InboundRelink[]
  /** Every task file the pass could not read or write, left as it was. */
  readonly relinkFailed: readonly RelinkFailure[]
}

export interface ArchiveRefused {
  readonly ok: false
  readonly reason: ArchiveRefusal
  readonly message: string
  readonly detail: readonly string[]
  /**
   * The slice plan a merged pull request settled while its task stayed open,
   * moved into the archive. Set only on `earlier-slice` and `open-outcomes`.
   */
  readonly slice?: PlanMove
}

/**
 * Answers the head branch a pull request merged from, or undefined when it
 * cannot be read. Tests supply one rather than reaching for `gh`.
 */
export type HeadReader = (pullRequest: number) => Promise<string | undefined>

export interface ArchiveOptions {
  readonly head?: HeadReader
}

const GH_TIMEOUT_MS = 15_000

export type ArchiveOutcome = ArchiveSuccess | ArchiveRefused

export interface DeclineSuccess {
  readonly ok: true
  readonly stem: string
  readonly from: string
  readonly to: string
  readonly priorityRowRemoved: boolean
  readonly backlogRowRemoved: boolean
  readonly indexRegenerated: boolean
  /** Every live plan the task cited that no other live task still holds, in line order. */
  readonly plans: readonly PlanMove[]
  /** Every task file whose links to the moved task were rewritten. */
  readonly relinked: readonly InboundRelink[]
  /** Every task file the pass could not read or write, left as it was. */
  readonly relinkFailed: readonly RelinkFailure[]
}

export interface DeclineRefused {
  readonly ok: false
  readonly reason: DeclineRefusal
  readonly message: string
  readonly detail: readonly string[]
}

export type DeclineOutcome = DeclineSuccess | DeclineRefused

export interface TaskOutcomes {
  readonly open: readonly string[]
  readonly closed: readonly string[]
  readonly cut: readonly string[]
  /** Unticked outcomes only the operator can check, which hold nothing open. */
  readonly operator: readonly string[]
}

export function tasksDir(root: string): string {
  return recordDir(root, TASKS)
}

export function archiveDir(root: string): string {
  return recordDir(root, TASKS, ARCHIVE)
}

export function declinedDir(root: string): string {
  return recordDir(root, TASKS, DECLINED)
}

export const OUTCOME_PATTERN = /^- \[([ xX])\] ?(.*)$/

/**
 * A bullet with an optional checkbox, wider than `OUTCOME_PATTERN` so a cut line
 * missing its checkbox still parses, though `canon tasks outcome` stays blind to
 * it by design. This reaches a struck bullet under any heading.
 */
const BULLET_PATTERN = /^- (?:\[([ xX])\] ?)?(.*)$/

/**
 * A struck outcome body, whatever its checkbox holds. The test only checks
 * the body's start, since the canonical form trails the struck text with why
 * it was cut: `- ~~<outcome>~~ <why>` leaves `<why>` outside the `~~` pair.
 */
export const STRUCK_BODY_PATTERN = /^~~.+~~/

/** The one spelling of an operator-owned outcome, anchored to the body's start. */
const OPERATOR_BODY_PATTERN = /^Operator check: ?\S/

/**
 * Marks the lines inside a fenced block, delimiters included, since a checkbox
 * in a displayed sample is not an outcome and counting one shifts every position
 * after it. Every reader of the outcome list shares this.
 */
export function fenceMask(lines: readonly string[]): boolean[] {
  let inside = false

  return lines.map((line) => {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inside = !inside
      return true
    }
    return inside
  })
}

/**
 * The 1-based positions `canon tasks outcome` addresses for each open outcome,
 * counted over checkbox lines the way `closeOutcomeLines` counts them.
 */
function openPositions(text: string): number[] {
  const lines = text.split('\n')
  const fenced = fenceMask(lines)
  const positions: number[] = []
  let seen = 0

  for (const [index, line] of lines.entries()) {
    if (fenced[index]) continue

    const match = OUTCOME_PATTERN.exec(line)
    if (!match) continue

    seen += 1
    const body = match[2].trim()
    const open =
      match[1] === ' ' &&
      !STRUCK_BODY_PATTERN.test(body) &&
      !OPERATOR_BODY_PATTERN.test(body)
    if (open) positions.push(seen)
  }

  return positions
}

/**
 * Splits a task's outcome list by checkbox state, cut outcomes pulled out
 * ahead. A struck body reads as cut whatever its checkbox holds, so `- ~~a~~`
 * never vanishes, reads as open, or reads as shipped.
 */
export function readOutcomes(text: string): TaskOutcomes {
  const open: string[] = []
  const closed: string[] = []
  const cut: string[] = []
  const operator: string[] = []
  const lines = text.split('\n')
  const fenced = fenceMask(lines)

  for (const [index, line] of lines.entries()) {
    if (fenced[index]) continue

    const bullet = BULLET_PATTERN.exec(line)
    if (!bullet) continue

    const [, box, rawBody] = bullet
    const body = rawBody.trim()

    if (STRUCK_BODY_PATTERN.test(body)) {
      cut.push(body)
      continue
    }

    if (box === undefined) continue

    if (box === ' ') {
      if (OPERATOR_BODY_PATTERN.test(body)) {
        operator.push(body)
      } else {
        open.push(body)
      }
    } else {
      closed.push(body)
    }
  }

  return { open, closed, cut, operator }
}

/**
 * Reads the `Pull request:` line `git-pr` writes when a pull request opens, a
 * list of bare `#NNN` numbers oldest first, since a URL would write the remote
 * into a gitignored file. A line carrying anything else reads as naming none.
 */
export function readPullRequest(text: string): readonly number[] {
  const match = /^Pull request:[ \t]*(#\d+(?:[ \t]*,[ \t]*#\d+)*)[ \t]*$/m.exec(
    text,
  )
  if (!match) return []

  return match[1].split(',').map((entry) => Number(entry.trim().slice(1)))
}

/**
 * Reads the `Pending branch:` line `canon tasks outcome` writes when a branch
 * ticks an outcome ahead of its pull request number. `canon tasks pull-request`
 * clears each branch as it records, so a name left is a slice not yet listed.
 */
export function readPendingBranches(text: string): readonly string[] {
  const match = /^Pending branch:(.*)$/m.exec(text)
  if (!match) return []

  return match[1]
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
}

/**
 * A local session's full sessionId. Only the full form reaches `canon sessions
 * export`, so a short prefix is refused rather than written.
 */
const SESSION_ID_SOURCE =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

export const SESSION_ID_PATTERN = new RegExp(`^(?:${SESSION_ID_SOURCE})$`)

export const SESSIONS_PREFIX = 'Sessions:'

/**
 * One entry is a name and its parenthesized id, and the parse keys on that
 * trailing id, so a roster name carrying a comma or its own parentheses still
 * reads as one entry.
 */
const SESSION_ENTRY_PATTERN = new RegExp(
  `(.+?) \\((${SESSION_ID_SOURCE})\\)(?:, |$)`,
  'y',
)

export interface SessionEntry {
  readonly name: string
  readonly sessionId: string
}

/**
 * Reads the `Sessions:` line `canon tasks session` writes. A line that does not
 * parse whole reads as naming none, the way `readPullRequest` reads a line
 * carrying anything besides its list.
 */
export function readSessions(text: string): readonly SessionEntry[] {
  const line = text
    .split('\n')
    .find((entry) => entry.startsWith(SESSIONS_PREFIX))
  if (line === undefined) return []

  const body = line.slice(SESSIONS_PREFIX.length).trim()
  const entries: SessionEntry[] = []
  const pattern = new RegExp(SESSION_ENTRY_PATTERN)

  while (pattern.lastIndex < body.length) {
    const match = pattern.exec(body)
    if (!match) return []
    entries.push({ name: match[1], sessionId: match[2] })
  }

  return entries
}

/** The roster prefix of a dispatched reviewer, which never holds the branch. */
const REVIEWER_PREFIX = 'reviewer-'

/**
 * Picks the session the In flight Session cell names, being the last entry
 * whose name does not start with `reviewer-`. A reviewer recorded after the
 * worker is a reader of the branch, not its holder, so a handback goes past it.
 */
export function cellHolder(
  entries: readonly SessionEntry[],
): SessionEntry | undefined {
  return entries.findLast((entry) => !entry.name.startsWith(REVIEWER_PREFIX))
}

/** A markdown link on a `Plan:` line, its target captured. */
const PLAN_LINK_PATTERN = /\[[^\]]*\]\(([^)]+)\)/g

/**
 * Finds the first `Plan:` line outside a fenced sample. Every reader and both
 * writers locate the line through this, so none of them can act on a sample a
 * task displays while another reads the real line below it.
 */
export function planLineIndex(lines: readonly string[]): number {
  const fenced = fenceMask(lines)

  return lines.findIndex(
    (line, index) => !fenced[index] && line.startsWith('Plan:'),
  )
}

interface PlanToken {
  readonly target: string
  readonly start: number
  readonly end: number
}

/**
 * The targets a located `Plan:` line carries, each with its span. Links win over
 * the bare form, whose leading run of path-like tokens is taken, so a path in
 * trailing prose never reads as a second plan. It falls back to the first token.
 */
function planTokens(line: string): readonly PlanToken[] {
  const links = [...line.matchAll(PLAN_LINK_PATTERN)].map((match) => ({
    target: match[1],
    start: match.index,
    end: match.index + match[0].length,
  }))
  if (links.length > 0) return links

  const bare = [...line.slice('Plan:'.length).matchAll(/[^\s,]+/g)].map(
    (match) => ({
      target: match[0],
      start: 'Plan:'.length + match.index,
      end: 'Plan:'.length + match.index + match[0].length,
    }),
  )
  const prose = bare.findIndex(
    ({ target }) => !target.includes('/') && !target.endsWith('.md'),
  )
  const paths = prose === -1 ? bare : bare.slice(0, prose)

  return paths.length > 0 ? paths : bare.slice(0, 1)
}

/**
 * Reads every target the first `Plan:` line outside a fenced sample carries.
 * The path is returned as written, relative to the board.
 */
export function readPlanTargets(text: string): readonly string[] {
  const lines = text.split('\n')
  const index = planLineIndex(lines)
  if (index === -1) return []

  return planTokens(lines[index]).map(({ target }) => target)
}

/**
 * The single target a task's `Plan:` line carries, or `undefined` for no line
 * and for a line linking several plans alike. A caller that must tell those two
 * apart reads `readPlanTargets` instead.
 */
export function readPlanTarget(text: string): string | undefined {
  const targets = readPlanTargets(text)
  return targets.length === 1 ? targets[0] : undefined
}

/**
 * Builds a `Plan:` line as a markdown link whose text and target stay in step,
 * the label taken from the target's filename. `record.ts` reuses this so a
 * plan-link write and an archive retarget produce one line shape.
 */
export function planLine(target: string): string {
  return `Plan: ${planLink(target)}`
}

function planLink(target: string): string {
  const name = basename(target)
  const label = name.endsWith('.md') ? name.slice(0, -'.md'.length) : name

  return `[${label}](${target})`
}

/**
 * Points each moved `Plan:` link at the plan's new home, keeping a link the map
 * does not name, since another task may still cite it. The line is rebuilt by
 * concatenation, since `$&` in a filename would write a path nobody typed.
 */
export function retargetPlanLine(
  text: string,
  moves: ReadonlyMap<string, string>,
): string {
  const lines = text.split('\n')
  const index = planLineIndex(lines)
  if (index === -1) return text

  const line = lines[index]
  let rewritten = ''
  let at = 0
  for (const token of planTokens(line)) {
    const to = moves.get(token.target)
    if (to === undefined) continue
    rewritten += line.slice(at, token.start) + planLink(to)
    at = token.end
  }
  lines[index] = rewritten + line.slice(at)

  return lines.join('\n')
}

/**
 * Appends a link to a located `Plan:` line right after its last target, so
 * trailing prose stays put. A bare target is rewritten as a link on the way,
 * since the reader takes bare paths only when no link sits on the line.
 */
export function appendPlanLink(line: string, target: string): string {
  const tokens = planTokens(line)
  if (tokens.length === 0) {
    const trailing = /\s*$/.exec(line)?.[0] ?? ''
    return `${line.slice(0, line.length - trailing.length)} ${planLink(target)}${trailing}`
  }

  let rewritten = ''
  let at = 0
  for (const token of tokens) {
    const isLink = line[token.start] === '['
    rewritten += line.slice(at, token.start)
    rewritten += isLink
      ? line.slice(token.start, token.end)
      : planLink(token.target)
    at = token.end
  }

  return `${rewritten}, ${planLink(target)}${line.slice(at)}`
}

/** The `Ready:` line in either form, the link's target captured ahead of the bare path. */
const READY_PATTERN = /^Ready:[ \t]*(?:\[[^\]]*\]\(([^)]+)\)|(\S+))[ \t]*$/m

/** A ready folder path as a plan's constraints write it, the folder name captured. */
const READY_PATH_PATTERN = /(\.(?:canon|claude)\/ready\/)([^\s/`)]+)(?=\/)/g

export function readReadyTarget(text: string): string | undefined {
  const match = READY_PATTERN.exec(text)
  if (!match) return undefined
  return match[1] ?? match[2]
}

/**
 * Builds a `Ready:` line as a link whose target keeps the trailing slash a
 * folder carries, the label taken from the folder's own name.
 */
export function readyLine(target: string): string {
  const folder = target.replace(/\/+$/, '')

  return `Ready: [${basename(folder)}](${folder}/)`
}

export function retargetReadyLine(text: string, target: string): string {
  return text.replace(READY_PATTERN, () => readyLine(target))
}

export const DEFAULT_DECIDER = 'operator'

/**
 * The decider a decline records: a role when nobody is named, since a git name
 * would be copied into plans. A blank name is refused, never defaulted.
 */
export function deciderFor(by: string | undefined): string | undefined {
  if (by === undefined) return DEFAULT_DECIDER
  const name = by.trim()
  return name.length > 0 ? name : undefined
}

/**
 * Builds the `Declined:` line recording why a task was decided against and by
 * whom. Free prose after the colon, since the line names no file to link,
 * unlike `planLine`.
 */
export function declineLine(reason: string, by: string, date: string): string {
  return `Declined: ${reason}, ${by} on ${date}`
}

/**
 * Lines a `Declined:` line anchors after, mirroring `record.ts`'s
 * `ORIGIN_PREFIXES` plus `Pull request:`, since a decline can follow a pull
 * request that never merged, and `Sessions:`, which sit above whatever ended it.
 */
const DECLINE_ANCHOR_PREFIXES = [
  'Plan:',
  'Groundwork:',
  'Intake:',
  'Issue:',
  'Pull request:',
  SESSIONS_PREFIX,
] as const

function lastAnchorLine(lines: readonly string[]): number | undefined {
  let found: number | undefined

  for (const [index, line] of lines.entries()) {
    if (DECLINE_ANCHOR_PREFIXES.some((prefix) => line.startsWith(prefix))) {
      found = index
    }
  }

  return found
}

/**
 * Places the `Declined:` line after the origin lines a task carries, the same
 * scan-and-anchor shape `writePullRequestLine` carries. A decline runs once
 * per task, so there is no existing line to correct.
 */
function insertDeclinedLine(text: string, line: string): string {
  const lines = text.split('\n')
  const anchor = lastAnchorLine(lines)

  if (anchor !== undefined) {
    lines.splice(anchor + 1, 0, line)
    return lines.join('\n')
  }

  const heading = lines.findIndex((entry) => entry.startsWith('# '))
  if (heading === -1) return `${line}\n${text}`

  lines.splice(heading + 1, 0, '', line)
  return lines.join('\n')
}

/**
 * Drops the archived task's row from the ordering table. Rows are matched by
 * the link they carry rather than by a line pattern, because a row holds links
 * and prose that a stream edit against it would rewrite in place.
 */
export function removePriorityRow(
  text: string,
  stem: string,
): { readonly text: string; readonly removed: boolean } {
  const target = `](${stem}.md)`
  const lines = text.split('\n')
  const kept = lines.filter((line) => !isRowFor(line, target))

  return { text: kept.join('\n'), removed: kept.length !== lines.length }
}

/**
 * A row is about the task its first cell links first, as the board reads it. A
 * later link is a reference, such as a blocker pointing at what it waits on, and
 * matching anywhere in the line would delete that task's row alongside it.
 */
function isRowFor(line: string, target: string): boolean {
  const trimmed = line.trimStart()
  if (!trimmed.startsWith('|')) return false

  const [, first] = trimmed.split('|')
  return first !== undefined && opensOnLink(first, target)
}

/**
 * Drops the task's bullet from the backlog. A backlog line is a
 * bullet carrying a link rather than a table row, so the match is a bullet
 * prefix and the link target rather than `isRowFor`'s pipe-delimited cell.
 */
export function removeBacklogRow(
  text: string,
  stem: string,
): { readonly text: string; readonly removed: boolean } {
  const target = `](${stem}.md)`
  const lines = text.split('\n')
  const kept = lines.filter((line) => !isBulletFor(line, target))

  return { text: kept.join('\n'), removed: kept.length !== lines.length }
}

/**
 * A bullet is about a task when its first link targets it. A later link is a
 * reference, such as a note on what the bullet waits for, and matching anywhere
 * would drop that other task's line from a file no history backs.
 */
function isBulletFor(line: string, target: string): boolean {
  const trimmed = line.trimStart()
  if (!/^[-*]\s/.test(trimmed)) return false

  return opensOnLink(trimmed, target)
}

/** Whether the first link in the text is the one to `target`. */
function opensOnLink(text: string, target: string): boolean {
  const first = text.indexOf('](')
  return first !== -1 && text.startsWith(target, first)
}

/**
 * Resolves the `Plan:` target against the board and the project root both, as
 * `task-complete` does, returning the path since the citation count compares
 * where targets land. The archive is subtracted, or an archived plan reads live.
 */
export function resolveLivePlan(
  target: string,
  dir: string,
  root: string,
): string | undefined {
  // Both roots are tested, since a line spelling a root the tree has left still points in.
  const plans = recordDirs(root, PLANS)
  const archives = recordDirs(root, PLANS, ARCHIVE)
  const live = (path: string): boolean =>
    plans.some((dir) => isUnder(path, dir)) &&
    !archives.some((dir) => isUnder(path, dir))
  const fromBoard = resolve(dir, target)
  const fromRoot = resolve(root, target)

  if (live(fromBoard)) return atOneRoot(fromBoard, plans, root)
  if (live(fromRoot)) return atOneRoot(fromRoot, plans, root)
  return undefined
}

/**
 * Restates a live plan path at the root this tree resolves, so two tasks naming
 * one plan through different roots compare equal. Without it a sibling's
 * citation reads as absent and refuses an archive it should allow.
 */
function atOneRoot(path: string, plans: string[], root: string): string {
  const at = plans.find((dir) => isUnder(path, dir))

  return at === undefined
    ? path
    : join(recordDir(root, PLANS), relative(at, path))
}

/**
 * Names the other live tasks whose `Plan:` line lands on the same file, the rule
 * the `post-merge` hook applies, so a plan another task cites is left. The
 * closing task is excluded, since it cites the plan and the count never hits zero.
 */
export async function otherTasksCitingPlan(
  root: string,
  plan: string,
  closing: string,
): Promise<string[]> {
  const others = (await liveTasks(root)).filter(({ stem }) => stem !== closing)

  const read = await Promise.all(
    others.map(async ({ stem, dir, path }) => {
      const targets = readPlanTargets(await readFile(path, 'utf8'))
      const cites = targets.some(
        (target) => resolveLivePlan(target, dir, root) === plan,
      )
      return cites ? stem : undefined
    }),
  )

  return read.filter((stem): stem is string => stem !== undefined)
}

/**
 * Where a task's `Plan:` target resolves, which decides whether the plan is the
 * sweep's to move. `unstated` is a task with no line, distinct from one
 * resolving somewhere unexpected, and `several` links more than one plan.
 */
export const CITATION_LOCATIONS = [
  'unstated',
  'several',
  'live',
  'archived',
  'outside',
] as const

export type CitationLocation = (typeof CITATION_LOCATIONS)[number]

export interface PlanCitations {
  readonly ok: true
  readonly stem: string
  /** The one target the line carries. Undefined when it carries none or several. */
  readonly target: string | undefined
  /** Every target the line carries, in line order. */
  readonly targets: readonly string[]
  readonly location: CitationLocation
  /** Other live tasks landing on the same file. Empty unless `location` is `live`. */
  readonly citedBy: readonly string[]
}

export type CitationOutcome = PlanCitations | ArchiveRefused

/**
 * Answers where one task's plan sits and who else holds it, the whole of the
 * last-live-citation rule. It reports and never writes, so the archive and the
 * gate read one answer and the sweep keeps the move, retarget, and ordering.
 */
export async function planCitations(
  root: string,
  stem: string,
): Promise<CitationOutcome> {
  const found = await resolveTask(root, { kind: 'stem', stem })
  if ('ok' in found) return found

  const { dir, path } = found
  const targets = readPlanTargets(await readFile(path, 'utf8'))
  const [target] = targets
  if (target === undefined || targets.length > 1) {
    return {
      ok: true,
      stem,
      target: undefined,
      targets,
      location: target === undefined ? 'unstated' : 'several',
      citedBy: [],
    }
  }

  const live = resolveLivePlan(target, dir, root)
  if (!live) {
    const location = resolvesUnder(
      target,
      dir,
      root,
      recordDirs(root, PLANS, ARCHIVE),
    )
      ? 'archived'
      : 'outside'
    return { ok: true, stem, target, targets, location, citedBy: [] }
  }

  return {
    ok: true,
    stem,
    target,
    targets,
    location: 'live',
    citedBy: await otherTasksCitingPlan(root, live, stem),
  }
}

/**
 * Runs the two-base resolution `resolveLivePlan` applies against folders other
 * than the live ones, so an archived plan is read as archived whichever base the
 * task wrote its path against and whichever record root it spelled.
 */
function resolvesUnder(
  target: string,
  dir: string,
  root: string,
  dirs: readonly string[],
): boolean {
  const fromBoard = resolve(dir, target)
  const fromRoot = resolve(root, target)

  return dirs.some(
    (resolved) => isUnder(fromBoard, resolved) || isUnder(fromRoot, resolved),
  )
}

export async function listTaskStems(dir: string): Promise<string[]> {
  const entries = await readdir(dir)

  return entries
    .filter((entry) => entry.endsWith('.md'))
    .map((entry) => entry.slice(0, -'.md'.length))
    .filter((stem) => !isReservedStem(stem))
    .sort()
}

/** The tasks whose `Pull request:` line lists the number, whichever folder each sits in. */
export async function matchByPullRequest<T extends { readonly path: string }>(
  tasks: readonly T[],
  number: number,
): Promise<T[]> {
  const read = await Promise.all(
    tasks.map(async (task) => ({
      task,
      numbers: readPullRequest(await readFile(task.path, 'utf8')),
    })),
  )

  return read
    .filter(({ numbers }) => numbers.includes(number))
    .map(({ task }) => task)
}

/** Each stem with the path it has in the archive, which `liveTasks` never lists. */
export function archivedTasks(
  root: string,
  stems: readonly string[],
): { readonly stem: string; readonly path: string }[] {
  return stems.map((stem) => ({
    stem,
    path: join(archiveDir(root), `${stem}.md`),
  }))
}

/**
 * Generic over the refusal vocabulary so `archiveTask` and `declineTask` share
 * one builder despite answering with two disjoint reason sets.
 */
function refuse<Reason extends string>(
  reason: Reason,
  message: string,
  detail: readonly string[] = [],
): {
  readonly ok: false
  readonly reason: Reason
  readonly message: string
  readonly detail: readonly string[]
} {
  return { ok: false, reason, message, detail }
}

export interface UnmatchedStem {
  readonly reason: 'no-match' | 'ambiguous'
  readonly message: string
  readonly detail: readonly string[]
}

/**
 * The three-way refusal a bare stem earns once it fails an exact match: one
 * task starts with it, several do, or none does. `resolveTask` here and in
 * `record.ts` refuse this way, so the wording lives once.
 */
export function describeUnmatchedStem(
  stems: readonly string[],
  name: string,
): UnmatchedStem {
  const prefixed = stems.filter((stem) => stem.startsWith(name))
  if (prefixed.length === 1) {
    const [match] = prefixed
    return {
      reason: 'no-match',
      message: `${name} does not name a task by itself. One task starts with it: ${match}. Pass the full name instead.`,
      detail: [match],
    }
  }
  if (prefixed.length > 1) {
    return {
      reason: 'ambiguous',
      message: `${name} does not name a task by itself. ${prefixed.length} tasks start with it. Pass the full name instead.`,
      detail: prefixed,
    }
  }
  return {
    reason: 'no-match',
    message: `No task named ${name} on the board.`,
    detail: stems,
  }
}

/** A selector naming no single live task, a refusal both `archive` and `decline` answer with. */
interface TaskUnresolved {
  readonly ok: false
  readonly reason: 'no-board' | UnmatchedStem['reason']
  readonly message: string
  readonly detail: readonly string[]
}

async function resolveTask(
  root: string,
  selector: TaskSelector,
): Promise<LocatedTask | TaskUnresolved> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${relative(root, dir)}.`)
  }

  const tasks = await liveTasks(root)

  if (selector.kind === 'stem') {
    const found = tasks.find(({ stem }) => stem === selector.stem)
    if (found) return found

    const { reason, message, detail } = describeUnmatchedStem(
      tasks.map(({ stem }) => stem),
      selector.stem,
    )
    return refuse(reason, message, detail)
  }

  const matched = await matchByPullRequest(tasks, selector.number)

  if (matched.length === 0) {
    return refuse('no-match', `No task names pull request #${selector.number}.`)
  }

  if (matched.length > 1) {
    return refuse(
      'ambiguous',
      `${matched.length} tasks name pull request #${selector.number}. One task, one pull request.`,
      matched.map(({ stem }) => stem),
    )
  }

  return matched[0]
}

export interface ResolvedTask extends LocatedTask {
  readonly text: string
}

export type ArchiveCheck =
  | { readonly ok: true; readonly task: ResolvedTask }
  | {
      readonly ok: false
      readonly refusal: ArchiveRefused
      /** The one task the selector named, absent when it named none or several. */
      readonly task?: ResolvedTask
    }

/**
 * Answers whether a task can archive now, and writes nothing. `archiveTask`
 * and the merge's board read both call this, so the two never disagree about
 * one task.
 */
export async function checkArchive(
  root: string,
  selector: TaskSelector,
): Promise<ArchiveCheck> {
  const found = await resolveTask(root, selector)
  if ('ok' in found) return { ok: false, refusal: found }

  const task = { ...found, text: await readFile(found.path, 'utf8') }
  const refusal = archiveRefusal(task, selector)

  return refusal ? { ok: false, refusal, task } : { ok: true, task }
}

function archiveRefusal(
  { stem, text }: ResolvedTask,
  selector: TaskSelector,
): ArchiveRefused | undefined {
  // An earlier slice merging late would find every box ticked, so only the last number closes.
  const last = readPullRequest(text).at(-1)
  if (selector.kind === 'pull-request' && last !== selector.number) {
    return refuse(
      'earlier-slice',
      `${stem} lists #${last} after #${selector.number}, so the task closes when #${last} merges.`,
    )
  }

  // A branch ticks its outcome before its number is recorded, and a hand archive skips this.
  const pending = readPendingBranches(text)
  if (selector.kind === 'pull-request' && pending.length > 0) {
    return refuse(
      'pending-branch',
      `${stem} still waits on ${pending.join(', ')}, which closed an outcome before its own pull request was recorded, so the task closes when that pull request merges.`,
      pending,
    )
  }

  const { open, closed, cut, operator } = readOutcomes(text)

  if (open.length > 0) {
    const openPositionsList = openPositions(text)
    return refuse(
      'open-outcomes',
      `${stem} has ${open.length} open outcome(s), at position(s) ${openPositionsList.join(', ')}. Close them, or cut one with \`canon tasks outcome ${stem} --cut ${openPositionsList[0]} --reason <why>\`, then archive.`,
      open,
    )
  }

  if (closed.length === 0 && cut.length === 0 && operator.length === 0) {
    return refuse(
      'no-outcomes',
      `${stem} carries no outcomes, so nothing marks it shipped.`,
    )
  }

  return undefined
}

/** The refusals a merged slice's own plan still moves on, while its task stays open. */
const SLICE_REFUSALS: readonly ArchiveRefusal[] = [
  'earlier-slice',
  'open-outcomes',
]

/**
 * Archives one task as a single unit: the move, the ordering-row and backlog
 * bullet removal, and the index regen. The hook and `task-complete` both call
 * this, so every gate refuses rather than reports, as nobody is watching.
 */
export async function archiveTask(
  root: string,
  selector: TaskSelector,
  options: ArchiveOptions = {},
): Promise<ArchiveOutcome> {
  const check = await checkArchive(root, selector)

  if (!check.ok) {
    const { refusal, task } = check
    if (refusal.reason === 'no-match') {
      return (await finishNamed(root, selector)) ?? refusal
    }
    return task &&
      selector.kind === 'pull-request' &&
      SLICE_REFUSALS.includes(refusal.reason)
      ? withMergedSlice(
          refusal,
          { root, ...task, number: selector.number },
          options.head ?? ghHeadReader(root),
        )
      : refusal
  }

  const { stem, dir, path: from, text } = check.task
  const { closed, cut, operator } = readOutcomes(text)

  const plans = await plansToArchive(dir, root, stem, text)
  const ready =
    plans.moves.length > 0 &&
    (await readyToArchive(dir, root, text, plans.moves))
  const destination = archiveDir(root)
  const to = join(destination, `${stem}.md`)

  // Plans move first and the folder follows, so a failed rename never strands a pointer.
  await movePlans(plans.moves)

  if (ready) {
    await mkdir(dirname(ready.to), { recursive: true })
    await rename(ready.from, ready.to)
    await retargetReadyInPlans(plans.moves, basename(ready.from))
  }

  await mkdir(destination, { recursive: true })
  await rename(from, to)
  const retargeted = rebaseRelativeLinks(
    retargetPlanLine(text, plans.links(dir)),
    dir,
    destination,
  )
  await writeFile(
    to,
    ready
      ? retargetReadyLine(retargeted, `${linkTo(destination, ready.to)}/`)
      : retargeted,
  )

  return {
    ok: true,
    stem,
    from,
    to,
    ...(await clearFromBoard(root, stem, from, to)),
    plans: plans.moves,
    ready: ready || undefined,
    closed: closed.length,
    cut: cut.length,
    operatorChecks: operator,
  }
}

type BoardCleared = Pick<
  ArchiveSuccess,
  | 'priorityRowRemoved'
  | 'backlogRowRemoved'
  | 'indexRegenerated'
  | 'relinked'
  | 'relinkFailed'
>

/** Every step after the task file moves, each safe to repeat, since a stopped run is finished by running them again. */
async function clearFromBoard(
  root: string,
  stem: string,
  from: string,
  to: string,
): Promise<BoardCleared> {
  const dir = tasksDir(root)
  const { relinked, failed } = await repointInboundLinks(root, from, to)
  const priorityRowRemoved = await clearPriorityRow(dir, stem)
  const lineRemoved = await clearBacklogRow(join(dir, BACKLOG), stem)
  // Cleared by hand too, since a sibling with broken frontmatter fails the regen.
  await clearBacklogRow(join(backlogDir(root), INDEX_FILE), stem)

  return {
    priorityRowRemoved,
    backlogRowRemoved: lineRemoved || dirname(from) === backlogDir(root),
    indexRegenerated: await regenTaskIndexes(root),
    relinked,
    relinkFailed: failed,
  }
}

/**
 * Regenerates the backlog index ahead of the board's, which lists it, and says
 * whether the board's was rewritten. A folder with no index is left without one.
 */
export async function regenTaskIndexes(root: string): Promise<boolean> {
  await regenOne(backlogDir(root), { dryRun: false })
  const { action } = await regenOne(tasksDir(root), { dryRun: false })
  return action === 'written'
}

/** Whether the backlog index still lists a task, which it does until the regen after a move. */
async function backlogIndexLists(
  root: string,
): Promise<(stem: string) => boolean> {
  const index = await readIfPresent(join(backlogDir(root), INDEX_FILE))
  return (stem) => removeBacklogRow(index, stem).removed
}

/**
 * The archived tasks a row, a backlog bullet, or the backlog index is still about,
 * each left by an archive that stopped after its file moved. A stem that is live
 * again is not one.
 */
export async function stoppedArchives(root: string): Promise<string[]> {
  const dir = tasksDir(root)
  const archived = archiveDir(root)
  if (!existsSync(archived)) return []

  const [stems, priority, backlog, isIndexed] = await Promise.all([
    listTaskStems(archived),
    readIfPresent(join(dir, 'priority.md')),
    readIfPresent(join(dir, BACKLOG)),
    backlogIndexLists(root),
  ])
  return stems.filter(
    (stem) =>
      !locateTask(root, stem) &&
      (removePriorityRow(priority, stem).removed ||
        removeBacklogRow(backlog, stem).removed ||
        isIndexed(stem)),
  )
}

async function readIfPresent(path: string): Promise<string> {
  return existsSync(path) ? readFile(path, 'utf8') : ''
}

/** Finishes every archive that stopped partway, whichever pull request closed the task. */
export async function finishStoppedArchives(
  root: string,
): Promise<ArchiveSuccess[]> {
  const finished: ArchiveSuccess[] = []
  for (const stem of await stoppedArchives(root)) {
    finished.push(await finishArchive(root, stem))
  }
  return finished
}

/** Finishes the one stopped archive the selector names, undefined when it names none or several. */
async function finishNamed(
  root: string,
  selector: TaskSelector,
): Promise<ArchiveSuccess | undefined> {
  const stopped = await stoppedArchives(root)
  const named =
    selector.kind === 'stem'
      ? stopped.filter((stem) => stem === selector.stem)
      : (
          await matchByPullRequest(
            archivedTasks(root, stopped),
            selector.number,
          )
        ).map(({ stem }) => stem)
  return named.length === 1 ? finishArchive(root, named[0]) : undefined
}

async function finishArchive(
  root: string,
  stem: string,
): Promise<ArchiveSuccess> {
  const wasParked = (await backlogIndexLists(root))(stem)
  const from = join(wasParked ? backlogDir(root) : tasksDir(root), `${stem}.md`)
  const to = join(archiveDir(root), `${stem}.md`)
  const { closed, cut, operator } = readOutcomes(await readFile(to, 'utf8'))

  return {
    ok: true,
    stem,
    from,
    to,
    ...(await clearFromBoard(root, stem, from, to)),
    plans: [],
    ready: undefined,
    closed: closed.length,
    cut: cut.length,
    operatorChecks: operator,
  }
}

interface MergedSlice {
  readonly dir: string
  readonly root: string
  readonly stem: string
  readonly text: string
  readonly number: number
}

/**
 * Moves the slice plan a merged pull request built into the archive while its
 * task stays open, and retargets the `Plan:` line at it. Only a plan whose
 * derived branch is the head moves, and one another live task cites stays.
 */
async function withMergedSlice(
  refused: ArchiveRefused,
  merged: MergedSlice,
  head: HeadReader,
): Promise<ArchiveRefused> {
  const { dir, root, stem, text } = merged
  const live = readPlanTargets(text).flatMap((target) => {
    const path = resolveLivePlan(target, dir, root)
    return path && existsSync(path) ? [{ target, path }] : []
  })
  if (new Set(live.map((entry) => entry.path)).size < 2) return refused

  const branch = await head(merged.number)
  if (branch === undefined) return refused

  const slice = live.find((entry) => {
    const derived = planBranch(root, entry.path)
    return derived.ok && derived.branch === branch
  })
  if (!slice) return refused

  const shared = await otherTasksCitingPlan(root, slice.path, stem)
  if (shared.length > 0) return refused

  const move = {
    from: slice.path,
    to: join(recordDir(root, PLANS, ARCHIVE), basename(slice.path)),
  }
  if (existsSync(move.to)) return refused

  await movePlans([move])
  const targets = live.filter((entry) => entry.path === slice.path)
  await writeFile(
    join(dir, `${stem}.md`),
    retargetPlanLine(
      text,
      new Map(targets.map((entry) => [entry.target, linkTo(dir, move.to)])),
    ),
  )
  // The row is rendered again to drop the slice from its Plan and Touches cells.
  await rerenderRow(root, stem)

  return { ...refused, slice: move }
}

/**
 * Reads a pull request's head branch through `gh`, in the repository `root`
 * resolves to. No `gh` on the path, or a failed read, answers undefined, so a
 * machine without it keeps a slice plan live rather than guessing.
 */
export function ghHeadReader(root: string): HeadReader {
  return async (pullRequest) => {
    if (Bun.which('gh') === null) return undefined

    try {
      // `gh` resolves its repository through git, so the hook's variables would misdirect it.
      const result = await execa(
        'gh',
        [
          'pr',
          'view',
          String(pullRequest),
          '--json',
          'headRefName',
          '--jq',
          '.headRefName',
        ],
        { cwd: root, timeout: GH_TIMEOUT_MS, env: gitEnv(), extendEnv: false },
      )
      const branch = result.stdout.trim()
      return branch.length > 0 ? branch : undefined
    } catch {
      return undefined
    }
  }
}

interface PlansToArchive {
  readonly moves: readonly PlanMove[]
  /** Each moved target as the line wrote it, mapped to its link from `taskDir`. */
  readonly links: (taskDir: string) => ReadonlyMap<string, string>
}

/**
 * The plans this task carries into the archive, one per live `Plan:` target,
 * inside the archive so an unwatched hook leaves none live. A plan another live
 * task cites stays, and a mistyped target moves nothing, not parking the board.
 */
async function plansToArchive(
  dir: string,
  root: string,
  stem: string,
  text: string,
): Promise<PlansToArchive> {
  const read = await Promise.all(
    readPlanTargets(text).map(async (target) => {
      const live = resolveLivePlan(target, dir, root)
      if (!live || !existsSync(live)) return undefined

      const shared = await otherTasksCitingPlan(root, live, stem)
      return shared.length > 0 ? undefined : { target, live }
    }),
  )

  const moves = new Map<string, PlanMove>()
  const targets = new Map<string, string>()
  for (const entry of read) {
    if (!entry) continue
    const to = join(recordDir(root, PLANS, ARCHIVE), basename(entry.live))
    moves.set(entry.live, { from: entry.live, to })
    targets.set(entry.target, to)
  }

  return {
    moves: [...moves.values()],
    links: (taskDir) =>
      new Map(
        [...targets].map(([target, to]) => [target, linkTo(taskDir, to)]),
      ),
  }
}

async function movePlans(moves: readonly PlanMove[]): Promise<void> {
  for (const move of moves) {
    await mkdir(dirname(move.to), { recursive: true })
    await rename(move.from, move.to)
  }
}

/**
 * The ready folder that travels with the plan, read from the task's `Ready:`
 * line or a folder path in the plan's text. It moves only with a plan settled by
 * `plansToArchive`, and a target naming no folder, or one taken, yields nothing.
 */
async function readyToArchive(
  dir: string,
  root: string,
  text: string,
  plans: readonly PlanMove[],
): Promise<ReadyMove | undefined> {
  const planTexts = await Promise.all(
    plans.map((plan) => readFile(plan.from, 'utf8')),
  )
  const live = [text, ...planTexts]
    .map((candidate) => readyFolder(dir, root, candidate))
    .find((folder) => folder !== undefined)
  if (!live) return undefined

  const to = join(recordDir(root, READY, ARCHIVE), basename(live))
  if (existsSync(to)) return undefined

  return { from: live, to }
}

function readyFolder(
  dir: string,
  root: string,
  text: string,
): string | undefined {
  const target = readReadyTarget(text)
  const named = target ? [resolve(dir, target), resolve(root, target)] : []
  const constrained = [...text.matchAll(READY_PATH_PATTERN)].map(([, , name]) =>
    join(recordDir(root, READY), name),
  )
  const archives = recordDirs(root, READY, ARCHIVE)

  return [...named, ...constrained].find(
    (path) =>
      recordDirs(root, READY).some((base) => dirname(path) === base) &&
      basename(path) !== ARCHIVE &&
      !archives.some((base) => isUnder(path, base)) &&
      existsSync(path),
  )
}

async function retargetReadyInPlans(
  plans: readonly PlanMove[],
  folder: string,
): Promise<void> {
  await Promise.all(
    plans.map(async (plan) => {
      const text = await readFile(plan.to, 'utf8')
      const retargeted = retargetReadyPaths(text, folder)
      if (retargeted !== text) await writeFile(plan.to, retargeted)
    }),
  )
}

/** Points the plan's literal folder paths at `ready/archive/`, since the folder no longer sits where they say. */
function retargetReadyPaths(text: string, folder: string): string {
  return text.replace(
    READY_PATH_PATTERN,
    (whole: string, prefix: string, name: string) =>
      name === folder ? `${prefix}${ARCHIVE}/${name}` : whole,
  )
}

/**
 * The archived plan as the archived task cites it. Both halves land a folder
 * deeper than the live pair, so the link is measured between the two
 * destinations rather than written as the `../plans/` the live task carried.
 */
export function linkTo(taskDir: string, plan: string): string {
  return relative(taskDir, plan).split(sep).join('/')
}

const MARKDOWN_LINK_PATTERN = /(\]\()([^)\s]+)/g
/** The capture group makes `split` keep each code span, at the odd positions. */
const INLINE_CODE_PATTERN = /(`+[^`]*`+)/
/** A reference-style definition, whose target is the whole line past the label. */
const REFERENCE_DEFINITION_PATTERN = /^(\s{0,3}\[[^\]]+\]:[ \t]*)(\S+)[ \t]*$/
const BARE_ORIGIN_PATTERN =
  /^((?:Plan|Ready|Groundwork|Intake):[ \t]*)([^\s[\]()]+)[ \t]*$/

function isRelativeTarget(target: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)
}

function splitSuffix(target: string): { path: string; suffix: string } {
  const suffixAt = target.search(/[#?]/)

  return suffixAt === -1
    ? { path: target, suffix: '' }
    : { path: target.slice(0, suffixAt), suffix: target.slice(suffixAt) }
}

function rebaseTarget(target: string, fromDir: string, toDir: string): string {
  if (!isRelativeTarget(target)) return target

  const { path, suffix } = splitSuffix(target)
  if (path === '') return target

  const rebased = relative(toDir, resolve(fromDir, path)).split(sep).join('/')
  const slash = path.endsWith('/') ? '/' : ''

  return `${rebased}${slash}${suffix}`
}

/**
 * Re-resolves every relative link in a task written for `fromDir` so it reads
 * the same target from `toDir`. Fenced samples stay verbatim, and a URL, an
 * anchor, or a rooted path names nothing depth changes.
 */
export function rebaseRelativeLinks(
  text: string,
  fromDir: string,
  toDir: string,
): string {
  if (fromDir === toDir) return text

  const lines = text.split('\n')
  const fenced = fenceMask(lines)

  return lines
    .map((line, index) => {
      if (fenced[index]) return line

      const definition = REFERENCE_DEFINITION_PATTERN.exec(line)
      if (definition) {
        return `${definition[1]}${rebaseTarget(definition[2], fromDir, toDir)}`
      }

      const bare = BARE_ORIGIN_PATTERN.exec(line)
      if (bare?.[2].includes('/')) {
        return `${bare[1]}${rebaseTarget(bare[2], fromDir, toDir)}`
      }

      return line
        .split(INLINE_CODE_PATTERN)
        .map((part, position) =>
          position % 2 === 1
            ? part
            : part.replace(
                MARKDOWN_LINK_PATTERN,
                (_whole: string, open: string, target: string) =>
                  `${open}${rebaseTarget(target, fromDir, toDir)}`,
              ),
        )
        .join('')
    })
    .join('\n')
}

/**
 * A link resolving to `from`, rewritten to read `to` from the citing file's own
 * folder. Resolution decides the match, so a link naming the same stem in
 * another folder is left as written.
 */
function repointTarget(
  target: string,
  fileDir: string,
  from: string,
  to: string,
): string | undefined {
  if (!isRelativeTarget(target)) return undefined

  const { path, suffix } = splitSuffix(target)
  if (path === '' || resolve(fileDir, path) !== from) return undefined

  return `${relative(fileDir, to).split(sep).join('/')}${suffix}`
}

export function repointLinks(
  text: string,
  fileDir: string,
  from: string,
  to: string,
): { text: string; links: number } {
  const lines = text.split('\n')
  const fenced = fenceMask(lines)
  let links = 0

  const repointed = lines.map((line, index) => {
    if (fenced[index]) return line

    const definition = REFERENCE_DEFINITION_PATTERN.exec(line)
    if (definition) {
      const next = repointTarget(definition[2], fileDir, from, to)
      if (next === undefined) return line

      links += 1
      return `${definition[1]}${next}`
    }

    return line
      .split(INLINE_CODE_PATTERN)
      .map((part, position) =>
        position % 2 === 1
          ? part
          : part.replace(
              MARKDOWN_LINK_PATTERN,
              (whole: string, open: string, target: string) => {
                const next = repointTarget(target, fileDir, from, to)
                if (next === undefined) return whole

                links += 1
                return `${open}${next}`
              },
            ),
      )
      .join('')
  })

  return { text: repointed.join('\n'), links }
}

/**
 * Rewrites every link in the task folders that resolves to the moved task, so a
 * citation follows the file. A failed read or write lands in `failed` and is
 * never thrown, since the unattended hook cannot redo the steps after it.
 */
export async function repointInboundLinks(
  root: string,
  from: string,
  to: string,
): Promise<RepointOutcome> {
  const moved = resolve(from)
  const destination = resolve(to)
  const relinked: InboundRelink[] = []
  const failed: RelinkFailure[] = []

  for (const dir of [
    tasksDir(root),
    backlogDir(root),
    archiveDir(root),
    declinedDir(root),
  ]) {
    if (!existsSync(dir)) continue

    let names: string[]
    try {
      names = (await readdir(dir)).filter((name) => name.endsWith('.md'))
    } catch (error) {
      failed.push({ file: dir, message: describeError(error) })
      continue
    }
    names.sort()

    for (const name of names) {
      const file = join(dir, name)
      if (isReservedStem(name.slice(0, -'.md'.length))) continue
      // A move that keeps the old copy until last must not edit it here.
      if ([moved, destination].includes(resolve(file))) continue

      try {
        const repointed = repointLinks(
          await readFile(file, 'utf8'),
          dir,
          moved,
          destination,
        )
        if (repointed.links === 0) continue

        await writeFile(file, repointed.text)
        relinked.push({ file, links: repointed.links })
      } catch (error) {
        failed.push({ file, message: describeError(error) })
      }
    }
  }

  return { relinked, failed }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function clearPriorityRow(dir: string, stem: string): Promise<boolean> {
  const path = join(dir, 'priority.md')
  if (!existsSync(path)) return false

  const { text, removed } = removePriorityRow(
    await readFile(path, 'utf8'),
    stem,
  )
  if (removed) await writeFile(path, text)

  return removed
}

async function clearBacklogRow(path: string, stem: string): Promise<boolean> {
  if (!existsSync(path)) return false

  const { text, removed } = removeBacklogRow(await readFile(path, 'utf8'), stem)
  if (removed) await writeFile(path, text)

  return removed
}

/**
 * Declines one task as a single unit: the move, the ordering-or-backlog row
 * removal, and the index regen. It carries no outcome-state gate, since a task
 * decided against can sit at any state, as `DECLINE_REFUSALS` states.
 */
export async function declineTask(
  root: string,
  stem: string,
  reason: string,
  by: string,
): Promise<DeclineOutcome> {
  const found = await resolveTask(root, { kind: 'stem', stem })
  if ('ok' in found) return found

  const { dir, path: from } = found
  const text = await readFile(from, 'utf8')

  const plans = await plansToArchive(dir, root, stem, text)
  const destination = declinedDir(root)
  const to = join(destination, `${stem}.md`)

  // The plans move first, as in archiveTask, so the retarget describes files already moved.
  await movePlans(plans.moves)

  await mkdir(destination, { recursive: true })
  await rename(from, to)

  const date = new Date().toISOString().slice(0, 10)
  const declined = insertDeclinedLine(
    rebaseRelativeLinks(
      retargetPlanLine(text, plans.links(dir)),
      dir,
      destination,
    ),
    declineLine(reason, by, date),
  )
  await writeFile(to, declined)

  return {
    ok: true,
    stem,
    from,
    to,
    ...(await clearFromBoard(root, stem, from, to)),
    plans: plans.moves,
  }
}
