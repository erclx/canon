import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { readPlanTargets, SESSION_ID_PATTERN, tasksDir } from '@/tasks/archive'
import {
  checkFixerPulls,
  compareFixers,
  fixerBrief,
  fixerLabel,
  fixerPulls,
  fixerTitle,
} from '@/dispatch/fixer'
import {
  checkJudgeFlags,
  checkJudgeTopic,
  judgeBrief,
  judgeLabel,
  judgeTopic,
} from '@/dispatch/judge'
import { readSavedLines, type SavedLines } from '@/dispatch/lines'
import {
  type DriftReader,
  type DriftUnread,
  type PlanDrift,
  readPlanDrift,
} from '@/dispatch/plan-drift'
import { checkClaim } from '@/sessions/claim'
import { planCandidates } from '@/tasks/answers'
import { branchOfPlan } from '@/tasks/branch'
import { LABEL_PATTERN } from '@/tasks/label'
import { liveTasks, locateTask } from '@/tasks/locate'
import { readDeclarations } from '@/tasks/reach'
import { orderingPath, readBoard } from '@/tasks/validate'

export const PROMPT_ROLES = [
  'worker',
  'planner',
  'reviewer',
  'ui-reviewer',
  'judge',
  'fixer',
] as const
export type PromptRole = (typeof PROMPT_ROLES)[number]

/**
 * `bad-input` describes the command line, `no-task` and `no-plan` the board,
 * `claimed` a held worker branch, `overlap` a pull request another fixer row
 * names, and the malformed pair a hand edit to `prompts.md` or `launch.md`.
 */
export const PROMPT_REFUSALS = [
  'bad-input',
  'no-task',
  'no-plan',
  'claimed',
  'overlap',
  'malformed',
  'malformed-launch',
] as const
export type PromptRefusal = (typeof PROMPT_REFUSALS)[number]

export interface PromptRefused {
  readonly ok: false
  readonly reason: PromptRefusal
  readonly message: string
}

export interface Prompt {
  readonly label: string
  readonly title: string
  readonly role: PromptRole
  readonly model: string
  readonly effort: string
  /**
   * The name the operator gives the session, as `<role>-<project>-<slug>`.
   * Absent on a row a binary from before the line wrote.
   */
  readonly name?: string
  /** The fence body, its command at position zero. */
  readonly lines: readonly string[]
  /** How many of the last `lines` came from `launch.md`, absent for none. */
  readonly savedLines?: number
}

export interface PromptQueue {
  readonly mergeOrder: string | null
  readonly prompts: readonly Prompt[]
}

/** A queued prompt as `list` reports it, with what its command derives. */
export interface ListedPrompt extends Prompt {
  readonly plan?: string
  readonly branch?: string
  readonly pr?: number
  /** The wave a shared reviewer row serves, in place of a pull request. */
  readonly wave?: number
  /** Marks the planner row that serves every task, absent on any other. */
  readonly shared?: true
  /** The design session's topic a judge row serves, in place of a task. */
  readonly topic?: string
  /** The pull requests a fixer row answers reviews on, in its order. */
  readonly prs?: readonly number[]
}

export interface PromptsListed {
  readonly ok: true
  readonly path: string
  readonly mergeOrder: string | null
  readonly prompts: readonly ListedPrompt[]
}

export interface DroppedPrompt {
  readonly label: string
  readonly role: PromptRole
  readonly branch: string
}

/** `plan` is absent on a row that builds none, or none its task links yet. */
export interface PromptRow {
  readonly label: string
  readonly role: PromptRole
  readonly plan?: string
}

/** A queued plan whose files could not be compared with main. */
export interface UnreadDrift {
  readonly label: string
  readonly plan: string
  readonly reason: DriftUnread
}

export interface PromptAdded {
  readonly ok: true
  readonly path: string
  readonly action: 'added' | 'replaced'
  readonly prompt: ListedPrompt
  readonly mergeOrder: string | null
  readonly mergeOrderDropped: boolean
  /** Queued worker rows whose branch a session, worktree, or ref now holds. */
  readonly dropped: readonly DroppedPrompt[]
  /**
   * Rows kept queued with no claim read: a worker branch whose claim could not
   * be read, or the label of a plan-first row whose task links no plan yet.
   */
  readonly claimUnread: readonly string[]
  /** Rows queued before this one whose saved or changed-files lines changed. */
  readonly refreshed: readonly PromptRow[]
  readonly driftUnread: readonly UnreadDrift[]
}

export interface ClaimReading {
  readonly claimed: boolean
  readonly readable: boolean
}

export type ClaimReader = (branch: string) => Promise<ClaimReading>

export interface RefreshOptions {
  readonly readDrift?: DriftReader
}

export interface AddOptions extends RefreshOptions {
  readonly readClaim?: ClaimReader
}

export interface PromptsRemoved {
  readonly ok: true
  readonly path: string
  readonly removed: readonly PromptRow[]
  readonly mergeOrder: string | null
  readonly mergeOrderDropped: boolean
}

export interface PromptsRefreshed {
  readonly ok: true
  readonly path: string
  /** Rows whose saved or changed-files lines changed, empty when all matched. */
  readonly refreshed: readonly PromptRow[]
  readonly driftUnread: readonly UnreadDrift[]
  /** Whether a queued row moved to match the board. */
  readonly reordered: boolean
}

export type ListOutcome = PromptsListed | PromptRefused
export type AddOutcome = PromptAdded | PromptRefused
export type RemoveOutcome = PromptsRemoved | PromptRefused
export type RefreshOutcome = PromptsRefreshed | PromptRefused

