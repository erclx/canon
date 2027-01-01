import { shellQuote } from '@/cli/shell-quote'

const TITLE_MAX_LENGTH = 72
const TITLE_PREFIX = 'feedback: '
const SUBJECT_MAX_LENGTH = TITLE_MAX_LENGTH - TITLE_PREFIX.length
const TYPED_PREFIX = /^feedback:\s*/i

/**
 * The one place the report's field list is spelled. The GitHub issue form is
 * the other writer of this shape and enforces nothing a producer passes
 * through, so validation sits here, on the path every filed report crosses.
 */
export const REQUIRED_FIELDS = ['Surface', 'Observed', 'Proposed fix'] as const

/**
 * Fields are `###` headings under the report's own `## Toolkit feedback` title,
 * the level a GitHub issue form emits, so one parser reads both producers. The
 * retired `**Surface:**` bold form is not accepted.
 */
const FIELD_HEADING = /^###\s+(.+?)\s*$/
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/

interface OpenFence {
  readonly marker: string
  readonly length: number
}

export function parseSections(body: string): Map<string, string> {
  const sections = new Map<string, string>()
  let heading: string | undefined
  let lines: string[] = []
  let fence: OpenFence | undefined

  const flush = (): void => {
    if (heading === undefined) return
    sections.set(heading.toLowerCase(), lines.join('\n').trim())
  }

  for (const line of body.split('\n')) {
    // A fence closes only on the same marker at least as long, so a `###` inside a Repro fence is shell.
    const fenceMatch = line.match(FENCE)
    const run = fenceMatch?.[1]
    if (run !== undefined) {
      const marker = run.charAt(0)
      const isBare = (fenceMatch?.[2] ?? '').trim() === ''
      if (fence === undefined) {
        fence = { marker, length: run.length }
      } else if (
        isBare &&
        marker === fence.marker &&
        run.length >= fence.length
      ) {
        fence = undefined
      }
    }
    const match = fence ? null : line.match(FIELD_HEADING)
    if (match?.[1] === undefined) {
      lines.push(line)
      continue
    }
    flush()
    heading = match[1]
    lines = []
  }
  flush()

  return sections
}

export function readField(body: string, field: string): string | undefined {
  const value = parseSections(body).get(field.toLowerCase())
  return value ? value : undefined
}

/**
 * The first required field the report does not carry, or `undefined` when it
 * carries them all. One name rather than a list, because a reporter repairs one
 * field at a time and the next run names the next gap.
 */
export function missingField(body: string): string | undefined {
  const sections = parseSections(body)
  for (const field of REQUIRED_FIELDS) {
    const value = sections.get(field.toLowerCase())
    if (!value) return field
  }
  return undefined
}

export function missingFieldMessage(field: string): string {
  return `Feedback report is missing its "### ${field}" section. Every report needs ${REQUIRED_FIELDS.map((name) => `### ${name}`).join(', ')}.`
}

/**
 * The fields a follow-up comment carries. A follow-up names no surface and
 * proposes no fix, and says whether the body's fix still stands, since triage
 * reads the body as the request.
 */
export const FOLLOW_UP_FIELDS = [
  'Observed',
  'Changes the fix',
  'Links',
] as const

const YES_OR_NO = /^(?:yes|no)\b/i

/**
 * A URL, or an issue reference, a hash sign and digits optionally led by a
 * repository or by an owner and repository. A bare name is what the
 * hand-written follow-up carried, and nothing a reader can open from it.
 */
