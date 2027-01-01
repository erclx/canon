import { statSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { regenOne } from '@/indexes/regen'
import { linesOutsideFences } from '@/markdown/scan'
import { splitPlanSections } from '@/records/validate'
import { recordDir } from '@/roots/record'
import { type AnswersRefused, resolvePlanReference } from '@/tasks/answers'
import { linkTo, OUTCOME_PATTERN, planLine, tasksDir } from '@/tasks/archive'
import { slugOf } from '@/tasks/branch'
import { claimLabel, type LabelRefused } from '@/tasks/label'
import { type ListLine, listLine } from '@/tasks/list-line'
import {
  closeOutcomes,
  openTask,
  OUTCOME_PREFIX_PATTERN,
  type RecordRefusal,
} from '@/tasks/record'

/** The records a task can come from beside a plan. */
export interface TaskOrigins {
  /** One or more issue numbers, comma-separated, each with or without its `#`. */
  readonly issue?: string
  readonly intake?: string
  readonly groundwork?: string
}

export interface FromPlanOptions extends TaskOrigins {
  /** The task title, defaulting to the plan's own H1. */
  readonly title?: string
}

export type FromPlanRefusal =
  | RecordRefusal
  | AnswersRefused['reason']
  | LabelRefused['reason']
  | 'already-filed'
  | 'no-origin'

export interface FromPlanRefused {
  readonly ok: false
  readonly reason: FromPlanRefusal
  readonly message: string
  readonly detail: readonly string[]
}

/** The line is there only when `action` is `filed`. */
export interface FromPlanFiled extends Partial<ListLine> {
  readonly ok: true
  /** `filled` put the outcomes on a task already linking the plan. */
  readonly action: 'filed' | 'filled' | 'unchanged'
  readonly stem: string
  readonly path: string
  readonly plan: string
  /** Each outcome as the task carries it, its prefix included. */
  readonly outcomes: readonly string[]
}

export type FromPlanOutcome = FromPlanFiled | FromPlanRefused

export const CHECK_PREFIX = 'Operator check:'
const ISSUES = /^#?\d+(?:\s*,\s*#?\d+)*$/

function refuse(
  reason: FromPlanRefusal,
  message: string,
  detail: readonly string[] = [],
): FromPlanRefused {
  return { ok: false, reason, message, detail }
}

/** Every top-level bullet of the plan's `## Outcomes`, joined whole and prefixed as a task writes it. */
export function planOutcomes(text: string): string[] {
  const bullets: string[] = []
  let open = false

  for (const line of splitPlanSections(text).get('Outcomes') ?? []) {
    const bullet = /^[-*+][ \t]+(.*)$/.exec(line)
    if (bullet) {
      bullets.push(bullet[1].trim())
      open = true
    } else if (line.trim() === '' || line.startsWith('#')) {
      open = false
    } else if (open) {
      bullets.push(`${bullets.pop()} ${line.trim()}`)
    }
  }

  return bullets
    .filter((body) => body !== '')
    .map((body) =>
      OUTCOME_PREFIX_PATTERN.test(body) ? body : `Outcome: ${body}`,
    )
}

/** The plan's H1 without its `Feature:` label, and the paragraph under it. */
export function planOpening(text: string): { title: string; intro: string } {
  const lines = linesOutsideFences(text)
  const heading = lines.findIndex((line) => line.startsWith('# '))
  const rest = lines.slice(heading + 1)
  const start = rest.findIndex((line) => line.trim() !== '')
  const paragraph: string[] = []

  for (const line of start === -1 ? [] : rest.slice(start)) {
    if (line.trim() === '' || /^(?:#|Approved:)/.test(line)) break
    paragraph.push(line.trim())
  }

  return {
    title: (lines[heading] ?? '').replace(/^# (?:Feature:)?\s*/, '').trim(),
    intro: paragraph.join(' '),
  }
}

const quoted = (value: string): string => `'${value.replaceAll("'", "''")}'`

/** The origin lines under the plan's, or a refusal naming the option that reaches nothing. */
export function originLines(
  root: string,
  options: TaskOrigins,
): string[] | FromPlanRefused {
  const lines: string[] = []

  for (const [label, kind] of [
    ['Groundwork', 'groundwork'],
    ['Intake', 'intake'],
  ] as const) {
    const named = options[kind]
    if (named === undefined) continue
    const folder = basename(named)
    const path = recordDir(root, kind, folder)
    if (
      folder === '' ||
      !statSync(path, { throwIfNoEntry: false })?.isDirectory()
    ) {
      return refuse(
        'no-origin',
        `No ${kind} folder named ${named}. Pass its full folder name.`,
        [named],
      )
    }
    lines.push(`${label}: [${folder}](${linkTo(tasksDir(root), path)}/)`)
  }

  if (options.issue !== undefined) {
    if (!ISSUES.test(options.issue.trim())) {
      return refuse(
        'bad-input',
        `--issue takes issue numbers separated by commas, not ${options.issue}.`,
        [options.issue],
      )
    }
    const numbers = options.issue.match(/\d+/g) ?? []
    lines.push(`Issue: ${numbers.map((number) => `#${number}`).join(', ')}`)
  }

  return lines
}

/** A title or an outcome as its words alone, without its label, prefix, or closing period. */
export const wording = (text: string): string =>
  text
    .replace(/^# /, '')
    .replace(/^v\d+\.\d+:\s*/, '')
    .replace(OUTCOME_PREFIX_PATTERN, '')
    .replace(/\.$/, '')
    .trim()
    .toLowerCase()

/**
 * Puts the plan's outcomes on the task already linking it. A row filed ahead of
 * its plan carries its title as the one outcome beside any operator checks, so only that is replaced,
 * and a task holding any other outcome is refused.
 */
async function fillTask(
  root: string,
  task: { readonly stem: string; readonly path: string },
  plan: string,
  outcomes: readonly string[],
): Promise<FromPlanOutcome> {
  const { stem, path } = task
  const lines = linesOutsideFences(await readFile(path, 'utf8'))
  const title = lines.find((line) => line.startsWith('# ')) ?? ''
  const held = lines.flatMap((line) => {
    const match = OUTCOME_PATTERN.exec(line)
    return match ? [{ open: match[1] === ' ', body: match[2].trim() }] : []
  })
  if (outcomes.every((body) => held.some((entry) => entry.body === body))) {
    return { ok: true, action: 'unchanged', stem, path, plan, outcomes }
  }

  const stated = held.filter(({ body }) => !body.startsWith(CHECK_PREFIX))
  const isStandIn =
    stated.length === 1 &&
    stated[0].open &&
    wording(stated[0].body) === wording(title)
  if (held.length > 0 && !isStandIn) {
    return refuse(
      'already-filed',
      `${stem} already links this plan and holds an outcome its title did not supply, so nothing was written. Change it with canon tasks outcome ${stem}.`,
      [stem],
    )
  }

  const first = outcomes.find((body) => !body.startsWith(CHECK_PREFIX)) ?? ''
  const written = await closeOutcomes(
    root,
    { kind: 'stem', stem },
    [],
    undefined,
    [],
    undefined,
    isStandIn ? outcomes.filter((body) => body !== first) : outcomes,
    new Map(isStandIn ? [[held.indexOf(stated[0]) + 1, first]] : []),
  )
  if (!written.ok) return written

  return { ok: true, action: 'filled', stem, path, plan, outcomes }
}

/** A task about to be written, each part already checked by the caller. */
export type TaskDraft = DraftBody &
  (
    | {
        /** The plan file the task links and takes its slug from. */
        readonly plan: string
        readonly slug?: undefined
      }
    | {
        readonly plan?: undefined
        /** The file name's words, for a task no plan names yet. */
        readonly slug: string
      }
  )

interface DraftBody {
  readonly title: string
  readonly intro: string
  readonly outcomes: readonly string[]
  /** The lines under the plan's, each naming where the work came from. */
  readonly origins?: readonly string[]
  /** Bullets for a `## Findings` section, which the task goes without when there are none. */
  readonly findings?: readonly string[]
}

export type TaskFiled =
  | {
      readonly ok: true
      readonly stem: string
      readonly path: string
      readonly listed: ListLine
    }
  | (LabelRefused & { readonly detail: readonly string[] })

/**
 * Claims a label and writes one new task file under it. It looks for no task
 * already linking the plan, so a caller that must not file a second one checks.
 */
export async function fileTask(
  root: string,
  draft: TaskDraft,
): Promise<TaskFiled> {
  const claimed = await claimLabel(root)
  if (!claimed.ok) return { ...claimed, detail: [] }

  const { title, intro, outcomes, origins = [], findings = [] } = draft
  const dir = tasksDir(root)
  const slug = draft.plan === undefined ? draft.slug : slugOf(draft.plan)
  const stem = `${claimed.label}-${slug}`
  const path = join(dir, `${stem}.md`)
  const heading = `${claimed.label}: ${title}`
  const listed = listLine(intro, title)
  const links = [
    ...(draft.plan === undefined ? [] : [planLine(linkTo(dir, draft.plan))]),
    ...origins,
  ]
  const body = [
    '---',
    `title: ${quoted(heading)}`,
    `description: ${quoted(listed.line)}`,
    '---',
    '',
    `# ${heading}`,
    '',
    ...(links.length === 0 ? [] : [...links, '']),
    ...(intro === '' ? [] : [intro, '']),
    '## Outcomes',
    '',
    ...outcomes.map((outcome) => `- [ ] ${outcome}`),
    '',
    ...(findings.length === 0 ? [] : ['## Findings', '', ...findings, '']),
  ].join('\n')

  // The claim is the lock, so a file already there is another session's and must not be replaced.
  await writeFile(path, body, { flag: 'wx' })
  try {
    await regenOne(dir, { dryRun: false })
  } catch (error) {
    await rm(path, { force: true })
    throw error
  }

  return { ok: true, stem, path, listed }
}

/**
 * Writes the task a plan describes, its outcomes taken from the plan's
 * `## Outcomes`, so neither the planner nor the controller types them again.
 */
export async function taskFromPlan(
  root: string,
  reference: string,
  options: FromPlanOptions = {},
): Promise<FromPlanOutcome> {
  const resolved = resolvePlanReference(root, reference)
  if (!resolved.ok) return resolved

  const text = await readFile(resolved.path, 'utf8')
  const outcomes = planOutcomes(text)
  if (outcomes.every((body) => body.startsWith(CHECK_PREFIX))) {
    return refuse(
      'no-outcomes',
      `${resolved.plan} states no outcome. Give it an ## Outcomes section with one bullet per outcome.`,
      [resolved.plan],
    )
  }

  const linked = await openTask(root, { kind: 'plan', plan: resolved.path })
  if (!('ok' in linked)) {
    return fillTask(root, linked, resolved.plan, outcomes)
  }
  if (linked.reason !== 'no-match') return linked

  const origins = originLines(root, options)
  if (!Array.isArray(origins)) return origins

  const opening = planOpening(text)
  const title = (options.title ?? opening.title).trim()
  if (title === '' || title.includes('\n')) {
    return refuse('bad-input', 'The task title has to be one line of text.')
  }

  const written = await fileTask(root, {
    plan: resolved.path,
    title,
    intro: opening.intro,
    outcomes,
    origins,
  })
  if (!written.ok) return written

  const { stem, path, listed } = written
  return {
    ok: true,
    action: 'filed',
    stem,
    path,
    plan: resolved.plan,
    outcomes,
    ...listed,
  }
}