export interface AddInput {
  /** Absent on a `wave`, `shared`, `topic`, or `prs` row, which has no task. */
  readonly task?: string
  /** The wave one shared reviewer serves, in place of `task` and `pr`. */
  readonly wave?: string
  /** The one planner kept open for every row, in place of `task`. */
  readonly shared?: boolean
  /** The design session's topic a judge serves, in place of `task`. */
  readonly topic?: string
  /** The pull requests a fixer answers reviews on, in place of `task`. */
  readonly prs?: readonly string[]
  /** Where a judge writes its verdicts, required on its row. */
  readonly table?: string
  /** The drive log a judge reads first, absent for none. */
  readonly log?: string
  /** The design session a judge joins once that session already runs. */
  readonly designSession?: string
  readonly role: string
  readonly model: string
  readonly effort: string
  readonly controller: string
  readonly pr?: string
  /** Which linked plan a worker row builds, needed once a task links several. */
  readonly plan?: string
  /** A worker row that writes its task's plan, then builds it. */
  readonly planFirst?: boolean
  /** Passed through to a plan-first build, past its file bound and weight stop. */
  readonly anySize?: boolean
  readonly lines?: readonly string[]
  readonly mergeOrder?: string
}

export interface RemoveInput {
  /** Whose rows go, exactly one of these five. */
  readonly task?: string
  readonly wave?: string
  readonly shared?: boolean
  readonly topic?: string
  /** Drops each fixer row naming any of these pull requests. */
  readonly prs?: readonly string[]
  /** Narrows the removal to one role, every role under the heading otherwise. */
  readonly role?: string
  /** Narrows it to the worker row on one linked plan. */
  readonly plan?: string
}

const HEADING = '# Dispatch prompts'
const EMPTY_LINE = 'No prompts waiting.'
const MERGE_PREFIX = 'Merge order: '
const SAVED_LINES = /^Saved lines: (\d+) ([0-9a-f]{8})$/
/** The command and `Controller:`, which open every fence. */
const OPENING_LINES = 2
/** How the queue's own changed-files line opens, by which it is found again. */
const CHANGED_FILES =
  'Main changed these files of the plan since it was written, so read them as they are now: '
const FENCE_OPEN = '```text'
const FENCE_CLOSE = '```'

const ROLE_HEADINGS: Record<PromptRole, string> = {
  worker: 'Worker',
  planner: 'Planner',
  reviewer: 'Reviewer',
  'ui-reviewer': 'UI reviewer',
  judge: 'Judge',
  fixer: 'Review fixer',
}

export type ReviewerRole = Extract<PromptRole, 'reviewer' | 'ui-reviewer'>

const REVIEW_PASSES: Record<ReviewerRole, { skill: string; title: string }> = {
  reviewer: { skill: 'review-pr', title: 'code reviewer' },
  'ui-reviewer': { skill: 'review-ui', title: 'UI reviewer' },
}

const WORKER_COMMAND = /^\/canon:auto-ship (\S+)$/
const PLAN_FIRST_COMMAND =
  /^\/canon:auto-ship --plan-first \.canon\/tasks\/(?:backlog\/)?(\S+)\.md(?: --any-size)?$/
const REVIEWER_COMMAND = /\/canon:review-(?:pr|ui) (\d+)$/
const WAVE_COMMAND =
  /^Run \/canon:role-reviewer\. You are the shared \w+ reviewer for wave (\d+)\./
const SHARED_PLANNER_COMMAND =
  /^Run \/canon:role-planner\. You are the shared planner\b/
const POSITIVE_INTEGER = /^[1-9]\d*$/

/** Roles a session name spells otherwise, a fixer running as a worker does. */
const NAME_ROLES: Partial<Record<PromptRole, string>> = {
  'ui-reviewer': 'reviewer-ui',
  fixer: 'worker',
}

/** Claude Code caps a session rename at this many characters. */
const NAME_CAP = 200

export function promptsPath(root: string): string {
  return join(root, '.canon', 'dispatch', 'prompts.md')
}

/** Tells a hand edit among the saved lines, which a count alone cannot. */
function checksum(lines: readonly string[]): string {
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 8)
}

function refuse(reason: PromptRefusal, message: string): PromptRefused {
  return { ok: false, reason, message }
}

function isRole(value: string): value is PromptRole {
  return (PROMPT_ROLES as readonly string[]).includes(value)
}

export function isReviewer(role: string): role is ReviewerRole {
  return Object.hasOwn(REVIEW_PASSES, role)
}

/**
 * Reads the file the verb writes. Blank lines between elements are free, and
 * anything else out of the fixed order is refused with its line number, since
 * a guess at a hand edit's intent could launch the wrong row.
 */
