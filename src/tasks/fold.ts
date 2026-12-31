import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { shellQuote } from '@/cli/shell-quote'
import {
  type DeclineSuccess,
  declineTask,
  DEFAULT_DECIDER,
  describeUnmatchedStem,
  fenceMask,
  linkTo,
  OUTCOME_PATTERN,
  readOutcomes,
  readPlanTargets,
  readSessions,
  rebaseRelativeLinks,
  resolveLivePlan,
  SESSIONS_PREFIX,
  tasksDir,
} from '@/tasks/archive'
import {
  type Board,
  type BoardRefusal,
  checkWaiting,
  findRow,
  type LinkPromotion,
  parseBoard,
  PLANNED_WAITING,
  promoteOnLink,
  rerenderRow,
  withBoardLock,
} from '@/tasks/board'
import { readIssues } from '@/tasks/closes'
import { liveTasks, locateTask } from '@/tasks/locate'
import {
  appendOutcomeLines,
  writePlanLine,
  writeSessionsLine,
} from '@/tasks/record'
import {
  BOARD_GROUPS,
  orderingPath,
  readBlockerClauses,
  statesRank,
} from '@/tasks/validate'

/** `plans-differ` and `started` are board states, and `unreadable-line` is text a copy would drop. */
export const FOLD_REFUSALS = [
  'no-board',
  'no-match',
  'ambiguous',
  'bad-input',
  'started',
  'plans-differ',
  'no-outcomes',
  'unreadable-line',
  'unreadable-row',
  'board-busy',
] as const

export type FoldRefusal = (typeof FOLD_REFUSALS)[number]

export interface FoldRefused {
  readonly ok: false
  readonly reason: FoldRefusal | BoardRefusal
  readonly message: string
  readonly detail: readonly string[]
}

/** What the lead gained. A repeated run lists only what the first one left out. */
interface Carried {
  readonly outcomes: readonly string[]
  readonly alreadyPresent: readonly string[]
  readonly issues: readonly number[]
  readonly plans: readonly string[]
  /** Names of the sessions the lead gained. */
  readonly sessions: readonly string[]
  /** Whether any finding was copied. */
  readonly findings: boolean
}

export interface FoldSuccess extends Carried {
  readonly ok: true
  readonly stem: string
  readonly into: string
  readonly path: string
  readonly declined: DeclineSuccess
  /** Rows whose `Waiting on` cell blocks on the folded row, left as written. */
  readonly waiting: readonly string[]
  /** The folded row's `Waiting on` cell, unless it had none or the lead holds the same. */
  readonly waitedOn: string | undefined
  readonly board: LinkPromotion
}

export type FoldOutcome = FoldSuccess | FoldRefused

function refuse(
  reason: FoldRefusal,
  message: string,
  detail: readonly string[] = [],
): FoldRefused {
  return { ok: false, reason, message, detail }
}

/** The file's lines, with each one inside a fenced sample blanked in place. */
function liveLines(text: string): string[] {
  const lines = text.split('\n')
  const fenced = fenceMask(lines)

  return lines.map((line, index) => (fenced[index] ? '' : line))
}

/** The span of a `## <name>` section's body, blank edges trimmed. */
export function sectionSpan(
  text: string,
  name: string,
): { readonly start: number; readonly end: number } | undefined {
  const live = liveLines(text)
  const lines = text.split('\n')
  const heading = live.findIndex((line) => line.trimEnd() === `## ${name}`)
  if (heading === -1) return undefined

  const next = live.findIndex(
    (line, index) => index > heading && /^#{1,2} /.test(line),
  )
  let start = heading + 1
  let end = next === -1 ? lines.length : next
  while (end > start && lines[end - 1].trim() === '') end -= 1
  while (start < end && lines[start].trim() === '') start += 1

  return { start, end }
}

export function hasStarted(text: string): boolean {
  return (
    liveLines(text).some((line) =>
      /^(?:Pull request|Pending branch):\s*\S/.test(line),
    ) || readOutcomes(text).closed.length > 0
  )
}

/**
 * Lines a reader takes as naming nothing or takes in part, so a copy would drop
 * what they hold without a word.
 */
export function unreadableLines(text: string): string[] {
  const live = liveLines(text)

  return live.filter((line, index) => {
    if (/^Issue:\s*\S/.test(line)) return readIssues(line).length === 0
    if (line.startsWith(SESSIONS_PREFIX)) return readSessions(line).length === 0
    return OUTCOME_PATTERN.test(line) && /^\s+\S/.test(live[index + 1] ?? '')
  })
}

