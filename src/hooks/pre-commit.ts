import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import { CORPORA, DESCRIPTION_LIMIT } from '@/claude/skills-audit'
import { plural } from '@/cli/ui'
import {
  directiveCapFor,
  isCapGated,
  measureRule,
  ruleCorpus,
  type RuleLimit,
} from '@/gov/audit'
import { readField, readFrontmatterSource } from '@/indexes/frontmatter'

export type StagedLimit =
  | RuleLimit
  | 'directives'
  | 'frontmatter'
  | 'name'
  | 'missing-name'
  | 'description'
  | 'missing-description'

export interface StagedFinding {
  readonly limit: StagedLimit
  readonly message: string
  /** Absent on a finding that is broken or not, such as a missing name. */
  readonly count?: number
  readonly max?: number
  /** One-based line in the staged copy, on a finding about one bullet. */
  readonly line?: number
}

export interface RefusedFile {
  readonly file: string
  /** The skill that owns this kind of file. */
  readonly skill: string
  readonly findings: readonly StagedFinding[]
}

export type SkippedOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert'

export type StagedCheck =
  | {
      readonly ok: boolean
      readonly refused: readonly RefusedFile[]
      /** Set when git is replaying commits, so no staged file was read. */
      readonly skipped?: SkippedOperation
      readonly message?: string
    }
  | { readonly reason: 'unreadable'; readonly message: string }

/** One staged file, as the blobs git holds for the index and for `HEAD`. */
interface StagedEntry {
  readonly file: string
  readonly from: string
  readonly blob: string
  readonly fromBlob: string
}

interface Reading extends StagedFinding {
  /** The offending line's text, which survives a move the line number does not. */
  readonly text?: string
}

interface Kind {
  readonly skill: string
  readonly owns: (file: string) => boolean
  readonly read: (file: string, text: string) => Reading[]
}

const GIT_TIMEOUT_MS = 10_000

const REPLAY_MARKERS: readonly (readonly [string, SkippedOperation])[] = [
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
]

/**
 * Compares each staged rule and skill with its `HEAD` copy and refuses a file
 * the commit makes worse against a counted limit. Text a merge, rebase,
 * cherry-pick, or revert replays was judged when it was first committed.
 */
export async function checkStaged(cwd: string): Promise<StagedCheck> {
  let root: string
  let gitDir: string
  let staged: string
  try {
    const [places, diff] = await Promise.all([
      git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir']),
      git(cwd, [
        'diff',
        '--cached',
        '--raw',
        '--no-abbrev',
        '--no-ext-diff',
        '--no-relative',
        '--find-renames',
        '--diff-filter=AMRT',
        '-z',
      ]),
    ])
    ;[root = '', gitDir = ''] = places.split('\n')
    staged = diff
  } catch (error) {
    return unreadable(error)
  }

  const kinds = kindsFor(root)
  const owned = parseStaged(staged).flatMap((entry) => {
    const kind = kinds.find(({ owns }) => owns(entry.file))
    return kind === undefined ? [] : [{ entry, kind }]
  })
  if (owned.length === 0) return { ok: true, refused: [] }

  const replay = REPLAY_MARKERS.find(([marker]) =>
    existsSync(join(gitDir, marker)),
  )
  if (replay !== undefined) {
    return { ok: true, refused: [], skipped: replay[1] }
  }

  try {
    const files = await Promise.all(
      owned.map(({ entry, kind }) => judge(cwd, entry, kind)),
    )
    const refused = files.filter(({ findings }) => findings.length > 0)
    return refused.length === 0
      ? { ok: true, refused }
      : { ok: false, refused, message: formatRefused(refused) }
  } catch (error) {
    return unreadable(error)
  }
}

/**
 * Keeps the ambient environment, unlike `gitEnv()`, since git names the index
 * a pathspec commit builds through `GIT_INDEX_FILE` alone.
 */
async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execa('git', [...args], {
    cwd,
    timeout: GIT_TIMEOUT_MS,
  })
  return stdout
}

function unreadable(error: unknown): StagedCheck {
  const detail =
    error instanceof Error && 'shortMessage' in error
      ? String(error.shortMessage)
      : String(error)
  return {
    reason: 'unreadable',
    message: `Nothing was checked, since git could not read the staged files. ${detail}`,
  }
}

/**
 * Reads `git diff --raw -z`, whose paths arrive unquoted. A symlink or a
 * submodule carries no text of its own, so only a regular file is kept.
 */
function parseStaged(raw: string): StagedEntry[] {
  const fields = raw.split('\0')
  const entries: StagedEntry[] = []
  let at = 0
  while (fields[at]?.startsWith(':')) {
    const [, mode = '', fromBlob = '', blob = '', status = ''] =
      fields[at].split(' ')
    const from = fields[at + 1] ?? ''
    const renamed = status.startsWith('R')
    const file = renamed ? (fields[at + 2] ?? '') : from
    at += renamed ? 3 : 2
    if (mode.startsWith('100')) entries.push({ file, from, blob, fromBlob })
  }
  return entries
}