export function parsePrompts(text: string): PromptQueue | PromptRefused {
  const lines = text.split('\n').map((line) => line.trimEnd())
  let at = 0

  const skipBlank = (): void => {
    while (at < lines.length && lines[at] === '') at += 1
  }
  const malformed = (expected: string): PromptRefused =>
    refuse(
      'malformed',
      `Line ${at + 1} of the prompts file reads "${lines[at] ?? ''}" where ${expected} belongs. Fix the edit or remove the file.`,
    )

  skipBlank()
  if (lines[at] !== HEADING) return malformed(`"${HEADING}"`)
  at += 1
  skipBlank()

  if (lines[at] === EMPTY_LINE) {
    at += 1
    skipBlank()
    if (at < lines.length) return malformed('nothing')
    return { mergeOrder: null, prompts: [] }
  }

  let mergeOrder: string | null = null
  if (lines[at]?.startsWith(MERGE_PREFIX)) {
    mergeOrder = lines[at].slice(MERGE_PREFIX.length).trim() || null
    at += 1
    skipBlank()
  }

  const prompts: Prompt[] = []
  while (at < lines.length) {
    const task = /^## (\S+): (.+)$/.exec(lines[at])
    if (!task) return malformed('a "## <label>: <title>" heading')
    const [, label, title] = task
    at += 1
    skipBlank()

    let roles = 0
    while (at < lines.length && lines[at].startsWith('### ')) {
      const heading = lines[at].slice(4)
      const role = PROMPT_ROLES.find((r) => ROLE_HEADINGS[r] === heading)
      if (!role)
        return malformed(
          `one of ${Object.values(ROLE_HEADINGS)
            .map((name) => `"### ${name}"`)
            .join(', ')}`,
        )
      at += 1
      skipBlank()

      const model = /^Model: (\S+)$/.exec(lines[at] ?? '')
      if (!model) return malformed('a "Model: <model>" line')
      at += 1
      const effort = /^Effort: (\S+)$/.exec(lines[at] ?? '')
      if (!effort) return malformed('an "Effort: <effort>" line')
      at += 1
      const name = /^Name: (\S+)$/.exec(lines[at] ?? '')
      if (name) at += 1
      const countAt = at
      const count = SAVED_LINES.exec(lines[at] ?? '')
      const savedLines = Number(count?.[1] ?? 0)
      if (count) at += 1
      skipBlank()

      if (lines[at] !== FENCE_OPEN) return malformed(`"${FENCE_OPEN}"`)
      at += 1
      const body: string[] = []
      while (at < lines.length && lines[at] !== FENCE_CLOSE) {
        body.push(lines[at])
        at += 1
      }
      if (at >= lines.length) return malformed(`a closing "${FENCE_CLOSE}"`)
      if (body.length === 0) return malformed('a command inside the fence')
      const isEdited =
        count !== null &&
        (savedLines > body.length - OPENING_LINES ||
          checksum(body.slice(body.length - savedLines)) !== count[2])
      if (isEdited) {
        at = countAt
        return malformed(
          'the count and checksum of the saved lines ending the fence below',
        )
      }
      at += 1
      skipBlank()

      prompts.push({
        label,
        title,
        role,
        model: model[1],
        effort: effort[1],
        ...(name ? { name: name[1] } : {}),
        lines: body,
        ...(savedLines > 0 ? { savedLines } : {}),
      })
      roles += 1
    }
    if (roles === 0) return malformed('a "### <role>" heading')
  }

  return { mergeOrder: prompts.length > 0 ? mergeOrder : null, prompts }
}

/** Groups prompts under their task in the order given, one H3 per role. */
export function renderPrompts(queue: PromptQueue): string {
  if (queue.prompts.length === 0) return `${HEADING}\n\n${EMPTY_LINE}\n`

  const out = [HEADING, '']
  if (queue.mergeOrder !== null)
    out.push(`${MERGE_PREFIX}${queue.mergeOrder}`, '')

  const labels = [...new Set(queue.prompts.map((prompt) => prompt.label))]
  for (const label of labels) {
    const group = queue.prompts.filter((prompt) => prompt.label === label)
    out.push(`## ${label}: ${group[0].title}`, '')
    for (const prompt of group) {
      out.push(
        `### ${ROLE_HEADINGS[prompt.role]}`,
        '',
        `Model: ${prompt.model}`,
        `Effort: ${prompt.effort}`,
        ...(prompt.name === undefined ? [] : [`Name: ${prompt.name}`]),
        ...(prompt.savedLines === undefined
          ? []
          : [
              `Saved lines: ${prompt.savedLines} ${checksum(prompt.lines.slice(-prompt.savedLines))}`,
            ]),
        '',
        FENCE_OPEN,
        ...prompt.lines,
        FENCE_CLOSE,
        '',
      )
    }
  }

  return out.join('\n')
}

async function readQueue(root: string): Promise<PromptQueue | PromptRefused> {
  const path = promptsPath(root)
  if (!existsSync(path)) return { mergeOrder: null, prompts: [] }

  return parsePrompts(await readFile(path, 'utf8'))
}

/**
 * Sorts prompts by their task's row in `priority.md`, so the first is the next
 * to launch. A row the board does not hold goes last, in the order queued.
 */
async function inBoardOrder(
  root: string,
  prompts: readonly Prompt[],
): Promise<Prompt[]> {
  const ordering = orderingPath(root)
  if (!existsSync(ordering)) return [...prompts]

  const { rows } = readBoard(await readFile(ordering, 'utf8'))
  const labels = rows.map((row) =>
    labelOf(row.stem ?? row.label.split(': ')[0]),
  )
  const placeOf = ({ label }: Prompt): number => {
    const at = labels.findIndex((held) => isSameLabel(held, label))
    return at === -1 ? labels.length : at
  }

  return prompts.toSorted((a, b) => placeOf(a) - placeOf(b))
}

async function writeQueue(root: string, queue: PromptQueue): Promise<void> {
  const path = promptsPath(root)
  const prompts = await inBoardOrder(root, queue.prompts)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, renderPrompts({ ...queue, prompts }), 'utf8')
}

/**
 * Swaps a prompt's saved lines for the current ones. Its own lines stay, and a
 * saved line matching one of them is left out, so the text appears once.
 */
function withSavedLines(prompt: Prompt, saved: SavedLines): Prompt {
  const { savedLines = 0, ...rest } = prompt
  const kept = prompt.lines.slice(0, prompt.lines.length - savedLines)
  const own = kept.slice(OPENING_LINES)
  const added = saved[prompt.role].filter((line) => !own.includes(line))

  return {
    ...rest,
    lines: [...kept, ...added],
    ...(added.length > 0 ? { savedLines: added.length } : {}),
  }
}

/**
 * Swaps a prompt's changed-files line for what main changed now, right after
 * `Controller:`. A failed read keeps the line it has, since it proves nothing.
 */