function withIssues(text: string, issues: readonly number[]): string {
  if (issues.length === 0) return text

  const added = issues.map((issue) => `#${issue}`).join(', ')
  const lines = text.split('\n')
  const live = liveLines(text)
  const existing = live.findIndex((line) => readIssues(line).length > 0)
  if (existing !== -1) {
    lines[existing] = `${lines[existing].trimEnd()}, ${added}`
    return lines.join('\n')
  }

  const origin = live.findLastIndex((line) =>
    /^(?:Plan|Groundwork|Intake):/.test(line),
  )
  const heading = live.findIndex((line) => line.startsWith('# '))
  if (origin === -1) lines.splice(heading + 1, 0, '', `Issue: ${added}`)
  else lines.splice(origin + 1, 0, `Issue: ${added}`)

  return lines.join('\n')
}

/**
 * Puts the row's sessions ahead of the lead's, since the last builder listed is
 * the one the board and the review handback read as holding the lead's branch.
 */
function withSessions(
  text: string,
  row: string,
): { readonly text: string; readonly added: readonly string[] } {
  const held = readSessions(text)
  const added = readSessions(row).filter(
    ({ sessionId }) => !held.some((entry) => entry.sessionId === sessionId),
  )
  const names = added.map(({ name }) => name)
  if (added.length === 0) return { text, added: names }

  if (held.length === 0) {
    const written = added.reduce(
      (lead, { name, sessionId }) =>
        writeSessionsLine(lead, name, sessionId).text,
      text,
    )
    return { text: written, added: names }
  }

  const lines = text.split('\n')
  const at = lines.findIndex((line) => line.startsWith(SESSIONS_PREFIX))
  const entries = [...added, ...held].map(
    ({ name, sessionId }) => `${name} (${sessionId})`,
  )
  lines[at] = `${SESSIONS_PREFIX} ${entries.join(', ')}`

  return { text: lines.join('\n'), added: names }
}

/**
 * Copies the row's findings under one line linking the row, which the decline
 * repoints at the retired file. A lead already carrying that line took a copy in
 * an earlier run, so only lines it lacks are added.
 */
function withFindings(
  text: string,
  row: string,
  { stem, link }: { readonly stem: string; readonly link: string },
  today: string,
): { readonly text: string; readonly added: boolean } {
  const source = sectionSpan(row, 'Findings')
  if (!source) return { text, added: false }

  const lines = text.split('\n')
  const section = sectionSpan(text, 'Findings')
  const held = section ? lines.slice(section.start, section.end) : []
  const isRepeat = held.some(
    (line) => line.startsWith('- **Folded in, ') && line.includes(`](${link})`),
  )
  const block = row
    .split('\n')
    .slice(source.start, source.end)
    .filter((line) => !isRepeat || line.trim() === '' || !held.includes(line))
  while (block[0]?.trim() === '') block.shift()
  if (block.length === 0) return { text, added: false }

  const copied = [
    `- **Folded in, ${today}:** [${stem}](${link}). Its findings follow.`,
    ...(isList(block[0]) ? [] : ['']),
    ...block,
  ]

  return { text: appendFindings(text, copied), added: true }
}

function isList(line: string): boolean {
  return /^(?:- |\s+\S)/.test(line)
}

/** Adds lines at the end of `## Findings`, opening the section at the end of a file with none. */
export function appendFindings(text: string, added: readonly string[]): string {
  const section = sectionSpan(text, 'Findings')
  if (!section) {
    return `${[text.trimEnd(), '', '## Findings', '', ...added].join('\n')}\n`
  }

  const lines = text.split('\n')
  const before = lines.slice(0, section.end)
  const joins = isList(before.at(-1) ?? '') && isList(added[0] ?? '')
  return [
    ...before,
    ...(joins ? [] : ['']),
    ...added,
    ...lines.slice(section.end),
  ].join('\n')
}

/** The plan file each link reaches, so two spellings of one path compare equal. */
function planPaths(
  text: string,
  dir: string,
  root: string,
): ReadonlyMap<string, string> {
  return new Map(
    readPlanTargets(text).map((target) => {
      const path = target.split('#')[0]
      return [target, resolveLivePlan(path, dir, root) ?? resolve(dir, path)]
    }),
  )
}

/** A task as the merge reads it, its links written from the lead's folder. */
interface Mergeable {
  readonly stem: string
  readonly text: string
  /** How the lead's file links this one. */
  readonly link: string
}

