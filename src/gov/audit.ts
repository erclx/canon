import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, normalize, relative, resolve, sep } from 'node:path'
import { listRuleFiles } from '@/gov/payload'
import { parseFrontmatter } from '@/indexes/frontmatter'

/**
 * The six shape limits a rule body is held to. `write-rule`'s `references/rule.md`
 * states the same six numbers and nothing compares the two, so a change to one
 * is a change to both in the same commit.
 */
export const RULE_LIMITS = {
  words: 300,
  bullets: 15,
  h2: 6,
  perH2: 7,
  chars: 200,
  sentences: 2,
} as const

/**
 * `write-rule`'s `references/rule.md` caps the directives beside a skill
 * pointer at five for a project's own rule, where it reports and never gates.
 */
export const DIRECTIVE_CAP = 5

/** A shipped rule's cap, gating, since every target loads what sits past it. */
export const SHIPPED_DIRECTIVE_CAP = 3

const SHIPPED_PREFIX = join('governance', 'rules') + sep

/**
 * Shipped rules a cap breach never gates, one path each. test-scope is the
 * end to end run-scope floor `test-craft`'s requirement leaves to the rule.
 */
export const DIRECTIVE_CAP_EXEMPT: readonly string[] = [
  join('governance', 'rules', 'lib', 'test-scope.md'),
]

export function directiveCapFor(file: string): number {
  return file.startsWith(SHIPPED_PREFIX) ? SHIPPED_DIRECTIVE_CAP : DIRECTIVE_CAP
}

export function isCapGated(file: string): boolean {
  return file.startsWith(SHIPPED_PREFIX) && !DIRECTIVE_CAP_EXEMPT.includes(file)
}

export type RuleLimit = keyof typeof RULE_LIMITS | 'emphasis'

/**
 * Rule folders whose findings fail `--gate`, as path prefixes from the root.
 *
 * Each folder's rewrite appends its own line once that folder reaches zero, so
 * the slices merge without touching one another's entries.
 */
export const RULE_GATED_FOLDERS: readonly string[] = [
  join('governance', 'rules', 'canon') + sep,
  join('governance', 'rules', 'claude') + sep,
  join('governance', 'rules', 'code') + sep,
  join('governance', 'rules', 'framework') + sep,
  join('internal', 'rules') + sep,
  join('governance', 'rules', 'lang') + sep,
  join('governance', 'rules', 'lib') + sep,
  join('governance', 'rules', 'tooling') + sep,
]

/**
 * Rule files in a gated folder whose findings `--gate` still passes, one path
 * each and never a folder, so a new rule beside one is gated the day it lands.
 */
export const RULE_GATE_EXEMPT: readonly string[] = []

/** The folders whose rules claim outside practice, so each carries a ledger. */
export const PRACTICE_FOLDERS: readonly string[] = [
  'lang',
  'lib',
  'framework',
  'tooling',
]

/**
 * The folders whose rules record house decisions. Their ledger is checked
 * wherever one exists and owed only by a rule the branch touched, since the
 * reasoning behind an older bullet was never written down.
 */
export const CORE_FOLDERS: readonly string[] = ['canon', 'claude', 'code']

const SHIPPED_RULES = join('governance', 'rules')
const LEDGERS = join('governance', 'ledger')
const TARGET_RULES = join('.claude', 'rules', 'project')

/**
 * Where a target keeps the ledgers behind its own rules. It sits outside
 * `.claude/rules/`, where every `.md` loads as a rule, and nothing loads it.
 */
export const TARGET_RULE_LEDGERS = join('canon', 'ledger', 'rules')

/** Both corpora authored here, read when the tree is a canon checkout. */
const CANON_CORPUS: readonly string[] = [
  SHIPPED_RULES,
  join('internal', 'rules'),
]

/**
 * What a target authors. `.claude/rules/canon/` is installed from the toolkit
 * and fixed at its source, so a finding there is one the target cannot act on.
 */