function withChangedFiles(prompt: Prompt, drift: PlanDrift): Prompt {
  if (drift.kind === 'unread' && drift.reason !== 'no-commit') return prompt

  const changed = drift.kind === 'read' ? drift.changed : []
  const end = prompt.lines.length - (prompt.savedLines ?? 0)
  const typed = prompt.lines
    .slice(OPENING_LINES, end)
    .filter((line) => !line.startsWith(CHANGED_FILES))

  return {
    ...prompt,
    lines: [
      ...prompt.lines.slice(0, OPENING_LINES),
      ...(changed.length > 0 ? [CHANGED_FILES + changed.join(', ')] : []),
      ...typed,
      ...prompt.lines.slice(end),
    ],
  }
}

interface CurrentPrompt {
  readonly prompt: Prompt
  readonly plan: string | undefined
  readonly unread: readonly UnreadDrift[]
}

/** Brings both parts of a prompt the queue writes itself up to date. */
async function toCurrent(
  root: string,
  queued: Prompt,
  saved: SavedLines,
  readDrift: DriftReader,
): Promise<CurrentPrompt> {
  const { plan } = await describe(root, queued)
  if (plan === undefined) {
    return { prompt: withSavedLines(queued, saved), plan, unread: [] }
  }

  const drift = await readDrift(root, plan)

  return {
    prompt: withSavedLines(withChangedFiles(queued, drift), saved),
    plan,
    unread:
      drift.kind === 'unread'
        ? [{ label: queued.label, plan, reason: drift.reason }]
        : [],
  }
}

interface RefreshedRows {
  readonly prompts: Prompt[]
  readonly refreshed: PromptRow[]
  readonly driftUnread: UnreadDrift[]
}

async function refreshRows(
  root: string,
  prompts: readonly Prompt[],
  saved: SavedLines,
  readDrift: DriftReader,
): Promise<RefreshedRows> {
  const current = await Promise.all(
    prompts.map((prompt) => toCurrent(root, prompt, saved, readDrift)),
  )
  const changed = current.filter(
    ({ prompt: { lines, savedLines } }, at) =>
      savedLines !== prompts[at].savedLines ||
      lines.join('\n') !== prompts[at].lines.join('\n'),
  )

  return {
    prompts: current.map(({ prompt }) => prompt),
    refreshed: changed.map(({ prompt, plan }) => rowOf(prompt, plan)),
    driftUnread: current.flatMap(({ unread }) => unread),
  }
}

function rowOf(prompt: Prompt, plan: string | undefined): PromptRow {
  return {
    label: prompt.label,
    role: prompt.role,
    ...(plan === undefined ? {} : { plan }),
  }
}

export function isPlanFirst(prompt: Prompt): boolean {
  return (
    prompt.role === 'worker' && PLAN_FIRST_COMMAND.test(prompt.lines[0] ?? '')
  )
}

function isSharedPlanner(prompt: Prompt): boolean {
  return (
    prompt.role === 'planner' &&
    SHARED_PLANNER_COMMAND.test(prompt.lines[0] ?? '')
  )
}

/**
 * A plan-first row carries no plan until its session links one, so its plan
 * and branch are read off the task each time and stay absent until then.
 */
async function linkedPlan(root: string, stem: string): Promise<string | null> {
  const task = locateTask(root, stem)
  if (!task) return null
  const text = await readFile(task.path, 'utf8')
  const plan = planOf(root, { stem, path: task.path, text })

  return typeof plan === 'string' ? plan : null
}

async function describe(root: string, prompt: Prompt): Promise<ListedPrompt> {
  const command = prompt.lines[0] ?? ''

  if (prompt.role === 'worker') {
    const planFirst = PLAN_FIRST_COMMAND.exec(command)
    if (planFirst) {
      const plan = await linkedPlan(root, planFirst[1])
      return plan === null
        ? prompt
        : { ...prompt, plan, branch: branchOfPlan(plan) }
    }
    const worker = WORKER_COMMAND.exec(command)
    if (worker) {
      return { ...prompt, plan: worker[1], branch: branchOfPlan(worker[1]) }
    }
  }

  if (isSharedPlanner(prompt)) return { ...prompt, shared: true }
  if (prompt.role === 'judge') {
    return { ...prompt, topic: judgeTopic(prompt.label) }
  }
  if (prompt.role === 'fixer') {
    return { ...prompt, prs: fixerPulls(prompt.label) }
  }

  if (isReviewer(prompt.role)) {
    const wave = WAVE_COMMAND.exec(command)
    if (wave) return { ...prompt, wave: Number(wave[1]) }
    const reviewer = REVIEWER_COMMAND.exec(command)
    if (reviewer) return { ...prompt, pr: Number(reviewer[1]) }
  }

  return prompt
}

/**
 * The order is the orchestrator's judgment and the sharing is measurable, so
 * the order survives only while two queued worker plans declare one path.
 */
async function sharesPath(
  root: string,
  prompts: readonly Prompt[],
): Promise<boolean> {
  const plans = (
    await Promise.all(prompts.map((prompt) => describe(root, prompt)))
  ).flatMap((prompt) => (prompt.plan === undefined ? [] : [prompt.plan]))
  const declared = await Promise.all(
    plans.map(async (plan) => {
      const path = join(root, plan)
      if (!existsSync(path)) return new Set<string>()
      return new Set(readDeclarations(await readFile(path, 'utf8')))
    }),
  )

  return declared.some((paths, index) =>
    declared
      .slice(index + 1)
      .some((other) => [...paths].some((path) => other.has(path))),
  )
}

async function settleMergeOrder(
  root: string,
  prompts: readonly Prompt[],
  wanted: string | null,
): Promise<{ mergeOrder: string | null; mergeOrderDropped: boolean }> {
  if (wanted === null) return { mergeOrder: null, mergeOrderDropped: false }
  if (await sharesPath(root, prompts)) {
    return { mergeOrder: wanted, mergeOrderDropped: false }
  }

  return { mergeOrder: null, mergeOrderDropped: true }
}