/** The lead's text holding everything the row does, or the refusal that stops the fold. */
function merge(
  root: string,
  dir: string,
  row: Mergeable,
  lead: Omit<Mergeable, 'link'>,
  today: string,
): { readonly text: string; readonly carried: Carried } | FoldRefused {
  const unreadable = [row, lead].flatMap(({ stem, text }) =>
    unreadableLines(text).map((line) => `${stem}: ${line}`),
  )
  if (unreadable.length > 0) {
    return refuse(
      'unreadable-line',
      'A line would not carry whole. Write each outcome on one line, Issue: as bare #NNN numbers, and Sessions: as name (sessionId) pairs, then run this again.',
      unreadable,
    )
  }

  const rowPlans = planPaths(row.text, dir, root)
  const leadPlans = planPaths(lead.text, dir, root)
  const missing = [...rowPlans].filter(
    ([, path]) => ![...leadPlans.values()].includes(path),
  )
  if (leadPlans.size > 0 && missing.length > 0) {
    const plans = [...rowPlans.keys(), ...leadPlans.keys()]
    return refuse(
      'plans-differ',
      `${row.stem} and ${lead.stem} link different plans, ${plans.join(' and ')}. Have a planner join them into one, then link it on both rows.`,
      plans,
    )
  }

  const plans = missing.map(([target]) => target)
  let text = lead.text
  for (const target of plans) {
    const written = writePlanLine(text, target, 'add')
    if (written.ok) text = written.text
  }

  const issues = readIssues(row.text).filter(
    (issue) => !readIssues(lead.text).includes(issue),
  )
  const sessions = withSessions(withIssues(text, issues), row.text)

  const findings = sectionSpan(row.text, 'Findings')
  const outsideFindings = row.text
    .split('\n')
    .filter(
      (_, index) =>
        !findings || index < findings.start || index >= findings.end,
    )
    .join('\n')
  const moving = readOutcomes(outsideFindings)
  const holds = readOutcomes(lead.text)
  const held = [...holds.open, ...holds.operator, ...holds.closed]
  const bodies = [...moving.open, ...moving.operator]
  const outcomes = appendOutcomeLines(
    sessions.text,
    bodies.filter((body) => !held.includes(body)),
  )
  if (!outcomes.section && bodies.length > 0) {
    return refuse(
      'no-outcomes',
      `${lead.stem} carries no ## Outcomes section to add to. Add the heading, then run this again.`,
    )
  }

  const copied = withFindings(outcomes.text, row.text, row, today)

  return {
    text: copied.text,
    carried: {
      outcomes: outcomes.added,
      alreadyPresent: bodies.filter((body) => held.includes(body)),
      issues,
      plans,
      sessions: sessions.added,
      findings: copied.added,
    },
  }
}

export async function readOrdering(root: string): Promise<Board | FoldRefused> {
  const path = orderingPath(root)
  const parse = parseBoard(existsSync(path) ? await readFile(path, 'utf8') : '')

  return parse.ok
    ? parse.board
    : refuse(
        'unreadable-row',
        `${path} holds a line no board command can place, so whether the row has started is unknown. Fix that line by hand first.`,
        [parse.line],
      )
}

export async function rowsWaitingOn(
  root: string,
  board: Board,
  stem: string,
): Promise<string[]> {
  const rows = BOARD_GROUPS.flatMap((group) => board.groups[group])
  const read = await Promise.all(
    rows.map(async (row) => {
      const clauses = await readBlockerClauses(row.waiting ?? '', root)
      return clauses.some((clause) => clause.stems.includes(stem))
    }),
  )

  return rows
    .filter((row, index) => read[index] && row.stem !== stem)
    .map((row) => row.stem)
}

/** A cell that ranks a row at the bottom of `## Needs a plan`, for a printed `place` call. */
export const CLOSING_WAITING = 'Not planned yet. Closes the group'

/**
 * A `## Needs a plan` cell `placeTask` accepts at the bottom of the group, where
 * the printed call lands. A cell too long to take the rank gives way to the
 * default, and the record still carries it as `waitedOn`.
 */
function rankedCell(waitedOn: string | undefined): string {
  if (waitedOn !== undefined && statesRank(waitedOn)) return waitedOn

  if (waitedOn === undefined) return CLOSING_WAITING

  const ranked = `${waitedOn.replace(/\.$/, '')}. Closes the group`
  return checkWaiting(ranked) ? CLOSING_WAITING : ranked
}