const REFERENCE = /https?:\/\/\S+|(?:^|[\s(])(?:[\w.-]+\/)?[\w.-]*#\d+\b/

export function missingFollowUpField(body: string): string | undefined {
  const sections = parseSections(body)
  for (const field of FOLLOW_UP_FIELDS) {
    const value = sections.get(field.toLowerCase())
    if (!value) return field
  }
  return undefined
}

/**
 * The sentence a refused follow-up reads, or `undefined` when it carries every
 * field in a checkable shape. One problem at a time, as `missingField` does.
 */
export function followUpProblem(body: string): string | undefined {
  const absent = missingFollowUpField(body)
  if (absent) {
    return `Follow-up is missing its "### ${absent}" section. Every follow-up needs ${FOLLOW_UP_FIELDS.map((name) => `### ${name}`).join(', ')}.`
  }
  const changes = readField(body, 'Changes the fix') ?? ''
  if (!YES_OR_NO.test(changes)) {
    return 'Follow-up "### Changes the fix" must open with yes or no, so triage can tell whether the issue body still holds.'
  }
  const links = readField(body, 'Links') ?? ''
  if (!REFERENCE.test(links)) {
    return 'Follow-up "### Links" carries no URL or issue reference. Write each as a URL or as owner/repo#number.'
  }
  return undefined
}

/** The first line of a field, for a caller that shows it on one line. */
export function firstLine(body: string, field: string): string | undefined {
  return readField(body, field)?.split('\n')[0]?.trim()
}

const DOMAIN_LABELS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\bskills?\b/, label: 'area: skills' },
  { pattern: /\b(?:cli)s?\b/, label: 'area: cli' },
  { pattern: /\b(?:tooling|seeds?)\b/, label: 'area: tooling' },
  { pattern: /\b(?:governance)s?\b/, label: 'area: governance' },
]

/**
 * Reads only the surface type, the text before the first comma, so a path or
 * name after it never adds a label.
 */
export function deriveDomainLabels(body: string): string[] {
  const type =
    (firstLine(body, 'Surface') ?? '').split(',')[0]?.toLowerCase() ?? ''
  const labels = DOMAIN_LABELS.filter(({ pattern }) => pattern.test(type)).map(
    ({ label }) => label,
  )
  return [...new Set(labels)]
}

/** Cuts at the last whole word inside the limit, or inside a word longer than it. */
export function cutAtWord(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  const lastSpace = text.slice(0, maxLength + 1).search(/\s+\S*$/)
  return text.slice(0, lastSpace > 0 ? lastSpace : maxLength)
}

/** `untitled` covers a cut surface too, since the repair is the same. */
export type TitleProblem = 'cut' | 'untitled'

export interface ReportTitle {
  readonly title: string
  /** Undefined when the title is the writer's own, whole. */
  readonly problem?: TitleProblem | undefined
}

/** The title the writer gave, with no prefix, or `undefined` when there is none. */
export function writtenTitle(body: string): ReportTitle | undefined {
  const line = (firstLine(body, 'Title') ?? '').replace(TYPED_PREFIX, '')
  if (line === '') return undefined
  const title = cutAtWord(line, SUBJECT_MAX_LENGTH)
  return { title, problem: title === line ? undefined : 'cut' }
}

export function deriveTitle(body: string): ReportTitle {
  const written = writtenTitle(body)
  if (written) return { ...written, title: `${TITLE_PREFIX}${written.title}` }
  const surface = firstLine(body, 'Surface')
  const title = surface
    ? `${TITLE_PREFIX}${cutAtWord(surface, SUBJECT_MAX_LENGTH)}`
    : 'toolkit feedback'
  return { title, problem: 'untitled' }
}

const TITLE_CAUSE: Record<TitleProblem, string> = {
  cut: 'The title was too long and was cut to',
  untitled: 'The report has no "### Title" line, so it was titled',
}

/**
 * The warning a filed report owes when its title is not the writer's own, or
 * `undefined` when it is. The command carries the current title, since a
 * placeholder run as pasted would become the title.
 */
export function titleWarning(
  { title, problem }: ReportTitle,
  filed: { readonly issue: string } | { readonly task: string },
): string | undefined {
  if (problem === undefined) return undefined
  const cause = `${TITLE_CAUSE[problem]} "${title}".`
  const limit = `at most ${SUBJECT_MAX_LENGTH} characters`
  if ('task' in filed) {
    return `${cause} Name the problem after the label, in ${limit}, on the title line and the heading in ${filed.task}`
  }
  return `${cause} Name the problem after "${TITLE_PREFIX}", in ${limit}, and run:
  gh issue edit ${filed.issue} --title ${shellQuote(title)}`
}
