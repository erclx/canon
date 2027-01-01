import { existsSync, readFileSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type BehaviorRow, readBehaviorRows } from '@/design/behavior'
import { checkBundles, type BundleReport } from '@/intake/bundles'
import { matchSlug } from '@/intake/folder'
import { parseFrontmatter, readField } from '@/indexes/frontmatter'
import { linesOutsideFences } from '@/markdown/scan'
import { checkBehaviorRows } from '@/records/behavior'
import { hasContextFolder } from '@/context/gate'
import { planWriter, sessionKey } from '@/hooks/plan-guard'
import {
  checkCeiling,
  documentReader,
  splitAtColon,
  type ReadDocument,
} from '@/records/ceiling'
import {
  type CallersRoot,
  checkCallers,
  readCallersRoot,
} from '@/records/callers'
import {
  importedPages,
  readPagesSeen,
  typedShare,
} from '@/records/context-seen'
import {
  checkCounterparts,
  type CounterpartRoot,
  readCounterpartRoot,
} from '@/records/counterpart'
import {
  checkCoverage,
  type CoverageRoot,
  readCoverageRoot,
} from '@/records/coverage'
import { checkOperatorChecks } from '@/records/operator-checks'
import { checkOutsideTools } from '@/records/outside'
import {
  checkDeferrals,
  type DeferralRoot,
  readDeferralRoot,
} from '@/records/deferred'
import { measurePreferences, PREFERENCES_FILE } from '@/records/preferences'
import {
  isSessionMap,
  measureSessionMap,
  type RecordLength,
} from '@/records/session-map'
import {
  driveLogStructure,
  groundworkStructure,
  intakeStructure,
  planStructure,
  type StructureEntry,
  structureFindings,
} from '@/records/structure'
import { checkTestPulls } from '@/records/test-pulls'
import {
  recordDir as resolveRecordDir,
  recordDirs as resolveRecordDirs,
} from '@/roots/record'

export const RECORD_KINDS = [
  'plans',
  'groundwork',
  'intake',
  'sessions',
  'preferences',
] as const

export type RecordKind = (typeof RECORD_KINDS)[number]

/**
 * `unknown-kind` is raised at the argument boundary rather than by the walk, and sits here
 * because both reach a caller through the same `reason` field.
 */
export const VALIDATE_REFUSALS = [
  'no-folder',
  'no-record',
  'ambiguous-slug',
  'unknown-kind',
] as const

export type ValidateRefusal = (typeof VALIDATE_REFUSALS)[number]

export const FINDING_KINDS = [
  'name-malformed',
  'title-missing',
  'section-missing',
  'entry-unreasoned',
  'suggestion-missing',
  'question-unanswerable',
  'frontmatter-incomplete',
  'date-malformed',
  'index-missing',
  'state-missing',
  'closing-partial',
  'item-incomplete',
  'operator-call-phrasing',
  'batch-unsplit',
  'source-unquoted',
  'verification-load-unconfined',
  'verification-test-pull',
  'design-folder-cited',
  'board-frame-unresolved',
  'stack-foldable',
  'fan-in-unmatched',
  'counterpart-unstated',
  'counterpart-malformed',
  'callers-unstated',
  'callers-malformed',
  'deferral-unfiled',
  'behavior-unstated',
  'operator-check-unreasoned',
  'ceiling-unstated',
  'bundle-unshared',
  'evidence-missing',
  'evidence-unresolved',
  'context-unresolved',
  'context-unread',
  'context-uncompared',
  'verification-unresolved',
  'case-unhandled',
  'descriptions-missing',
  'description-malformed',
  'description-unsearched',
  'description-unlisted',
  'source-unstated',
] as const

export type FindingKind = (typeof FINDING_KINDS)[number]

export interface Finding {
  readonly kind: FindingKind
  /** The record the finding sits in, relative to the validated folder. */
  readonly record: string
  readonly subject: string
  readonly message: string
}

/**
 * A place a record misses a structure criterion. It sits apart from `Finding`
 * so it never sets the exit, since every record written before the criteria
 * misses `S1` and a gate on it would fail them all.
 */
export interface StructureFinding extends StructureEntry {
  /** The record the entry sits in, relative to the validated folder. */
  readonly record: string
  /** The file inside a folder record, or the record itself for a plan. */
  readonly subject: string
}

export interface ValidateReport {
  readonly ok: true
  readonly kind: RecordKind
  readonly records: number
  readonly findings: readonly Finding[]
  readonly structure: readonly StructureFinding[]
  /**
   * Each plan question's Evidence line, carried by the plans kind alone. It
   * never sets the exit, since every plan written before the line misses it.
   */
  readonly evidence?: readonly Finding[]
  /**
   * Each review case nothing in the plan handles, each page still telling the
   * old behavior, and each outside tool with no source, carried by the plans
   * kind alone. It never sets the exit, since every older plan misses them.
   */
  readonly coverage?: readonly Finding[]
  /**
   * Each page under `## Context read` the planning session hardly saw, or why
   * a plan's pages were not compared, carried by the plans kind alone. It never
   * sets the exit, since a page can reach a session outside its tool results.
   */
  readonly unread?: readonly Finding[]
  /**
   * Each record's words against its cap, carried by the sessions and
   * preferences kinds. It never sets the exit, since a map refused near a
   * compaction loses the reasoning it was written to save.
   */
  readonly length?: readonly RecordLength[]
}

export interface ValidateRefused {
  readonly ok: false
  readonly reason: ValidateRefusal
  readonly message: string
}

export type ValidateOutcome = ValidateReport | ValidateRefused

/**
 * The record folder each kind reads. Session maps and the preferences share the
 * dispatch folder with the saved launch choice and the prompt queue, so each kind
 * picks its own files there by name.
 */
const KIND_FOLDER: Readonly<Record<RecordKind, string>> = {
  plans: 'plans',
  groundwork: 'groundwork',
  intake: 'intake',
  sessions: 'dispatch',
  preferences: 'dispatch',
}

/** Every folder a kind would accept, whether or not it is on disk. */
export function recordDirs(root: string, kind: RecordKind): string[] {
  return resolveRecordDirs(root, KIND_FOLDER[kind])
}