/** The label a stem, a label, or a task path names, read off its filename. */
export function labelOf(task: string): string {
  const stem = basename(task, '.md')
  const labelled = LABEL_PATTERN.exec(stem)

  return labelled ? stem.slice(0, labelled[0].length - 1) : stem
}

export interface TaskFile {
  readonly stem: string
  readonly path: string
  readonly text: string
}

export async function findTask(
  root: string,
  task: string,
): Promise<TaskFile | PromptRefused> {
  const wanted = basename(task, '.md')
  const matched = (await liveTasks(root)).filter(
    ({ stem }) => stem === wanted || stem.startsWith(`${wanted}-`),
  )
  if (matched.length !== 1) {
    return refuse(
      'no-task',
      matched.length === 0
        ? `No live task at .canon/tasks/ matches ${task}.`
        : `${task} matches ${matched.length} tasks (${matched.map(({ stem }) => stem).join(', ')}). Name the stem.`,
    )
  }

  const [{ stem, path }] = matched

  return { stem, path, text: await readFile(path, 'utf8') }
}

const VERSION_PATTERN = /^v(\d+)\.(\d+)$/

/** Reads versions as numbers, since a filename pads what a title may not. */
function isSameLabel(left: string, right: string): boolean {
  if (left === right) return true
  const a = VERSION_PATTERN.exec(left)
  const b = VERSION_PATTERN.exec(right)

  return (
    a !== null &&
    b !== null &&
    Number(a[1]) === Number(b[1]) &&
    Number(a[2]) === Number(b[2])
  )
}

function titleOf(task: TaskFile, label: string): string {
  const heading = task.text.split('\n').find((line) => line.startsWith('# '))
  if (heading === undefined) return task.stem
  const text = heading.slice(2).trim()

  const split = text.indexOf(': ')

  return split !== -1 && isSameLabel(text.slice(0, split), label)
    ? text.slice(split + 2)
    : text
}

/** Every plan the task links, spelled from the root as a worker row spells it. */
export function linkedPlans(root: string, task: TaskFile): string[] {
  return readPlanTargets(task.text).map((target) =>
    relative(root, resolve(dirname(task.path), target)),
  )
}

function planSpellings(root: string, reference: string): string[] {
  return planCandidates(root, reference).map((path) => relative(root, path))
}

function planOf(
  root: string,
  task: TaskFile,
  wanted?: string,
): string | PromptRefused {
  const linked = linkedPlans(root, task)
  if (linked.length === 0) {
    return refuse(
      'no-plan',
      `${task.stem} links no plan, so a worker has nothing to build. Plan it first.`,
    )
  }
  if (wanted === undefined && linked.length > 1) {
    return refuse(
      'no-plan',
      `${task.stem} links ${linked.length} plans (${linked.join(', ')}). Pass --plan <path> to name the one this worker builds.`,
    )
  }

  const spellings = wanted === undefined ? linked : planSpellings(root, wanted)
  const plan = linked.find((entry) => spellings.includes(entry))
  if (plan === undefined) {
    return refuse(
      'no-plan',
      `${task.stem} does not link ${wanted}. It links ${linked.join(', ')}.`,
    )
  }
  if (!existsSync(join(root, plan))) {
    return refuse(
      'no-plan',
      `${task.stem} links ${plan}, which resolves to no file.`,
    )
  }

  return plan
}

const SINGLE_TOKEN = /^\S+$/

interface Target {
  readonly task?: string
  readonly wave?: string
  readonly shared?: boolean
  readonly topic?: string
  readonly prs?: readonly string[]
  readonly role?: string
}

/**
 * A row belongs to one task, one wave's shared reviewer, a judge's topic, a
 * fixer's pull requests, or the shared planner.
 */
function checkTarget(target: Target): PromptRefused | null {
  const { task, wave, topic, prs, role } = target
  const badOwner = checkJudgeTopic(target) ?? checkFixerPulls(target)
  if (badOwner) return badOwner
  const isShared = target.shared === true
  const named = [
    task !== undefined,
    wave !== undefined,
    topic !== undefined,
    prs !== undefined,
    isShared,
  ]
  if (named.filter(Boolean).length !== 1) {
    return refuse(
      'bad-input',
      'Name exactly one of a task, --wave <n>, --topic <topic>, --shared, and the --pr of a fixer row.',
    )
  }
  if (isShared && role !== undefined && role !== 'planner') {
    return refuse('bad-input', '--shared belongs to a planner row alone.')
  }
  if (wave === undefined) return null
  if (!POSITIVE_INTEGER.test(wave)) {
    return refuse('bad-input', `--wave takes a wave number, not ${wave}.`)
  }
  if (role !== undefined && !isReviewer(role)) {
    return refuse(
      'bad-input',
      '--wave belongs to a reviewer or ui-reviewer row alone.',
    )
  }

  return null
}