const TARGET_CORPUS: readonly string[] = [TARGET_RULES]

/**
 * The rule folders a tree authors. One holding `governance/rules/` is a canon
 * checkout, and any other is a target.
 */
export function ruleCorpus(root: string): {
  readonly scope: 'canon' | 'target'
  readonly corpus: readonly string[]
} {
  return existsSync(resolve(root, SHIPPED_RULES))
    ? { scope: 'canon', corpus: CANON_CORPUS }
    : { scope: 'target', corpus: TARGET_CORPUS }
}

export interface ShapeFinding {
  readonly limit: RuleLimit
  readonly count: number
  readonly max: number
  /** One-based file line of the bullet, absent for a whole-body limit. */
  readonly line?: number
}

export interface RuleShape {
  readonly words: number
  readonly bullets: number
  readonly h2: number
  /** The most bullets under one H2, with the text above the first H2 a group. */
  readonly perH2: number
  readonly findings: readonly ShapeFinding[]
  /** Set when a rule carrying a skill pointer holds more directives than its cap, gating for a shipped rule. */
  readonly directivesOverCap?: { readonly count: number; readonly max: number }
  /** Bullets per H2 heading, `null` for the group above the first one. */
  readonly groups: readonly HeadingCount[]
}

export interface HeadingCount {
  readonly heading: string | null
  readonly count: number
}

export interface LedgerMismatch {
  readonly heading: string | null
  readonly bullets: number
  readonly rows: number
}

export type LedgerReading =
  | { readonly status: 'not-required' }
  | { readonly status: 'missing'; readonly path: string }
  | {
      readonly status: 'present'
      readonly path: string
      readonly mismatches: readonly LedgerMismatch[]
    }

export interface RuleReading extends Omit<RuleShape, 'groups'> {
  /** Relative to the root that was read. */
  readonly file: string
  /** Set when the rule names no path, so it loads in every session. */
  readonly alwaysOn: boolean
  readonly ledger: LedgerReading
}

export type RuleAuditRefusal = 'no-rules' | 'no-path' | 'outside-root'

export type RuleAuditReport =
  | {
      readonly kind: 'measured'
      /**
       * `canon` reads both authored corpora and the toolkit's ledgers,
       * `target` its project rules and any ledger the project wrote.
       */
      readonly scope: 'canon' | 'target'
      readonly corpus: readonly string[]
      readonly rules: readonly RuleReading[]
      /**
       * Target ledgers whose rule is gone, read on a whole-corpus read alone,
       * since a named path scopes the read to the files named.
       */
      readonly orphans: readonly string[]
    }
  | {
      readonly kind: 'unreadable'
      readonly reason: RuleAuditRefusal
      readonly message: string
    }

const FRONTMATTER = /^---\n[\s\S]*?\n---\n/
const FENCE = /^\s*(?:```|~~~)/
const H2 = /^## /
const POINTER = /\b(?:[Ll]oad|[Ff]ollow)\b.*`canon:[\w-]+`/

/**
 * Case-sensitive on the capitals, since "Never" opening a directive is plain
 * wording and "NEVER" is the shouting the prompting guide says newer models
 * overtrigger on.
 */
const EMPHASIS = /\b(?:CRITICAL|IMPORTANT|MUST|ALWAYS|NEVER)\b|\b[Yy]ou must\b/

function stripCodeSpans(text: string): string {
  return text.replace(/`[^`]*`/g, 'X')
}

/**
 * Sentence ends in one bullet, never fewer than one, copied from the script
 * that measured the baseline. A period inside a code span or a short
 * abbreviation ends nothing, and counting either would put most of the corpus past two.
 */
export function countSentences(bullet: string): number {
  const text = stripCodeSpans(bullet).replace(/\b(?:e\.g|i\.e|etc|vs)\./g, 'X')
  return text.match(/[.!?](?:\s|$)/g)?.length ?? 1
}