/**
 * The folder a kind reads. The first candidate on disk wins, and the creation
 * default stands in when none exists, so a refusal and a test fixture both name
 * the location the kind would be written to.
 */
export function recordsDir(root: string, kind: RecordKind): string {
  return resolveRecordDir(root, KIND_FOLDER[kind])
}

export function isRecordKind(value: string): value is RecordKind {
  return (RECORD_KINDS as readonly string[]).includes(value)
}

const NONE_IDENTIFIED = 'None identified.'
const NUMBERED_FILE = /^\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.md$/

/**
 * The suggestion the plan standard fixes for a question that turns on the operator's
 * preference. `src/tasks/answers.ts` reads it so the two checks recognize the same spellings.
 */
export const OPERATOR_CALL = 'needs your call'

/**
 * The two paraphrases of `OPERATOR_CALL`, longer variant first, since `operator's call` is a
 * substring of `the operator's call`.
 */
const OPERATOR_CALL_PHRASES = [
  "the operator's call",
  "operator's call",
] as const

/**
 * Reads a recognized paraphrase as the canonical phrase, so `startsWith(OPERATOR_CALL)` sees one
 * spelling. Case-insensitive, and it short-circuits on an already-canonical opening so a later
 * paraphrase in the reason is not garbled.
 */
export function normalizeOperatorCall(text: string): string {
  const lower = text.toLowerCase()
  if (lower.startsWith(OPERATOR_CALL)) return text

  for (const phrase of OPERATOR_CALL_PHRASES) {
    const at = lower.indexOf(phrase)
    if (at !== -1) {
      return `${text.slice(0, at)}your call${text.slice(at + phrase.length)}`
    }
  }

  return text
}

function finding(
  kind: FindingKind,
  record: string,
  subject: string,
  message: string,
): Finding {
  return { kind, record, subject, message }
}

async function listMarkdown(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort()
}

async function listFolders(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

const PLAN_NAME = /^feature-[a-z0-9]+(-[a-z0-9]+)*\.md$/
const PLAN_TITLE = /^#[ \t]+Feature:[ \t]+\S/
const BATCH_LABEL = /^\*\*Batch\s+\d+\b.*\*\*/i

/**
 * Reads the raw text rather than `splitPlanSections`'s output, since a `**Batch 1: ...**` line
 * is a `MARKER_LINE` and is already dropped from the split section.
 */
export function hasStagedBatches(text: string): boolean {
  return linesOutsideFences(text).some((line) => BATCH_LABEL.test(line.trim()))
}

/**
 * An entry names a file and says something about it, tested as facts rather than syntax: a
 * backticked span anywhere, and prose left once the spans are removed. The corpus writes
 * `- Label: prose naming a path` as often as `- path: reason`.
 */
function statesReason(entry: string): boolean {
  if (!/`[^`]+`/.test(entry)) return false

  const prose = entry.replace(/`[^`]*`/g, '').replace(/^-[ \t]*/, '')
  return /[A-Za-z0-9]/.test(prose)
}
const QUESTION_ITEM = /^\d+[a-z]?\.[ \t]+\S/

const PLAN_SECTIONS = [
  'Summary',
  'Outcomes',
  'Context read',
  'Current behavior',
  'Constraints',
  'Files to touch',
  'Counterparts',
  'Callers',
  'Descriptions',
  'Deferred',
  'Design references',
  'Behavior rows',
  'Reference images',
  'Verification',
  'Risks',
  'Review focus',
  'Questions',
  'Sources',
] as const

type PlanSection = (typeof PLAN_SECTIONS)[number]

const PLAN_REQUIRED: readonly PlanSection[] = [
  'Summary',
  'Files to touch',
  'Verification',
  'Risks',
  'Review focus',
  'Questions',
]

/**
 * The files whose edit changes what a person sees: the `ui/a11y` and `ui/keyboard` globs plus
 * other markup and style extensions. A set too wide forces `Design references` on every plan.
 */
export const RENDERED_SURFACE = /\.(?:tsx|jsx|astro|vue|svelte|html|css|scss)$/

export function touchesRenderedSurface(entries: readonly string[]): boolean {
  return entries.some((entry) =>
    [...splitAtColon(entry)[0].matchAll(/`([^`]+)`/g)].some(
      (span) => !span[1].includes('*') && RENDERED_SURFACE.test(span[1]),
    ),
  )
}

/**
 * A line standing alone as a bold label or an H2, whatever it names. A plan is
 * free to carry a section of its own, so the split has to see one to close the
 * section above it.
 */
const MARKER_LINE = /^(?:##[ \t]+(.+?)|\*\*(.+?):\*\*)[ \t]*$/

/**
 * A section opens as a bold label or as an H2 and both count, since the corpus swaps one for
 * the other and reporting the variant would fail nearly every plan.
 */
export function sectionMarker(line: string): PlanSection | undefined {
  const match = MARKER_LINE.exec(line.trim())
  if (!match) return undefined

  const name = match[1] ?? match[2]
  return PLAN_SECTIONS.find((entry) => entry === name)
}

/** The spelling a finding names, which is the one the standard's template ships. */
export function preferredMarker(section: PlanSection): string {
  return `## ${section}`
}

export function splitPlanSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>()
  let current: string | undefined

  for (const line of linesOutsideFences(text)) {
    // Any marker-shaped line closes the section above, so a label never collects bullets into it.
    if (MARKER_LINE.test(line.trim())) {
      current = sectionMarker(line)
      if (current) sections.set(current, [])
      continue
    }

    if (current) sections.get(current)?.push(line)
  }

  return sections
}

interface Question {
  readonly label: string
  readonly body: readonly string[]
}

export function readQuestions(lines: readonly string[]): Question[] {
  const questions: { label: string; body: string[] }[] = []

  for (const line of lines) {
    const trimmed = line.trim()
    if (QUESTION_ITEM.test(trimmed)) {
      questions.push({ label: trimmed, body: [] })
      continue
    }

    questions.at(-1)?.body.push(trimmed)
  }

  return questions
}

function shorten(label: string): string {
  return label.length > 60 ? `${label.slice(0, 57)}...` : label
}

const SUGGESTED_PREFIX = '- Suggested:'
const EVIDENCE_PREFIX = '- Evidence:'
const ANSWER_PREFIX = '- Answer:'
const EVIDENCE_NONE = /^none,\s*\S/i
const LOCATION_SUFFIX = /(?::\d+(?:-\d+)?)+$|#L\d+(?:-L?\d+)?$/
const REVISION_PREFIX = /^[0-9a-f]{7,40}:/
const FILE_EXTENSIONS = new Set([
  'astro',
  'cjs',
  'css',
  'go',
  'html',
  'js',
  'json',
  'jsx',
  'lock',
  'md',
  'mjs',
  'php',
  'png',
  'py',
  'sh',
  'svelte',
  'svg',
  'toml',
  'ts',
  'tsx',
  'txt',
  'vue',
  'yaml',
  'yml',
])

/** Answers whether a project-relative path exists, a file or a folder alike. */
export type PathExists = (rel: string) => boolean

/**
 * A span reads as a path only when its first segment exists at the root, or a
 * bare name carries a known extension, so a command, ref, symbol, or alias is
 * checked for shape alone. Running a cited command would write.
 */
function citedPath(span: string, pathExists: PathExists): string | undefined {
  if (/[\s<>*]/.test(span)) return undefined

  const path = span
    .replace(REVISION_PREFIX, '')
    .replace(LOCATION_SUFFIX, '')
    .replace(/^\.\//, '')
    .replace(/\/$/, '')
  const [first] = path.split('/')

  if (path.includes('/')) {
    return first !== '' && pathExists(first) ? path : undefined
  }

  const extension = path.split('.').at(-1)?.toLowerCase() ?? ''
  return path.includes('.') && FILE_EXTENSIONS.has(extension) ? path : undefined
}

function checkEvidence(
  name: string,
  subject: string,
  body: readonly string[],
  pathExists?: PathExists,
): Finding[] {
  const line = body.find((entry) => entry.startsWith(EVIDENCE_PREFIX))
  const text = line?.slice(EVIDENCE_PREFIX.length).trim() ?? ''
  const spans = [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1])

  if (!EVIDENCE_NONE.test(text) && spans.length === 0) {
    return [
      finding(
        'evidence-missing',
        name,
        subject,
        'carries no Evidence line citing a command or path in a code span, or none with a reason, so its claim reaches the build unchecked.',
      ),
    ]
  }

  if (!pathExists) return []

  return spans
    .map((span) => citedPath(span, pathExists))
    .filter((path): path is string => path !== undefined)
    .filter((path) => !pathExists(path))
    .map((path) =>
      finding(
        'evidence-unresolved',
        name,
        subject,
        `cites ${path} as evidence, and no such path exists in the project.`,
      ),
    )
}

/**
 * Reads each question's Evidence line apart from `checkPlan`, so a plan
 * written before the line reports it without failing the exit or the examples
 * gate. Left without `pathExists`, a cited path is checked for shape alone.
 */
export function checkPlanEvidence(
  name: string,
  text: string,
  pathExists?: PathExists,
): Finding[] {
  const sections = splitPlanSections(text)
  const lines = sections.get('Questions') ?? []
  const questions = lines.some((line) => line.trim() === NONE_IDENTIFIED)
    ? []
    : readQuestions(lines).flatMap((question) =>
        checkEvidence(name, shorten(question.label), question.body, pathExists),
      )

  if (!pathExists) return questions

  return [
    ...questions,
    ...checkVerificationPaths(
      name,
      sections.get('Verification') ?? [],
      plannedPaths(sections.get('Files to touch') ?? []),
      pathExists,
    ),
  ]
}

/** Reads a plan's coverage apart from `checkPlan`, for the reason `checkPlanEvidence` gives. */
function checkPlanCoverage(
  name: string,
  text: string,
  context: CoverageRoot,
): Finding[] {
  return [
    ...checkCoverage(text, splitPlanSections(text), context),
    ...checkOutsideTools(text, context.read),
  ].map((found) => finding(found.kind, name, found.subject, found.message))
}

const QUOTED_OR_WORD = /"[^"]*"|'[^']*'|\S+/g
const OUTPUT_FLAG = /^--?(?:o|out|output|filename)$/
const REDIRECT = /^\d*>>?$/
const ATTACHED_OUTPUT = /^(?:\d*>>?|--?(?:o|out|output|filename)=)/