/** Checks everything about a row the command line alone can say. */
export function checkInput(input: AddInput): PromptRefused | null {
  if (!isRole(input.role)) {
    return refuse(
      'bad-input',
      `--role takes ${PROMPT_ROLES.join(', ')}, not ${input.role}.`,
    )
  }
  if (!SINGLE_TOKEN.test(input.model) || !SINGLE_TOKEN.test(input.effort)) {
    return refuse('bad-input', '--model and --effort each take one word.')
  }
  if (!SESSION_ID_PATTERN.test(input.controller)) {
    return refuse(
      'bad-input',
      `--controller takes a full sessionId, not ${input.controller}.`,
    )
  }
  const badTarget = checkTarget(input) ?? checkJudgeFlags(input)
  if (badTarget) return badTarget
  if (input.wave !== undefined && input.pr !== undefined) {
    return refuse(
      'bad-input',
      'A --wave row reviews every pull request the controller messages it, so it takes no --pr.',
    )
  }
  if (
    isReviewer(input.role) &&
    input.wave === undefined &&
    !POSITIVE_INTEGER.test(input.pr ?? '')
  ) {
    return refuse(
      'bad-input',
      `A ${input.role} row takes --pr <number>, which exists once the worker opened its pull request, or --wave <n> in place of the task for one shared by a wave.`,
    )
  }
  if (!isReviewer(input.role) && input.pr !== undefined) {
    return refuse(
      'bad-input',
      '--pr belongs to a reviewer or ui-reviewer row alone.',
    )
  }
  if (input.planFirst === true && input.role !== 'worker') {
    return refuse('bad-input', '--plan-first belongs to a worker row alone.')
  }
  if (
    input.plan !== undefined &&
    (input.role !== 'worker' || input.planFirst === true)
  ) {
    return refuse(
      'bad-input',
      '--plan names the linked plan a worker row builds, so it takes --role worker without --plan-first.',
    )
  }
  if (input.anySize === true && input.planFirst !== true) {
    return refuse(
      'bad-input',
      '--any-size passes through to a plan-first build, so it needs --role worker --plan-first.',
    )
  }
  const bad = (input.lines ?? []).find(
    (line) => line.trim() === '' || line.includes('\n') || line.includes('```'),
  )
  if (bad !== undefined) {
    return refuse(
      'bad-input',
      'Each --line takes one non-empty line carrying no fence.',
    )
  }
  if (input.mergeOrder !== undefined && input.mergeOrder.trim() === '') {
    return refuse('bad-input', '--merge-order takes text.')
  }

  return null
}

/** What a row is about, being its heading, its command, and its name's slug. */
interface Subject {
  readonly label: string
  readonly title: string
  readonly slug: string
  readonly command: string
  /** The plan a worker row builds, null for every other row. */
  readonly plan: string | null
  /** Every plan the task links, which decides whether a queued row is stale. */
  readonly linked: readonly string[]
}

/** What a wave's shared reviewer is told first, null for a role that reviews nothing. */
export function sharedReviewerCommand(
  role: string,
  wave: string,
): { readonly role: ReviewerRole; readonly text: string } | null {
  if (!isReviewer(role)) return null
  const { skill, title } = REVIEW_PASSES[role]

  return {
    role,
    text: `Run /canon:role-reviewer. You are the shared ${title} for wave ${wave}. Wait for the controller to message you each pull request, then run /canon:${skill} on that number. Review nothing before a message names it.`,
  }
}

function waveSubject(wave: string, command: string): Subject {
  return {
    label: `wave-${wave}`,
    title: `Shared reviewers for wave ${wave}`,
    slug: `wave${wave}`,
    command,
    plan: null,
    linked: [],
  }
}

function sharedPlannerSubject(): Subject {
  return {
    label: 'planner',
    title: 'Shared planner',
    slug: 'talk',
    command:
      "Run /canon:role-planner. You are the shared planner for this project. This is a talk session: the operator will talk with you here, so run your role's talk clause. Tell the controller you are ready, then wait for it to message you each row, and run /canon:plan-change on that task. Stay open after each plan, and message the controller when the operator ends the conversation.",
    plan: null,
    linked: [],
  }
}

function judgeSubject(topic: string, table: string, input: AddInput): Subject {
  return {
    label: judgeLabel(topic),
    title: `Judge for ${topic}`,
    slug: topic,
    command: judgeBrief({ ...input, table }),
    plan: null,
    linked: [],
  }
}

function fixerSubject(prs: readonly string[]): Subject {
  const label = fixerLabel(prs)

  return {
    label,
    title: fixerTitle(prs),
    slug: label,
    command: fixerBrief(prs),
    plan: null,
    linked: [],
  }
}

/** Reads the target `checkTarget` already held to exactly one. */
async function subjectOf(
  root: string,
  role: PromptRole,
  input: AddInput,
): Promise<Subject | PromptRefused> {
  if (input.shared === true) return sharedPlannerSubject()
  if (input.prs !== undefined) return fixerSubject(input.prs)
  if (input.topic !== undefined && input.table !== undefined) {
    return judgeSubject(input.topic, input.table, input)
  }
  if (input.wave !== undefined) {
    const command = sharedReviewerCommand(role, input.wave)
    if (command !== null) return waveSubject(input.wave, command.text)
  }

  return taskSubject(root, role, input.task ?? '', input)
}

async function taskSubject(
  root: string,
  role: PromptRole,
  reference: string,
  input: AddInput,
): Promise<Subject | PromptRefused> {
  const task = await findTask(root, reference)
  if ('ok' in task) return task

  const plan = workerPlan(root, role, task, input)
  if (plan !== null && typeof plan !== 'string') return plan
  const label = labelOf(task.stem)

  return {
    label,
    title: titleOf(task, label),
    slug: slugFor(role, task, plan, input),
    command: commandFor(root, role, task, plan, input),
    plan,
    linked: linkedPlans(root, task),
  }
}

/** The plan a worker row builds, null for a row that builds none yet. */
function workerPlan(
  root: string,
  role: PromptRole,
  task: TaskFile,
  input: AddInput,
): string | null | PromptRefused {
  if (role !== 'worker') return null
  if (input.planFirst !== true) return planOf(root, task, input.plan)
  if (readPlanTargets(task.text).length === 0) return null

  return refuse(
    'bad-input',
    `${task.stem} already links a plan, so it takes --role worker without --plan-first.`,
  )
}

/** What a worker row runs to build one plan. */
export function workerCommand(plan: string): string {
  return `/canon:auto-ship ${plan}`
}

/** The task's path as a command spells it, in the backlog folder while it is parked. */
function taskRef(root: string, task: TaskFile): string {
  return `.canon/tasks/${relative(tasksDir(root), task.path)}`
}