/**
 * Claude Code loads a rule with no `paths` in every session, and one whose
 * frontmatter does not parse the same way, so both read as always loaded.
 */
function isAlwaysOn(text: string): boolean {
  const paths = parseFrontmatter(text)?.fields.paths
  if (typeof paths !== 'string' && !Array.isArray(paths)) return true
  return paths.length === 0
}

/** Whether the project wrote this rule, over one the toolkit ships or installed. */
export function isProjectRule(file: string): boolean {
  return file.startsWith(`${TARGET_RULES}${sep}`)
}

interface Bullet {
  text: string
  line: number
}

/**
 * Measures one rule file against `RULE_LIMITS`. A bullet is a top-level `- `
 * line plus any indented line directly under it, a nested bullet is not counted,
 * and fenced blocks display a list rather than state one.
 */
export function measureRule(text: string, cap = DIRECTIVE_CAP): RuleShape {
  const frontmatter = text.match(FRONTMATTER)
  const body = frontmatter ? text.slice(frontmatter[0].length) : text
  const offset = frontmatter ? frontmatter[0].split('\n').length - 1 : 0
  const lines = body.split('\n')

  const bullets: Bullet[] = []
  const groups: { heading: string | null; count: number }[] = [
    { heading: null, count: 0 },
  ]
  let fenced = false
  let open: Bullet | undefined

  for (const [index, line] of lines.entries()) {
    if (FENCE.test(line)) {
      fenced = !fenced
      open = undefined
      continue
    }
    if (fenced) continue

    if (H2.test(line)) {
      groups.push({ heading: line.slice(3).trim(), count: 0 })
      open = undefined
    } else if (line.startsWith('- ')) {
      open = { text: line.slice(2).trim(), line: offset + index + 1 }
      bullets.push(open)
      groups[groups.length - 1].count += 1
    } else if (
      open !== undefined &&
      line.startsWith('  ') &&
      !line.trim().startsWith('- ')
    ) {
      open.text += ` ${line.trim()}`
    } else {
      open = undefined
    }
  }

  const words = body.match(/\S+/g)?.length ?? 0
  const h2 = groups.length - 1
  const perH2 = Math.max(...groups.map((group) => group.count))
  const findings: ShapeFinding[] = []

  const whole: [RuleLimit & keyof typeof RULE_LIMITS, number][] = [
    ['words', words],
    ['bullets', bullets.length],
    ['h2', h2],
    ['perH2', perH2],
  ]
  for (const [limit, count] of whole) {
    if (count > RULE_LIMITS[limit]) {
      findings.push({ limit, count, max: RULE_LIMITS[limit] })
    }
  }

  for (const bullet of bullets) {
    const chars = [...bullet.text].length
    if (chars > RULE_LIMITS.chars) {
      findings.push({
        limit: 'chars',
        count: chars,
        max: RULE_LIMITS.chars,
        line: bullet.line,
      })
    }
    const sentences = countSentences(bullet.text)
    if (sentences > RULE_LIMITS.sentences) {
      findings.push({
        limit: 'sentences',
        count: sentences,
        max: RULE_LIMITS.sentences,
        line: bullet.line,
      })
    }
    // A code span quotes a word rather than shouting it.
    if (EMPHASIS.test(stripCodeSpans(bullet.text))) {
      findings.push({ limit: 'emphasis', count: 1, max: 0, line: bullet.line })
    }
  }

  const pointers = bullets.filter((bullet) => POINTER.test(bullet.text))
  const directives = bullets.length - pointers.length
  const directivesOverCap =
    pointers.length > 0 && directives > cap
      ? { count: directives, max: cap }
      : undefined

  return {
    words,
    bullets: bullets.length,
    h2,
    perH2,
    findings,
    ...(directivesOverCap === undefined ? {} : { directivesOverCap }),
    groups: groups.filter((group) => group.count > 0),
  }
}