function normalizePath(span: string): string {
  return span.replace(/^\.\//, '').replace(/\/$/, '')
}

/** The paths a plan's Files to touch names, which the build creates. */
function plannedPaths(lines: readonly string[]): Set<string> {
  return new Set(
    lines.flatMap((line) =>
      [...line.matchAll(/`([^`]+)`/g)].map((match) => normalizePath(match[1])),
    ),
  )
}

const HEADING_ANCHOR = /#[^/]*$/

/** The path each bullet names ahead of its colon, a command or symbol left out. */
function contextPaths(
  spans: readonly string[],
  pathExists: PathExists,
): string[] {
  return spans
    .map((span) => citedPath(span.replace(HEADING_ANCHOR, ''), pathExists))
    .filter((path): path is string => path !== undefined)
}

function contextSpans(lines: readonly string[]): string[] {
  return lines
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => /`([^`]+)`/.exec(splitAtColon(line)[0])?.[1])
    .filter((span): span is string => span !== undefined)
}

/**
 * Each bullet's label span names the entry read. A heading anchor is dropped
 * before the test, since the file is what has to exist.
 */
function checkContextRead(
  name: string,
  lines: readonly string[] | undefined,
  pathExists: PathExists,
): Finding[] {
  const spans = contextSpans(lines ?? [])
  const considered =
    spans.length > 0 ||
    (lines ?? []).some((line) => line.trim() === NONE_IDENTIFIED)

  if (!considered) {
    return [
      finding(
        'section-missing',
        name,
        preferredMarker('Context read'),
        lines
          ? 'cites no entry read and does not say None identified., so the lookup reads as skipped.'
          : 'is required where the project carries context entries. List each entry read with what it settled, or write None identified.',
      ),
    ]
  }

  return contextPaths(spans, pathExists)
    .filter((path) => !pathExists(path))
    .map((path) =>
      finding(
        'context-unresolved',
        name,
        path,
        'is cited as a context entry read, and no such path exists in the project.',
      ),
    )
}

/** A page under one line in this many shown was searched rather than read. */
const UNREAD_SHARE = 10

/** The session running the check, with a null for each part it could not state. */
export interface CallingSession {
  readonly id: string | null
  readonly transcript: string | null
}

const readFileIn = (root: string, rel: string): string | undefined => {
  const path = join(root, rel)
  return statSync(path, { throwIfNoEntry: false })?.isFile()
    ? readFileSync(path, 'utf8')
    : undefined
}

/** A session that typed this share of a plan wrote it, and a reader types less. */
const WRITER_SHARE = 2 / 5

const TRANSCRIPT_UNREAD = "this session's transcript did not read"

/**
 * Why the calling session cannot speak for the plan, or its transcript. The
 * guard misses a plan copied by a loop or beside another, so where its log
 * names no writer the session counts as one by how much of the plan it typed.
 */
function writerTranscript(
  root: string,
  name: string,
  text: string,
  caller: CallingSession,
): { readonly transcript: string } | { readonly gap: string } {
  if (caller.id === null) return { gap: 'nothing names the calling session' }
  const { transcript } = caller
  const writer = planWriter(root, name)
  if (writer !== undefined && writer !== sessionKey(caller.id)) {
    return { gap: 'another session wrote the plan' }
  }
  if (transcript === null) {
    return { gap: 'this session has no transcript on disk' }
  }
  if (writer !== undefined) return { transcript }

  const share = typedShare(text, transcript)
  if (share === undefined) return { gap: TRANSCRIPT_UNREAD }
  return share < WRITER_SHARE
    ? {
        gap: 'the plan guard logged no session writing the plan, and this session typed under two fifths of it',
      }
    : { transcript }
}

/**
 * Compares each page a plan lists as read with what its writer's tools
 * returned. Only the writer's own transcript can answer, so a run from any
 * other session says it compared nothing. A plan listing no page owes neither.
 */
function checkContextSeen(
  root: string,
  name: string,
  text: string,
  caller: CallingSession,
): Finding[] {
  const imported = importedPages(readFileIn(root, 'CLAUDE.md') ?? '')
  const listed = contextPaths(
    contextSpans(splitPlanSections(text).get('Context read') ?? []),
    (rel) => existsSync(join(root, rel)),
  )
  const pages = [...new Set(listed)]
    .filter((path) => !imported.includes(path))
    .flatMap((path) => {
      const page = readFileIn(root, path)
      return page === undefined ? [] : [{ path, text: page }]
    })
  if (pages.length === 0) return []

  const uncompared = (gap: string): Finding[] => [
    finding(
      'context-uncompared',
      name,
      preferredMarker('Context read'),
      `was not compared with what the planning session was shown, since ${gap}.`,
    ),
  ]

  const writer = writerTranscript(root, name, text, caller)
  if ('gap' in writer) return uncompared(writer.gap)

  const seen = readPagesSeen(pages, writer.transcript)
  if (seen === undefined) {
    return uncompared(TRANSCRIPT_UNREAD)
  }

  return seen
    .filter(({ shown, total }) => shown * UNREAD_SHARE < total)
    .map(({ path, shown, total }) =>
      finding(
        'context-unread',
        name,
        path,
        `is listed as read, and this session was shown ${shown} of the ${total} lines compared. Read the page, or take it off the list.`,
      ),
    )
}

/**
 * The words of a command that may name an input path. A quoted word is a
 * pattern or message, and the word after an output flag or redirect is a file
 * the command writes, so neither is read.
 */
function commandWords(span: string): string[] {
  const words: string[] = []
  let skipNext = false

  for (const [word] of span.matchAll(QUOTED_OR_WORD)) {
    if (skipNext) {
      skipNext = false
      continue
    }
    if (OUTPUT_FLAG.test(word) || REDIRECT.test(word)) {
      skipNext = true
      continue
    }
    if (/^["']/.test(word) || ATTACHED_OUTPUT.test(word)) continue
    words.push(word.replace(/[;),|]+$/, ''))
  }

  return words
}

/**
 * Reads only a word holding a `/`, since a bare name in a command is a workflow,
 * filter, or pattern. Exempts a path under Files to touch, which the build creates.
 */
function checkVerificationPaths(
  name: string,
  lines: readonly string[],
  planned: ReadonlySet<string>,
  pathExists: PathExists,
): Finding[] {
  const isPlanned = (path: string) =>
    [...planned].some((entry) => path === entry || path.startsWith(`${entry}/`))

  return readSourceEntries(lines).flatMap((entry) => {
    const paths = [...entry.matchAll(/`([^`]+)`/g)]
      .flatMap((match) => commandWords(match[1]))
      .filter((word) => word.includes('/'))
      .map((word) => citedPath(word, pathExists))
      .filter((path): path is string => path !== undefined)
      .filter((path) => !pathExists(path) && !isPlanned(path))

    return [...new Set(paths)].map((path) =>
      finding(
        'verification-unresolved',
        name,
        shorten(entry),
        `names ${path} in a Verification command, and no such path exists in the project or under Files to touch.`,
      ),
    )
  })
}

function checkQuestionContract(name: string, lines: string[]): Finding[] {
  if (lines.some((line) => line.trim() === NONE_IDENTIFIED)) return []

  const findings: Finding[] = []

  for (const question of readQuestions(lines)) {
    const subject = shorten(question.label)
    const suggested = question.body.find((line) =>
      line.startsWith(SUGGESTED_PREFIX),
    )
    const answer = question.body.find((line) => line.startsWith(ANSWER_PREFIX))

    if (!suggested) {
      findings.push(
        finding(
          'suggestion-missing',
          name,
          subject,
          'carries no Suggested line, so it arrives at execution as a stop.',
        ),
      )
    }

    if (!answer) {
      findings.push(
        finding(
          'question-unanswerable',
          name,
          subject,
          'carries no Answer slot, so the blank-answer default has nowhere to sit.',
        ),
      )
    }

    if (
      suggested &&
      answer &&
      answer.slice(ANSWER_PREFIX.length).trim() === ''
    ) {
      const text = suggested.slice(SUGGESTED_PREFIX.length).trim()
      const normalized = normalizeOperatorCall(text)

      if (
        normalized.toLowerCase().startsWith(OPERATOR_CALL) &&
        !text.toLowerCase().startsWith(OPERATOR_CALL)
      ) {
        findings.push(
          finding(
            'operator-call-phrasing',
            name,
            subject,
            'defers to the operator over a blank Answer without opening with the canonical needs your call, so a paraphrase reaches the corpus instead of the fixed spelling.',
          ),
        )
      }
    }
  }

  return findings
}

const SOURCE_LINK = /\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/\S+/
const SOURCE_QUOTE = /["“][^"“”]+["”]/
const SOURCE_UNVERIFIED = /\bunverified\b/i
const SOURCE_HELP = /`[^`]+ --help`/
const SOURCE_NONE = /^- [^:]+: none, \S/

/**
 * A bullet opens an entry only at the section's shallowest indent, so a nested
 * bullet and a wrapped line both belong to the entry above. Joining them first
 * lets a passage wrap across lines and still count as quoted.
 */
function readSourceEntries(lines: readonly string[]): string[] {
  const entries: string[] = []
  let depth: number | undefined

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue

    const indent = line.length - line.trimStart().length
    const opensEntry =
      trimmed.startsWith('- ') && (depth === undefined || indent <= depth)

    if (opensEntry) {
      depth = indent
      entries.push(trimmed)
      continue
    }

    if (entries.length > 0) entries[entries.length - 1] += ` ${trimmed}`
  }

  return entries
}

function checkSources(name: string, lines: readonly string[]): Finding[] {
  return readSourceEntries(lines)
    .filter(
      (entry) => entry !== `- ${NONE_IDENTIFIED}` && !SOURCE_NONE.test(entry),
    )
    .filter(
      (entry) =>
        !(SOURCE_LINK.test(entry) || SOURCE_HELP.test(entry)) ||
        !(SOURCE_QUOTE.test(entry) || SOURCE_UNVERIFIED.test(entry)),
    )
    .map((entry) =>
      finding(
        'source-unquoted',
        name,
        shorten(entry),
        'carries no link or `--help` page, or one with neither a double-quoted passage nor the word unverified.',
      ),
    )
}

const LOAD_GENERATOR =
  /\b\d+\s+(?:[a-z]+[ -])?(?:hogs?|busy[ -]loops?)\b|\bstress-ng\s+-/i
const LOAD_PINNED = /\btaskset\b|\bmacos\b/i
const LOAD_BOUNDED = /\bg?timeout\b/

/**
 * Keys on a launched generator, a digit count beside the word or `stress-ng` with arguments.
 * Confined takes a `timeout` bound and a `taskset` pin, where naming macOS waives the pin.
 */
function checkVerification(name: string, lines: readonly string[]): Finding[] {
  return readSourceEntries(lines)
    .filter(
      (entry) =>
        LOAD_GENERATOR.test(entry) &&
        !(LOAD_PINNED.test(entry) && LOAD_BOUNDED.test(entry)),
    )
    .map((entry) =>
      finding(
        'verification-load-unconfined',
        name,
        shorten(entry),
        'names generated machine load without both a taskset pin and a timeout bound, per the Timing bullet of canon:systematic-debugging.',
      ),
    )
}

const DESIGN_FOLDER = /`[^`]*canon\/design\/[^`]*`/

/**
 * Only the paths ahead of the colon are cited, so a reason may still name the
 * folder a frame replaces.
 */
function checkDesignReferences(
  name: string,
  lines: readonly string[],
): Finding[] {
  return readSourceEntries(lines)
    .filter((entry) => DESIGN_FOLDER.test(splitAtColon(entry)[0]))
    .map((entry) =>
      finding(
        'design-folder-cited',
        name,
        shorten(entry),
        'cites the retired design folder. Cite the picked board frame, as `.canon/board/<project>/<page>/<frame>.html`, or write None identified. when the surface is already built.',
      ),
    )
}

const BOARD_FRAME = /`(?:\.\/)?(\.canon\/board\/[^`]*)`/g

/**
 * Only the paths ahead of the colon are cited, so a reason may name another
 * frame.
 */
function checkBoardFrames(
  name: string,
  lines: readonly string[],
  isFrame: PathExists,
): Finding[] {
  return readSourceEntries(lines)
    .flatMap((entry) => [...splitAtColon(entry)[0].matchAll(BOARD_FRAME)])
    .map((match) => match[1])
    .filter((path) => !isFrame(path))
    .map((path) =>
      finding(
        'board-frame-unresolved',
        name,
        path,
        'is no file at the main worktree root, so the builder has no design to open. Cite each frame by its own .html path, never a whole page.',
      ),
    )
}

/**
 * Each trailing argument is the root one section's check reads. Left out, as
 * where a project has no stack, skills, board, design record, or context
 * entries, the plan owes that section nothing.
 */
export function checkPlan(
  name: string,
  text: string,
  counterpart?: CounterpartRoot,
  readDocument?: ReadDocument,
  callers?: CallersRoot,
  deferrals?: DeferralRoot,
  behaviorRows?: readonly BehaviorRow[],
  contextRead?: PathExists,
  isFrame?: PathExists,
): Finding[] {
  const findings: Finding[] = []

  if (!PLAN_NAME.test(name)) {
    findings.push(
      finding(
        'name-malformed',
        name,
        name,
        'is not named feature-<slug>.md with a kebab-case slug.',
      ),
    )
  }

  const lines = linesOutsideFences(text)

  if (!lines.some((line) => PLAN_TITLE.test(line))) {
    findings.push(
      finding('title-missing', name, name, 'opens with no # Feature: heading.'),
    )
  }

  const sections = splitPlanSections(text)

  for (const marker of PLAN_REQUIRED) {
    if (!sections.has(marker)) {
      findings.push(
        finding(
          'section-missing',
          name,
          preferredMarker(marker),
          'is required and the plan carries no such section.',
        ),
      )
    }
  }

  if (
    !sections.has('Design references') &&
    touchesRenderedSurface(sections.get('Files to touch') ?? [])
  ) {
    findings.push(
      finding(
        'section-missing',
        name,
        preferredMarker('Design references'),
        'is required when Files to touch names a rendered-surface file. Write None identified. when no picked design governs it.',
      ),
    )
  }

  for (const line of sections.get('Files to touch') ?? []) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('- ') || trimmed === `- ${NONE_IDENTIFIED}`)
      continue

    if (!statesReason(trimmed)) {
      findings.push(
        finding(
          'entry-unreasoned',
          name,
          shorten(trimmed),
          'names no file, or names one and says nothing about it.',
        ),
      )
    }
  }

  if (counterpart) {
    findings.push(
      ...checkCounterparts(
        sections.get('Files to touch') ?? [],
        sections.get('Counterparts'),
        counterpart,
      ).map((found) => finding(found.kind, name, found.subject, found.message)),
    )
  }

  if (callers) {
    findings.push(
      ...checkCallers(
        sections.get('Files to touch') ?? [],
        sections.get('Callers'),
        callers,
      ).map((found) => finding(found.kind, name, found.subject, found.message)),
    )
  }

  if (deferrals) {
    findings.push(
      ...checkDeferrals(sections.get('Deferred'), deferrals).map((found) =>
        finding(found.kind, name, found.subject, found.message),
      ),
    )
  }

  if (behaviorRows) {
    findings.push(
      ...checkBehaviorRows(
        sections.get('Design references') ?? [],
        sections.get('Behavior rows'),
        behaviorRows,
      ).map((found) => finding(found.kind, name, found.subject, found.message)),
    )
  }

  if (readDocument) {
    findings.push(
      ...checkCeiling(sections.get('Files to touch') ?? [], readDocument).map(
        (found) => finding(found.kind, name, found.subject, found.message),
      ),
    )
  }

  if (contextRead) {
    findings.push(
      ...checkContextRead(name, sections.get('Context read'), contextRead),
    )
  }

  findings.push(
    ...checkOperatorChecks(sections).map((found) =>
      finding(found.kind, name, found.subject, found.message),
    ),
  )
  findings.push(...checkQuestionContract(name, sections.get('Questions') ?? []))
  findings.push(...checkSources(name, sections.get('Sources') ?? []))
  findings.push(...checkVerification(name, sections.get('Verification') ?? []))
  findings.push(
    ...checkTestPulls(
      readSourceEntries(sections.get('Verification') ?? []),
    ).map((found) => finding(found.kind, name, found.subject, found.message)),
  )
  findings.push(
    ...checkDesignReferences(name, sections.get('Design references') ?? []),
  )

  if (isFrame) {
    findings.push(
      ...checkBoardFrames(
        name,
        sections.get('Design references') ?? [],
        isFrame,
      ),
    )
  }

  if (hasStagedBatches(text)) {
    const staged = linesOutsideFences(text).find((line) =>
      BATCH_LABEL.test(line.trim()),
    )

    findings.push(
      finding(
        'batch-unsplit',
        name,
        shorten((staged ?? '').trim()),
        "stages a batch inside one file, so the batch sharing this plan's branch has nothing left to open a pull request against once an earlier one merges. Split it into one plan file per batch.",
      ),
    )
  }

  return findings
}

const DATE_FIELD = /^date:[ \t]*'?"?(\d{4}-\d{2}-\d{2})'?"?[ \t]*$/m

/**
 * Reads the opening date off the raw block rather than the parsed fields, since a YAML parser
 * resolves an unquoted date differently by schema and a check on the type would differ by runtime.
 */
function hasOpeningDate(raw: string): boolean {
  return DATE_FIELD.test(raw)
}

async function checkFolderFrontmatter(
  dir: string,
  slug: string,
  files: readonly string[],
  indexFile: string,
): Promise<Finding[]> {
  const perFile = await Promise.all(
    files.map(async (file) => {
      const found: Finding[] = []
      const frontmatter = parseFrontmatter(
        await readFile(join(dir, file), 'utf8'),
      )

      const missing = ['title', 'description'].filter(
        (field) => !readField(frontmatter, field),
      )

      if (missing.length > 0) {
        found.push(
          finding(
            'frontmatter-incomplete',
            slug,
            file,
            `carries no ${missing.join(' and no ')}.`,
          ),
        )
      }

      if (file === indexFile && !hasOpeningDate(frontmatter?.raw ?? '')) {
        found.push(
          finding(
            'date-malformed',
            slug,
            file,
            'carries no date field as YYYY-MM-DD, so the folder states no opening day.',
          ),
        )
      }

      if (file !== indexFile && !NUMBERED_FILE.test(file)) {
        found.push(
          finding(
            'name-malformed',
            slug,
            file,
            'is not numbered NN-<name>.md, so the folder has no read order.',
          ),
        )
      }

      return found
    }),
  )

  return perFile.flat()
}

const GROUNDWORK_INDEX = 'README.md'
const GROUNDWORK_STATE = '01-current-state.md'
const GROUNDWORK_DECISION = '06-'
const GROUNDWORK_HANDOFF = '07-'
const GROUNDWORK_PAUSE = '99-next-session.md'

export async function checkTrack(
  dir: string,
  slug: string,
): Promise<Finding[]> {
  const files = await listMarkdown(dir)
  const findings: Finding[] = []

  if (!files.includes(GROUNDWORK_INDEX)) {
    findings.push(
      finding(
        'index-missing',
        slug,
        GROUNDWORK_INDEX,
        'is absent, so the track carries no file map and no reason it is running.',
      ),
    )
  }

  if (!files.includes(GROUNDWORK_STATE)) {
    findings.push(
      finding(
        'state-missing',
        slug,
        GROUNDWORK_STATE,
        'is absent, so the track states no measured current state.',
      ),
    )
  }

  // A track closes on its decision alone, so a legacy handoff or a pause note reads as neither.
  const decided = files.some((file) => file.startsWith(GROUNDWORK_DECISION))
  const handed = files.some((file) => file.startsWith(GROUNDWORK_HANDOFF))

  if (handed && !decided) {
    findings.push(
      finding(
        'closing-partial',
        slug,
        GROUNDWORK_DECISION,
        'is absent while 07 is present, so the track is neither live nor closed.',
      ),
    )
  }

  if (decided && files.includes(GROUNDWORK_PAUSE)) {
    findings.push(
      finding(
        'closing-partial',
        slug,
        GROUNDWORK_PAUSE,
        'is present beside 06, so a closed track still carries the note for resuming it.',
      ),
    )
  }

  findings.push(
    ...(await checkFolderFrontmatter(dir, slug, files, GROUNDWORK_INDEX)),
  )

  return findings
}

const INTAKE_INDEX = '00-overview.md'
const INTAKE_HANDOFF = '99-next-session.md'

const ITEM_HEADING = /^###[ \t]+\S/
const ITEM_REQUIRED = ['Problem', 'Fix', 'Worth it', 'You'] as const

function bulletLabel(line: string): string | undefined {
  const match = /^-[ \t]+\*\*([^:*]+):\*\*/.exec(line.trim())
  return match ? match[1].trim() : undefined
}

export function checkItems(
  slug: string,
  file: string,
  text: string,
): Finding[] {
  const findings: Finding[] = []
  const items: { heading: string; labels: string[] }[] = []

  for (const line of linesOutsideFences(text)) {
    if (ITEM_HEADING.test(line)) {
      items.push({ heading: line.trim().replace(/^###[ \t]+/, ''), labels: [] })
      continue
    }

    const label = bulletLabel(line)
    if (label) items.at(-1)?.labels.push(label)
  }

  for (const item of items) {
    const missing = ITEM_REQUIRED.filter(
      (label) => !item.labels.includes(label),
    )

    if (missing.length > 0) {
      findings.push(
        finding(
          'item-incomplete',
          slug,
          `${file}: ${shorten(item.heading)}`,
          `states no ${missing.join(', no ')}.`,
        ),
      )
    }

    if (item.labels.includes('Open') && !item.labels.includes('Suggested')) {
      findings.push(
        finding(
          'suggestion-missing',
          slug,
          `${file}: ${shorten(item.heading)}`,
          'asks an open question and suggests nothing, so a bare answer decides it.',
        ),
      )
    }
  }

  return findings
}

/** The bundle rows of an intake folder read against its cluster files, or nothing when it has no overview. */
async function readBundles(
  dir: string,
  files: readonly string[],
): Promise<BundleReport> {
  if (!files.includes(INTAKE_INDEX)) return { unshared: [], unresolved: [] }

  const clusters = new Map(
    await Promise.all(
      files
        .filter((file) => file !== INTAKE_INDEX && file !== INTAKE_HANDOFF)
        .map(
          async (file) =>
            [file, await readFile(join(dir, file), 'utf8')] as const,
        ),
    ),
  )

  return checkBundles(await readFile(join(dir, INTAKE_INDEX), 'utf8'), clusters)
}

export async function checkDump(dir: string, slug: string): Promise<Finding[]> {
  const files = await listMarkdown(dir)
  const findings: Finding[] = []

  if (!files.includes(INTAKE_INDEX)) {
    findings.push(
      finding(
        'index-missing',
        slug,
        INTAKE_INDEX,
        'is absent, so the dump carries no cluster table and no verdict counts.',
      ),
    )
  }

  findings.push(
    ...(await checkFolderFrontmatter(dir, slug, files, INTAKE_INDEX)),
  )

  // The two reserved files hold no items, so the item check would report each heading as malformed.
  const clusters = files.filter(
    (file) => file !== INTAKE_INDEX && file !== INTAKE_HANDOFF,
  )

  const perCluster = await Promise.all(
    clusters.map(async (file) =>
      checkItems(slug, file, await readFile(join(dir, file), 'utf8')),
    ),
  )

  const bundles = await readBundles(dir, files)
  const unshared = bundles.unshared.map((row) =>
    finding(
      'bundle-unshared',
      slug,
      `${INTAKE_INDEX}: ${row.name}`,
      row.message,
    ),
  )

  return [...findings, ...perCluster.flat(), ...unshared]
}

/** The kinds counted against a word cap and checked for nothing else. */
const LENGTH_MEASURE = {
  sessions: measureSessionMap,
  preferences: measurePreferences,
} as const satisfies Partial<
  Record<RecordKind, (record: string, source: string) => RecordLength>
>

type LengthKind = keyof typeof LENGTH_MEASURE

function isLengthKind(kind: RecordKind): kind is LengthKind {
  return kind in LENGTH_MEASURE
}

/**
 * The two kinds whose records are folders rather than files. Keyed by kind so
 * a third arrives as an entry here and the compiler names the walk it owes,
 * where a ternary chain would silently fall through to whichever branch is last.
 */
const FOLDER_CHECK: Readonly<
  Record<
    Exclude<RecordKind, 'plans' | LengthKind>,
    (dir: string, slug: string) => Promise<Finding[]>
  >
> = {
  groundwork: checkTrack,
  intake: checkDump,
}

/**
 * The files of a folder record the structure report reads. A groundwork track's `evidence/`,
 * `scripts/`, and `clones/` hold raw output, and an intake folder's reserved files hold no items.
 */
const STRUCTURE_FILES: Readonly<
  Partial<Record<RecordKind, (file: string) => boolean>>
> = {
  groundwork: (file) => file === GROUNDWORK_INDEX || NUMBERED_FILE.test(file),
  intake: (file) => file !== INTAKE_INDEX && file !== INTAKE_HANDOFF,
}

/**
 * An app drive's log, under an intake folder's `evidence/`, holding findings as headings and
 * fields. It reads on the plain criteria with a labeled field exempt from `S4`, and without
 * the cluster-only checks.
 */
const DRIVE_LOG = 'evidence/drive-log.md'

async function folderStructure(
  dir: string,
  kind: RecordKind,
  slug: string,
): Promise<StructureFinding[]> {
  const reads = STRUCTURE_FILES[kind]
  if (!reads) return []

  const report =
    kind === 'intake'
      ? intakeStructure
      : kind === 'groundwork'
        ? groundworkStructure
        : structureFindings
  const files = (await listMarkdown(dir)).filter(reads)
  const reports = files.map((file) => ({ file, read: report }))
  if (kind === 'intake' && existsSync(join(dir, DRIVE_LOG))) {
    reports.push({ file: DRIVE_LOG, read: driveLogStructure })
  }

  const perFile = await Promise.all(
    reports.map(async ({ file, read }) =>
      read(await readFile(join(dir, file), 'utf8')).map((entry) => ({
        ...entry,
        record: slug,
        subject: file,
      })),
    ),
  )

  const unresolved =
    kind === 'intake'
      ? (await readBundles(dir, await listMarkdown(dir))).unresolved.map(
          (row) => ({
            criterion: 'bundle-unresolved' as const,
            line: row.line,
            message: row.message,
            record: slug,
            subject: INTAKE_INDEX,
          }),
        )
      : []

  return [...perFile.flat(), ...unresolved]
}

function refuse(reason: ValidateRefusal, message: string): ValidateRefused {
  return { ok: false, reason, message }
}

/** The walk for a kind whose records are files in one flat folder. */
async function validateFiles(
  dir: string,
  kind: RecordKind,
  files: readonly string[],
  check: (name: string, text: string) => Finding[],
  report: (text: string) => StructureEntry[],
  evidence?: (name: string, text: string) => Finding[],
  coverage?: (name: string, text: string) => Finding[],
  unread?: (name: string, text: string) => Finding[],
): Promise<ValidateReport> {
  const perFile = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(dir, file), 'utf8')
      return {
        findings: check(file, text),
        evidence: evidence?.(file, text) ?? [],
        coverage: coverage?.(file, text) ?? [],
        unread: unread?.(file, text) ?? [],
        structure: report(text).map((entry) => ({
          ...entry,
          record: file,
          subject: file,
        })),
      }
    }),
  )

  return {
    ok: true,
    kind,
    records: files.length,
    findings: perFile.flatMap((one) => one.findings),
    structure: perFile.flatMap((one) => one.structure),
    ...(evidence && { evidence: perFile.flatMap((one) => one.evidence) }),
    ...(coverage && { coverage: perFile.flatMap((one) => one.coverage) }),
    ...(unread && { unread: perFile.flatMap((one) => one.unread) }),
  }
}

/**
 * The walk for a kind that measures length alone. The shape is not checked, so
 * `findings` stays empty and the exit stays clean whatever the count reads.
 */
async function validateLengths(
  dir: string,
  kind: LengthKind,
  files: readonly string[],
): Promise<ValidateReport> {
  const length = await Promise.all(
    files.map(async (file) =>
      LENGTH_MEASURE[kind](file, await readFile(join(dir, file), 'utf8')),
    ),
  )

  return {
    ok: true,
    kind,
    records: files.length,
    findings: [],
    structure: [],
    length,
  }
}

async function listRecords(dir: string, kind: RecordKind): Promise<string[]> {
  if (kind === 'plans') return listMarkdown(dir)
  if (kind === 'sessions') return (await listMarkdown(dir)).filter(isSessionMap)
  if (kind === 'preferences') {
    return (await listMarkdown(dir)).filter((name) => name === PREFERENCES_FILE)
  }
  return listFolders(dir)
}

/**
 * Narrows a listing to the one record a caller named. A record kept as a file
 * matches by stem, and one kept as a folder by its name or the slug after its ordinal.
 */
function narrow(
  names: readonly string[],
  kind: RecordKind,
  record: string | undefined,
): readonly string[] | ValidateRefused {
  if (record === undefined) return names
  if (kind === 'plans' || isLengthKind(kind)) {
    return names.filter((name) => name === record || name === `${record}.md`)
  }

  const match = matchSlug(names, record)
  if (match.kind === 'matched') return [match.name]
  if (match.kind === 'ambiguous') {
    return refuse(
      'ambiguous-slug',
      `More than one ${kind} record carries the slug ${record}: ${match.names.join(', ')}. Pass the full folder name.`,
    )
  }
  return []
}

/**
 * Reports what every record in one folder claims against the shape its reference
 * fixes. It writes nothing, since a session record is per-machine scratch with
 * no history behind it, so a repair that guessed wrong could not be undone.
 */
export async function validateRecords(
  root: string,
  kind: RecordKind,
  record?: string,
  caller: CallingSession = { id: null, transcript: null },
): Promise<ValidateOutcome> {
  const dir = recordsDir(root, kind)

  // One file nobody has to keep, so a missing folder is a missing record.
  if (kind === 'preferences' && !existsSync(join(dir, PREFERENCES_FILE))) {
    return refuse('no-record', `No ${PREFERENCES_FILE} in ${dir}.`)
  }
  if (!existsSync(dir)) {
    return refuse(
      'no-folder',
      `No ${kind} folder at ${recordDirs(root, kind).join(' or ')}.`,
    )
  }

  const names = narrow(await listRecords(dir, kind), kind, record)

  if ('ok' in names) return names
  if (record !== undefined && names.length === 0) {
    return refuse('no-record', `No ${kind} record named ${record} in ${dir}.`)
  }

  if (kind === 'plans') {
    const counterpart = await readCounterpartRoot(root)
    const callers = readCallersRoot(root)
    const deferrals = await readDeferralRoot(root)
    const behaviorRows = readBehaviorRows(root)
    const coverage = await readCoverageRoot(root)
    const contextRead = hasContextFolder(root)
      ? (rel: string) => existsSync(join(root, rel))
      : undefined
    return validateFiles(
      dir,
      kind,
      names,
      (name, text) =>
        checkPlan(
          name,
          text,
          counterpart,
          documentReader(root),
          callers,
          deferrals,
          behaviorRows,
          contextRead,
          (rel) =>
            statSync(join(root, rel), { throwIfNoEntry: false })?.isFile() ??
            false,
        ),
      planStructure,
      (name, text) =>
        checkPlanEvidence(name, text, (rel) => existsSync(join(root, rel))),
      (name, text) => checkPlanCoverage(name, text, coverage),
      (name, text) => checkContextSeen(root, name, text, caller),
    )
  }
  if (isLengthKind(kind)) return validateLengths(dir, kind, names)

  const check = FOLDER_CHECK[kind]
  const perFolder = await Promise.all(
    names.map(async (slug) => ({
      findings: await check(join(dir, slug), slug),
      structure: await folderStructure(join(dir, slug), kind, slug),
    })),
  )

  return {
    ok: true,
    kind,
    records: names.length,
    findings: perFolder.flatMap((one) => one.findings),
    structure: perFolder.flatMap((one) => one.structure),
  }
}