function commandFor(
  root: string,
  role: PromptRole,
  task: TaskFile,
  plan: string | null,
  input: AddInput,
): string {
  if (role === 'worker' && input.planFirst === true) {
    const anySize = input.anySize === true ? ' --any-size' : ''
    return `/canon:auto-ship --plan-first ${taskRef(root, task)}${anySize}`
  }
  if (role === 'worker' && plan !== null) return workerCommand(plan)
  if (isReviewer(role)) {
    return `Run /canon:role-reviewer, then /canon:${REVIEW_PASSES[role].skill} ${input.pr}`
  }

  return `Run /canon:role-planner, then /canon:plan-change ${taskRef(root, task)}`
}

function slugFor(
  role: PromptRole,
  task: TaskFile,
  plan: string | null,
  input: AddInput,
): string {
  if (isReviewer(role)) return input.pr ?? ''
  if (plan !== null) return branchOfPlan(plan).split('/').slice(1).join('/')

  return task.stem.slice(labelOf(task.stem).length + 1) || task.stem
}

/**
 * The name the background launch passes to `-n` for the same row, so a hand
 * launch and a background one of one row carry one name.
 */
export function sessionName(
  root: string,
  role: PromptRole,
  slug: string,
): string {
  return `${namePrefix(root, role)}${slug}`.slice(0, NAME_CAP)
}

/** What every session name of one role in this project opens with. */
export function namePrefix(root: string, role: PromptRole): string {
  const project = basename(root).replace(/\s+/g, '-')

  return `${NAME_ROLES[role] ?? role}-${project}-`
}

/**
 * Whether a new row takes a queued one's place. A worker row gives way only to
 * its own plan's or once the task drops its plan, and the shared planner's row
 * never to that of a task named `planner`, which carries the same label.
 */
async function isSuperseded(
  root: string,
  queued: Prompt,
  next: Prompt,
  plan: string | null,
  linked: readonly string[],
): Promise<boolean> {
  if (queued.role !== next.role) return false
  if (queued.role === 'fixer') {
    return compareFixers(queued.label, next.label) === 'same'
  }
  if (queued.label !== next.label) return false
  if (queued.role !== 'worker') {
    return isSharedPlanner(queued) === isSharedPlanner(next)
  }
  const held = (await describe(root, queued)).plan

  return held === undefined || held === plan || !linked.includes(held)
}

/**
 * Queues one prompt. A row already queued for the task, wave, or topic, the
 * role, and a worker's plan is replaced in place, so a retried call lands once.
 * The shared planner's row is replaced the same way.
 */
export async function addPrompt(
  root: string,
  input: AddInput,
  opts: AddOptions = {},
): Promise<AddOutcome> {
  const readClaim = opts.readClaim ?? claimReaderAt(root)
  const readDrift = opts.readDrift ?? readPlanDrift
  const invalid = checkInput(input)
  if (invalid) return invalid
  const role = input.role as PromptRole

  const queue = await readQueue(root)
  if ('ok' in queue) return queue
  const saved = await readSavedLines(root)
  if ('ok' in saved) return saved

  const subject = await subjectOf(root, role, input)
  if ('ok' in subject) return subject

  const { label, plan, linked } = subject
  const typed: Prompt = {
    label,
    title: subject.title,
    role,
    model: input.model,
    effort: input.effort,
    name: sessionName(root, role, subject.slug),
    lines: [
      subject.command,
      `Controller: ${input.controller}`,
      ...(input.lines ?? []).map((line) => line.trim()),
    ],
  }
  const overlapping = overlappingFixer(queue.prompts, typed)
  if (overlapping) return overlapping
  const { prompt, unread } = await toCurrent(root, typed, saved, readDrift)

  const listed = await describe(root, prompt)
  const ownUnread: string[] = []
  if (isPlanFirst(prompt) && listed.branch === undefined) {
    ownUnread.push(label)
  } else if (listed.branch !== undefined) {
    const reading = await readClaim(listed.branch)
    if (!reading.readable) ownUnread.push(listed.branch)
    if (reading.claimed) {
      return refuse(
        'claimed',
        `${listed.branch} is already held by a session, a worktree, or a ref, so ${label} has launched. Clear its row rather than queue it again.`,
      )
    }
  }

  const pruned = await pruneClaimed(root, queue.prompts, readClaim)
  const superseded = await Promise.all(
    pruned.kept.map((queued) =>
      isSuperseded(root, queued, prompt, plan, linked),
    ),
  )
  const index = superseded.indexOf(true)
  const staying = pruned.kept.filter((_, at) => !superseded[at])
  const { prompts, refreshed, driftUnread } = await refreshRows(
    root,
    staying,
    saved,
    readDrift,
  )
  prompts.splice(index === -1 ? prompts.length : index, 0, prompt)

  const settled = await settleMergeOrder(
    root,
    prompts,
    input.mergeOrder?.trim() ?? queue.mergeOrder,
  )
  await writeQueue(root, { mergeOrder: settled.mergeOrder, prompts })

  return {
    ok: true,
    path: relative(root, promptsPath(root)),
    action: index === -1 ? 'added' : 'replaced',
    prompt: listed,
    ...settled,
    dropped: pruned.dropped,
    claimUnread: [...pruned.unread, ...ownUnread],
    refreshed,
    driftUnread: [...driftUnread, ...unread],
  }
}

function overlappingFixer(
  queued: readonly Prompt[],
  next: Prompt,
): PromptRefused | null {
  if (next.role !== 'fixer') return null
  const held = queued.find(
    ({ role, label }) =>
      role === 'fixer' && compareFixers(label, next.label) === 'overlapping',
  )
  if (held === undefined) return null
  const [first] = fixerPulls(held.label)

  return refuse(
    'overlap',
    `${held.label} already names one of these pull requests, and two sessions would edit one branch. Run canon dispatch prompts rm --pr ${first} first.`,
  )
}