function kindsFor(root: string): readonly Kind[] {
  const { corpus } = ruleCorpus(root)
  return [
    {
      skill: 'canon:write-rule',
      owns: (file) =>
        file.endsWith('.md') &&
        corpus.some((dir) => file.startsWith(`${dir}/`)),
      read: readRule,
    },
    {
      skill: 'canon:write-skill',
      owns: (file) => {
        const [name, , ...corpusParts] = file.split('/').reverse()
        return (
          name === 'SKILL.md' &&
          CORPORA.includes(corpusParts.reverse().join('/'))
        )
      },
      read: readSkill,
    },
  ]
}

async function judge(
  cwd: string,
  entry: StagedEntry,
  kind: Kind,
): Promise<RefusedFile> {
  // A document moved in from elsewhere was never held to these limits.
  const hasBase = !/^0+$/.test(entry.fromBlob) && kind.owns(entry.from)
  const [text, base] = await Promise.all([
    git(cwd, ['cat-file', 'blob', entry.blob]),
    hasBase ? git(cwd, ['cat-file', 'blob', entry.fromBlob]) : undefined,
  ])
  return {
    file: entry.file,
    skill: kind.skill,
    findings: worsened(
      kind.read(entry.file, text),
      base === undefined ? [] : kind.read(entry.from, base),
    ),
  }
}

function readRule(file: string, text: string): Reading[] {
  const lines = text.split('\n')
  const shape = measureRule(text, directiveCapFor(file))
  const directives =
    isCapGated(file) && shape.directivesOverCap !== undefined
      ? [{ limit: 'directives' as const, ...shape.directivesOverCap }]
      : []
  return [...shape.findings, ...directives].map((finding) => ({
    ...finding,
    message: ruleMessage(finding.limit, finding.count, finding.max),
    ...('line' in finding && finding.line !== undefined
      ? { text: lines[finding.line - 1] }
      : {}),
  }))
}

const RULE_UNITS: Readonly<Record<Exclude<RuleLimit, 'emphasis'>, string>> = {
  words: 'words',
  bullets: 'bullets',
  h2: 'H2 headings',
  perH2: 'bullets under one H2',
  chars: 'characters in one bullet',
  sentences: 'sentences in one bullet',
}

function ruleMessage(
  limit: RuleLimit | 'directives',
  count: number,
  max: number,
): string {
  if (limit === 'emphasis') {
    return 'emphasis such as MUST or NEVER in a bullet'
  }
  const unit =
    limit === 'directives'
      ? 'directives beside a skill pointer'
      : RULE_UNITS[limit]
  return `${count} ${unit}, limit ${max}`
}

function readSkill(file: string, text: string): Reading[] {
  const source = readFrontmatterSource(text)
  if (source.kind === 'invalid') {
    return [
      {
        limit: 'frontmatter',
        message: `frontmatter does not parse, ${source.message}`,
      },
    ]
  }
  const fields = source.kind === 'parsed' ? source.frontmatter : undefined
  const name = readField(fields, 'name')?.trim()
  const description = readField(fields, 'description')?.trim()
  const folder = file.split('/').at(-2)
  const findings: Reading[] = []

  if (!name) {
    findings.push({
      limit: 'missing-name',
      message: 'frontmatter declares no name',
    })
  } else if (name !== folder) {
    findings.push({
      limit: 'name',
      message: `name "${name}" does not match its folder "${folder}"`,
    })
  }
  if (!description) {
    findings.push({
      limit: 'missing-description',
      message: 'frontmatter declares no description',
    })
  } else if (description.length > DESCRIPTION_LIMIT) {
    findings.push({
      limit: 'description',
      message: `${description.length} characters in the description, limit ${DESCRIPTION_LIMIT}`,
      count: description.length,
      max: DESCRIPTION_LIMIT,
    })
  }
  return findings
}

/**
 * The staged findings the base does not already account for. An untouched
 * bullet pairs with itself first, so the line reported is one the commit
 * changed, and the rest pair largest to largest within a limit.
 */
function worsened(
  staged: readonly Reading[],
  base: readonly Reading[],
): StagedFinding[] {
  const unpaired = [...base]
  const changed = staged.filter((finding) => {
    const same = unpaired.findIndex(
      (old) =>
        old.limit === finding.limit &&
        old.text === finding.text &&
        old.count === finding.count,
    )
    if (same >= 0) unpaired.splice(same, 1)
    return same < 0
  })

  const bySize = (a: Reading, b: Reading) => (b.count ?? 0) - (a.count ?? 0)
  unpaired.sort(bySize)
  return changed
    .toSorted(bySize)
    .filter((finding) => {
      const at = unpaired.findIndex((old) => old.limit === finding.limit)
      if (at < 0) return true
      const [old] = unpaired.splice(at, 1)
      return (finding.count ?? 0) > (old?.count ?? 0)
    })
    .map(({ text: _text, ...finding }) => finding)
}

function formatRefused(refused: readonly RefusedFile[]): string {
  return [
    `Commit refused, since it takes ${plural(refused.length, 'file')} past a limit.`,
    ...refused.flatMap(({ file, skill, findings }) => [
      `  ${file}`,
      ...findings.map(
        ({ line, message }) =>
          `    ${line === undefined ? '' : `line ${line}: `}${message}`,
      ),
      `    Load ${skill}, fix the file, and stage it again.`,
    ]),
  ].join('\n')
}