/**
 * Table rows per H2 in a ledger, `null` for a table above the first H2. Rows
 * match bullets by count under a heading of the same name rather than by text,
 * since text breaks on every reword and fidelity is a review judgment.
 */
export function countLedgerRows(text: string): HeadingCount[] {
  const counts = new Map<string | null, number>()
  let heading: string | null = null
  let tableLines = 0
  let fenced = false

  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced
    if (fenced) continue

    if (line.startsWith('|')) {
      tableLines += 1
      if (tableLines > 2) counts.set(heading, (counts.get(heading) ?? 0) + 1)
      continue
    }
    tableLines = 0
    if (H2.test(line)) heading = line.slice(3).trim()
  }

  return [...counts].map(([key, count]) => ({ heading: key, count }))
}

/**
 * Pairs bullets and ledger rows under each heading, naming every heading whose
 * counts differ. The skill audit reads a practice skill's references through
 * it, so a rule and a reference are held to one comparison.
 */
export function compareLedger(
  groups: readonly HeadingCount[],
  rows: readonly HeadingCount[],
): LedgerMismatch[] {
  const bullets = new Map(groups.map((group) => [group.heading, group.count]))
  const ledger = new Map(rows.map((row) => [row.heading, row.count]))
  const headings = [...new Set([...bullets.keys(), ...ledger.keys()])]

  return headings
    .map((heading) => ({
      heading,
      bullets: bullets.get(heading) ?? 0,
      rows: ledger.get(heading) ?? 0,
    }))
    .filter((entry) => entry.bullets !== entry.rows)
}

/**
 * Where a rule's ledger lives and whether its absence is a finding, or nothing
 * when its folder carries none.
 */
function ledgerFor(
  file: string,
  touched: ReadonlySet<string>,
  scope: 'canon' | 'target',
): { path: string; owed: boolean } | undefined {
  // A project has no practice-folder list to owe a ledger against, so its ledger is never owed.
  if (scope === 'target') {
    if (!isProjectRule(file)) return undefined
    return {
      path: join(TARGET_RULE_LEDGERS, relative(TARGET_RULES, file)),
      owed: false,
    }
  }
  const prefix = `${SHIPPED_RULES}${sep}`
  if (!file.startsWith(prefix)) return undefined
  const rest = file.slice(prefix.length)
  const folder = rest.split(sep)[0]
  const path = join(LEDGERS, rest)
  if (PRACTICE_FOLDERS.includes(folder)) return { path, owed: true }
  if (CORE_FOLDERS.includes(folder)) return { path, owed: touched.has(file) }
  return undefined
}

async function readLedger(
  root: string,
  file: string,
  groups: readonly HeadingCount[],
  touched: ReadonlySet<string>,
  scope: 'canon' | 'target',
): Promise<LedgerReading> {
  const ledger = ledgerFor(file, touched, scope)
  if (ledger === undefined) return { status: 'not-required' }
  const { path } = ledger

  let text: string
  try {
    text = await readFile(resolve(root, path), 'utf8')
  } catch {
    return ledger.owed
      ? { status: 'missing', path }
      : { status: 'not-required' }
  }

  return {
    status: 'present',
    path,
    mismatches: compareLedger(groups, countLedgerRows(text)),
  }
}

/**
 * Target ledgers with no rule at the matching `.claude/rules/project/` path,
 * so a rule moved or renamed away from its ledger is reported rather than
 * dropping its check silently.
 */
function findOrphanLedgers(root: string): string[] {
  const dir = resolve(root, TARGET_RULE_LEDGERS)
  if (!existsSync(dir)) return []
  return listRuleFiles(dir)
    .map((abs) => relative(dir, abs))
    .filter((rest) => !existsSync(resolve(root, TARGET_RULES, rest)))
    .map((rest) => join(TARGET_RULE_LEDGERS, rest))
}