export function claimReaderAt(root: string): ClaimReader {
  return async (branch) => {
    const report = await checkClaim(branch, { cwd: root })

    return {
      claimed: report.claimed,
      readable: report.sessionsReadable && report.refsReadable,
    }
  }
}

/**
 * Rows outlive a wave, so a launched row left queued would be pasted again.
 * An unreadable claim keeps its row, since dropping on a failed read loses a
 * prompt nobody launched.
 */
async function pruneClaimed(
  root: string,
  prompts: readonly Prompt[],
  readClaim: ClaimReader,
): Promise<{ kept: Prompt[]; dropped: DroppedPrompt[]; unread: string[] }> {
  const readings = await Promise.all(
    prompts.map(async (prompt) => {
      const branch = (await describe(root, prompt)).branch
      return branch === undefined
        ? { prompt, branch, reading: null }
        : { prompt, branch, reading: await readClaim(branch) }
    }),
  )

  const kept: Prompt[] = []
  const dropped: DroppedPrompt[] = []
  const unread: string[] = []
  for (const { prompt, branch, reading } of readings) {
    if (branch === undefined || reading === null) {
      if (isPlanFirst(prompt)) unread.push(prompt.label)
      kept.push(prompt)
    } else if (!reading.readable) {
      unread.push(branch)
      kept.push(prompt)
    } else if (reading.claimed) {
      dropped.push({ label: prompt.label, role: prompt.role, branch })
    } else {
      kept.push(prompt)
    }
  }

  return { kept, dropped, unread }
}

/** Whether a row belongs to the one target a removal names. */
function isTargeted(row: ListedPrompt, input: RemoveInput): boolean {
  const { task, wave, shared, topic, prs } = input
  if (shared === true) return row.shared === true
  if (wave !== undefined) return row.wave === Number(wave)
  if (topic !== undefined) return row.topic === topic
  if (prs !== undefined) {
    return row.prs?.some((pr) => prs.includes(String(pr))) === true
  }
  const isOffTask =
    row.wave !== undefined ||
    row.shared === true ||
    row.topic !== undefined ||
    row.prs !== undefined

  return task !== undefined && row.label === labelOf(task) && !isOffTask
}

/**
 * Drops a task's or a wave's prompts, one role's, one plan's worker row, a
 * topic's judge, a pull request's fixer, or the shared planner's. A row that is not queued answers with
 * nothing removed, since its launch may already have cleared it.
 */
export async function removePrompts(
  root: string,
  input: RemoveInput,
): Promise<RemoveOutcome> {
  const { role, plan, task } = input
  if (role !== undefined && !isRole(role)) {
    return refuse(
      'bad-input',
      `--role takes ${PROMPT_ROLES.join(', ')}, not ${role}.`,
    )
  }
  const badTarget = checkTarget(input)
  if (badTarget) return badTarget
  if (
    plan !== undefined &&
    (task === undefined || (role !== undefined && role !== 'worker'))
  ) {
    return refuse('bad-input', '--plan belongs to a worker row alone.')
  }

  const queue = await readQueue(root)
  if ('ok' in queue) return queue

  const spellings = plan === undefined ? null : planSpellings(root, plan)
  const rows = await Promise.all(
    queue.prompts.map(async (prompt) => {
      const listed = await describe(root, prompt)
      const { plan: held } = listed
      const isMatch =
        isTargeted(listed, input) &&
        (role === undefined || prompt.role === role) &&
        (spellings === null || (held !== undefined && spellings.includes(held)))

      return { prompt, held, isMatch }
    }),
  )
  const removed = rows
    .filter((row) => row.isMatch)
    .map(({ prompt, held }) => rowOf(prompt, held))
  const path = relative(root, promptsPath(root))

  if (removed.length === 0) {
    return {
      ok: true,
      path,
      removed,
      mergeOrder: queue.mergeOrder,
      mergeOrderDropped: false,
    }
  }

  const prompts = rows.filter((row) => !row.isMatch).map((row) => row.prompt)
  const settled = await settleMergeOrder(root, prompts, queue.mergeOrder)
  await writeQueue(root, { mergeOrder: settled.mergeOrder, prompts })

  return { ok: true, path, removed, ...settled }
}

export async function listPrompts(root: string): Promise<ListOutcome> {
  const queue = await readQueue(root)
  if ('ok' in queue) return queue

  return {
    ok: true,
    path: relative(root, promptsPath(root)),
    mergeOrder: queue.mergeOrder,
    prompts: await Promise.all(
      queue.prompts.map((prompt) => describe(root, prompt)),
    ),
  }
}

/**
 * Brings every queued prompt's saved lines up to `launch.md`, its changed-files
 * line up to main, and its place up to the board. A queue matching all three is
 * left unwritten.
 */
export async function refreshPrompts(
  root: string,
  opts: RefreshOptions = {},
): Promise<RefreshOutcome> {
  const queue = await readQueue(root)
  if ('ok' in queue) return queue
  const saved = await readSavedLines(root)
  if ('ok' in saved) return saved

  const { prompts, refreshed, driftUnread } = await refreshRows(
    root,
    queue.prompts,
    saved,
    opts.readDrift ?? readPlanDrift,
  )
  const ordered = await inBoardOrder(root, prompts)
  const reordered = ordered.some((prompt, at) => prompt !== prompts[at])
  if (refreshed.length > 0 || reordered) {
    await writeQueue(root, { mergeOrder: queue.mergeOrder, prompts })
  }

  return {
    ok: true,
    path: relative(root, promptsPath(root)),
    refreshed,
    driftUnread,
    reordered,
  }
}
