import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { namedPaths } from '@/claude/routing'
import { listRepositoryFiles } from '@/git/files'
import { listIgnored } from '@/git/ignore'
import { type BodyLine, bodyLines, wordCount } from '@/markdown/scan'

const CLAUDE_MD = 'CLAUDE.md'

/** Past this the file is worth a second read, which is a warning and never a cap. */
export const CLAUDE_MD_WORDS = 400

const CODE_SPAN = /`([^`]+)`/g

/** Only the `run` form, since `bun test` or `yarn install` names no script. */
const SCRIPT_RUN = /\b(?:bun|npm|pnpm|yarn) run ([^\s`]+)/g

/** Admits no `/`, `<`, `*`, or leading `-`, so a file, a shape, or a flag is skipped. */
const SCRIPT_NAME = /^[A-Za-z0-9_][\w:.-]*$/

const SOURCE_FILE = /\.[cm]?[jt]sx?$/

const KEY_PATHS = /^## Key paths\s*$/

/** The code spans opening a bullet, since a span in its description is prose. */
const ENTRY = /^\s*- ((?:`[^`]+`(?:,? and |, )?)+)/

export interface MissingName {
  readonly name: string
  /** One-based line of the first place the file names it. */
  readonly line: number
}

export type ScriptsReading =
  | { readonly status: 'read'; readonly missing: readonly MissingName[] }
  | { readonly status: 'unread'; readonly reason: 'no-package-json' }
  | {
      readonly status: 'unread'
      readonly reason: 'bad-package-json'
      /** The manifest that did not parse, relative to the root. */
      readonly file: string
    }

export type ClaudeMdRefusal = 'no-claude-md' | 'no-git'

export type ClaudeMdReport =
  | {
      readonly kind: 'measured'
      readonly words: number
      readonly wordLimit: number
      readonly overLimit: boolean
      readonly scripts: ScriptsReading
      /** Key paths entries nothing in the project matches, in reading order. */
      readonly missingPaths: readonly MissingName[]
    }
  | { readonly kind: 'refused'; readonly reason: ClaudeMdRefusal }

/**
 * Reads a project's `CLAUDE.md` for length and for names that no longer resolve.
 * Every lookup errs toward passing, since a warning about something real teaches
 * a session to ignore the check.
 */
export async function auditClaudeMd(root: string): Promise<ClaudeMdReport> {
  const file = join(root, CLAUDE_MD)
  if (!existsSync(file)) return { kind: 'refused', reason: 'no-claude-md' }

  const files = await listRepositoryFiles(root)
  if (files === undefined) return { kind: 'refused', reason: 'no-git' }

  const text = readFileSync(file, 'utf8')
  const lines = bodyLines(text)
  const words = wordCount(text)

  return {
    kind: 'measured',
    words,
    wordLimit: CLAUDE_MD_WORDS,
    overLimit: words > CLAUDE_MD_WORDS,
    scripts: readScripts(root, files, lines),
    missingPaths: await findMissingPaths(root, files, lines),
  }
}

/** Keeps the first line each name appears on. */
function firstNamed(found: readonly MissingName[]): MissingName[] {
  const seen = new Map<string, MissingName>()
  for (const entry of found) {
    if (!seen.has(entry.name)) seen.set(entry.name, entry)
  }
  return [...seen.values()]
}

function namedScripts(lines: readonly BodyLine[]): MissingName[] {
  return firstNamed(
    lines.flatMap((line) => {
      const code = line.fenced
        ? [line.text]
        : [...line.text.matchAll(CODE_SPAN)].map((match) => match[1])
      return code
        .flatMap((span) => [...span.matchAll(SCRIPT_RUN)])
        .map((match) => match[1].replace(/[,;.)"']+$/, ''))
        .filter((name) => SCRIPT_NAME.test(name) && !SOURCE_FILE.test(name))
        .map((name) => ({ name, line: line.number }))
    }),
  )
}

/**
 * Looks each script up across every manifest in the project, since the file does
 * not say which folder a command runs in. One unreadable manifest leaves the
 * whole reading unread, as the missing name may be the one it holds.
 */
function readScripts(
  root: string,
  files: readonly string[],
  lines: readonly BodyLine[],
): ScriptsReading {
  const manifests = files.filter((file) => /(?:^|\/)package\.json$/.test(file))
  if (manifests.length === 0) {
    return { status: 'unread', reason: 'no-package-json' }
  }

  const known = new Set<string>()
  for (const file of manifests) {
    const names = scriptNames(join(root, file))
    if (names === undefined) {
      return { status: 'unread', reason: 'bad-package-json', file }
    }
    for (const name of names) known.add(name)
  }

  const missing = namedScripts(lines).filter(
    ({ name }) =>
      !known.has(name) &&
      !manifests.some((file) =>
        existsSync(join(root, dirname(file), 'node_modules', '.bin', name)),
      ),
  )
  return { status: 'read', missing }
}

function scriptNames(manifest: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(manifest, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const scripts = 'scripts' in parsed ? parsed.scripts : undefined
    return typeof scripts === 'object' && scripts !== null
      ? Object.keys(scripts)
      : []
  } catch {
    return undefined
  }
}

function keyPathEntries(lines: readonly BodyLine[]): MissingName[] {
  const entries: MissingName[] = []
  let inside = false

  for (const line of lines) {
    if (line.fenced) continue
    if (/^##? /.test(line.text)) inside = KEY_PATHS.test(line.text)
    if (!inside) continue

    const opening = line.text.match(ENTRY)?.[1]
    if (opening === undefined) continue
    const concrete = opening.replace(/`[^`]*<[^`]*`/g, '')
    for (const name of namedPaths(concrete)) {
      if (!name.startsWith('../')) entries.push({ name, line: line.number })
    }
  }

  return firstNamed(entries)
}

/**
 * Matches a path at any depth, since a project may name folders from its source
 * root. A gitignored path passes, as it is absent from a fresh clone by design.
 */
async function findMissingPaths(
  root: string,
  files: readonly string[],
  lines: readonly BodyLine[],
): Promise<MissingName[]> {
  const absent = keyPathEntries(lines).filter(({ name }) => {
    const bare = name.replace(/^\.\//, '').replace(/\/+$/, '')
    return (
      !existsSync(join(root, bare)) &&
      !files.some((file) => `/${file}/`.includes(`/${bare}/`))
    )
  })

  const ignored = await listIgnored(
    root,
    absent.map(({ name }) => name),
  )
  return absent.filter(({ name }) => !ignored.has(resolve(root, name)))
}