/**
 * Measures every rule this tree authors, or the files named. A tree holding
 * `governance/rules/` is a canon checkout read across both corpora, and any
 * other is a target read at `.claude/rules/project/` with no ledger owed.
 */
export async function readRuleAudit(
  root: string,
  paths: readonly string[] = [],
  options: { readonly touched?: readonly string[] } = {},
): Promise<RuleAuditReport> {
  const touched = new Set(
    (options.touched ?? []).map((path) => normalize(path)),
  )
  const { scope, corpus } = ruleCorpus(root)

  let files: string[]
  if (paths.length > 0) {
    const missing = paths.filter((path) => !existsSync(resolve(root, path)))
    if (missing.length > 0) {
      return {
        kind: 'unreadable',
        reason: 'no-path',
        message: `No rule at ${missing.join(', ')}.`,
      }
    }
    // A path outside the root takes a `../` name no gated prefix matches, so it would pass `--gate` unread.
    const outside = paths.filter((path) =>
      relative(root, resolve(root, path)).startsWith('..'),
    )
    if (outside.length > 0) {
      return {
        kind: 'unreadable',
        reason: 'outside-root',
        message: `${outside.join(', ')} sits outside ${root}. Pass --root at the tree that holds it.`,
      }
    }
    const expanded: string[] = []
    for (const path of paths) {
      const abs = resolve(root, path)
      if (!statSync(abs).isDirectory()) {
        expanded.push(abs)
        continue
      }
      const found = listRuleFiles(abs)
      if (found.length === 0) {
        return {
          kind: 'unreadable',
          reason: 'no-rules',
          message: `No rule under ${path}, and a folder with no rules passes each of its zero rules, so it refuses rather than reporting clean.`,
        }
      }
      expanded.push(...found)
    }
    files = expanded
  } else {
    const dirs = corpus
      .map((rel) => resolve(root, rel))
      .filter((dir) => existsSync(dir))
    if (dirs.length === 0) {
      return {
        kind: 'unreadable',
        reason: 'no-rules',
        message: `No rule corpus under ${root}. Looked for ${corpus.join(', ')}, and a tree with no rules passes each of its zero rules, so it refuses rather than reporting clean.`,
      }
    }
    files = dirs.flatMap((dir) => listRuleFiles(dir))
  }

  const rules: RuleReading[] = []
  for (const abs of files) {
    const file = relative(root, abs)
    const text = await readFile(abs, 'utf8')
    const { groups, ...shape } = measureRule(text, directiveCapFor(file))
    rules.push({
      file,
      alwaysOn: isAlwaysOn(text),
      ...shape,
      ledger: await readLedger(root, file, groups, touched, scope),
    })
  }

  const orphans =
    scope === 'target' && paths.length === 0 ? findOrphanLedgers(root) : []

  return { kind: 'measured', scope, corpus, rules, orphans }
}

export function hasFinding(reading: RuleReading): boolean {
  if (reading.findings.length > 0) return true
  if (reading.directivesOverCap !== undefined && isCapGated(reading.file))
    return true
  if (reading.ledger.status === 'missing') return true
  return (
    reading.ledger.status === 'present' && reading.ledger.mismatches.length > 0
  )
}

/**
 * Exit code for a measured report. Without `gate`, any finding sets 2, and with
 * it only a finding in a gated folder does, so the push stage fails on the
 * folders already at zero.
 */
export function auditExit(
  report: Extract<RuleAuditReport, { kind: 'measured' }>,
  options: {
    readonly gate: boolean
    readonly gated: readonly string[]
    readonly exempt?: readonly string[]
  },
): number {
  const counts = (file: string) =>
    !options.gate ||
    (options.gated.some((prefix) => file.startsWith(prefix)) &&
      !options.exempt?.includes(file))
  const failing = report.rules.filter(
    (reading) => hasFinding(reading) && counts(reading.file),
  )
  const orphaned = report.orphans.filter(counts)
  return failing.length + orphaned.length > 0 ? 2 : 0
}