/**
 * Brings the lead's row up to date, lifting it out of `## Needs a plan` when it
 * now links one, since a planned row parked there fails `canon tasks validate`.
 */
async function refreshLead(
  root: string,
  stem: string,
  text: string,
  waitedOn: string | undefined,
): Promise<LinkPromotion> {
  const isPlanned = readPlanTargets(text).length > 0
  const promotion = isPlanned ? await promoteOnLink(root, stem) : undefined
  if (promotion?.moved) return promotion

  const written = await rerenderRow(root, stem)
  if (written.ok) {
    return {
      moved: false,
      from: written.group,
      note: promotion?.note ?? `already under ${written.group}`,
    }
  }
  if (written.reason !== 'no-row' && written.reason !== 'no-ordering') {
    return { moved: false, from: promotion?.from, note: written.message }
  }

  const [group, waiting] = isPlanned
    ? ['up-next', waitedOn ?? PLANNED_WAITING]
    : ['needs-a-plan', rankedCell(waitedOn)]
  return {
    moved: false,
    from: undefined,
    note: 'no row on the board',
    next: `canon tasks place ${stem} --group ${group} --waiting ${shellQuote(waiting)}`,
  }
}

/** The lead's cell as the refresh left it, since a lead moved to `## Up next` loses the one it had. */
async function leadCell(
  root: string,
  stem: string,
): Promise<string | undefined> {
  const board = await readOrdering(root)

  return 'ok' in board ? undefined : findRow(board, stem)?.row.waiting
}

/** The fold as written, with the lead's text and the row's own cell for the refresh that follows. */
interface Folded extends Omit<FoldSuccess, 'board'> {
  readonly text: string
}

async function foldLocked(
  root: string,
  stem: string,
  into: string,
  today: string,
): Promise<Folded | FoldRefused> {
  const [rowTask, leadTask] = [locateTask(root, stem), locateTask(root, into)]
  if (!rowTask || !leadTask) {
    const stems = (await liveTasks(root)).map((task) => task.stem)
    const unknown = rowTask ? into : stem
    const { reason, message, detail } = describeUnmatchedStem(stems, unknown)
    return refuse(reason, message, detail)
  }

  const board = await readOrdering(root)
  if ('ok' in board) return board

  const { dir, path } = leadTask
  const [row, lead] = await Promise.all([
    readFile(rowTask.path, 'utf8'),
    readFile(path, 'utf8'),
  ])
  const placed = findRow(board, stem)
  if (placed?.group === 'In flight' || hasStarted(row)) {
    return refuse(
      'started',
      `${stem} has started, being in flight or holding a branch, a pull request, or a ticked outcome. Let it ship as its own row, or fold ${into} into it instead.`,
      [stem],
    )
  }

  const merged = merge(
    root,
    dir,
    {
      stem,
      text: rebaseRelativeLinks(row, rowTask.dir, dir),
      link: linkTo(dir, rowTask.path),
    },
    { stem: into, text: lead },
    today,
  )
  if ('ok' in merged) return merged

  const waiting = await rowsWaitingOn(root, board, stem)
  if (merged.text !== lead) await writeFile(path, merged.text)

  const declined = await declineTask(
    root,
    stem,
    `Folded into ${into}`,
    DEFAULT_DECIDER,
  )
  if (!declined.ok) return declined

  return {
    ok: true,
    stem,
    into,
    path,
    text: merged.text,
    ...merged.carried,
    declined,
    waiting,
    waitedOn: placed?.row.waiting || undefined,
  }
}

/**
 * Moves what a row holds onto the lead, then declines the row. The lead is
 * written first, so a stop between the two leaves the text in both places and a
 * second run finishes the move.
 */
export async function foldTask(
  root: string,
  stem: string,
  into: string,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<FoldOutcome> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) {
    return refuse('no-board', `No task board at ${relative(root, dir)}.`)
  }
  if (stem === into) {
    return refuse('bad-input', `${stem} cannot fold into itself.`, [stem])
  }

  const folded = await withBoardLock<Folded | FoldRefused>(
    orderingPath(root),
    () => foldLocked(root, stem, into, today),
  )
  if (!folded.ok) return folded

  const { text, waitedOn, ...outcome } = folded
  const board = await refreshLead(root, into, text, waitedOn)
  const isHeld = (await leadCell(root, into)) === waitedOn

  return { ...outcome, board, waitedOn: isHeld ? undefined : waitedOn }
}
