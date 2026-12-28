import type { Dirent } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, posix, relative } from 'node:path'
import { EXCLUDED_ENTRIES } from '@/records/backup'
import {
  CREATION_ROOT,
  isRecordEntry,
  LEGACY_SCRATCH_REL,
  RECORD_ROOTS,
  type RecordRoot,
  SCRATCH,
} from '@/roots/record'

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function listFolder(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

/** Installed packages and clone internals inside a record folder hold no record of this project. */
const UNREAD_FOLDERS: readonly string[] = ['node_modules', '.git']

async function markdownUnder(dir: string): Promise<string[]> {
  const entries = await listFolder(dir)
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        return UNREAD_FOLDERS.includes(entry.name) ? [] : markdownUnder(path)
      }
      return entry.isFile() && entry.name.endsWith('.md') ? [path] : []
    }),
  )
  return nested.flat()
}

/** Any other read failure propagates, since an unread record would leave its files unheld. */
async function readRecord(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isMissing(error)) return ''
    throw error
  }
}

/**
 * Each spelling scratch has had, or a relative climb, with the rest of the line up to a backtick.
 * The rest sits in a lookahead so a second path on the same line still matches.
 */
const CITATION = new RegExp(
  `(?:(?<named>\\.canon/tmp|${LEGACY_SCRATCH_REL.replaceAll('.', '\\.')})/|(?<climb>(?:\\.\\./)+))(?=([^\\n\`]*)(\`?))`,
  'g',
)

/** Where a path ends in prose, a line reference, an anchor, and a bracket included. */
const PATH_RUN = /^[^\s'"()|,;:#[\]>&?!\u2026\u2013\u2014\u2018-\u201d]*/

/** Markup that can touch a path, spelled out so a `<slug>` placeholder is never read as a tag. */
const HTML_TAG =
  /<(?:[/!]|(?:br|wbr|hr|sup|sub|code|kbd|em|strong|span|img|del|ins|small|mark|td|th|tr|li|div)\b)/

/** Closing markup and punctuation, which only follows a name and never a slash. */
const TRAILING_MARKS = /(?<=[\p{L}\p{N}])[^\p{L}\p{N}/]+$/u

/** Whether emphasis opened on the line ahead of a path, where a later `*` closes it. */
function isEmphasized(lineBefore: string): boolean {
  const prose = lineBefore.replace(/`[^`]*`/g, '').replace(/^\s*\*\s/, '')
  if (prose.includes('`')) return false
  return (prose.match(/\*+/g) ?? []).length % 2 === 1
}

function decoded(run: string): string {
  try {
    return decodeURIComponent(run)
  } catch {
    return run
  }
}

/**
 * The path a run names, or undefined for a folder pattern. A wildcard beside other text, as in
 * `shots/failed-*.png`, names real files, so it answers the folder they sit in.
 */
function withoutPattern(run: string): string | undefined {
  if (/[<$]/.test(run)) return undefined

  const segments = run.split('/')
  const wild = segments.findIndex((segment) => /[*{]/.test(segment))
  if (wild === -1) return run

  const beside = segments[wild].replace(/\{[^}]*\}?/g, '')
  return /[\p{L}\p{N}]/u.test(beside)
    ? segments.slice(0, wild).join('/')
    : undefined
}

/**
 * Every reading of one citation, since a path in prose has no fixed end. An extra reading is
 * harmless, as it matches no entry unless one has that name, and a missed one offers the entry.
 */
function readingsOf(
  rest: string,
  isClosed: boolean,
  isBold: boolean,
): string[] {
  const line = rest.split(HTML_TAG)[0]
  const run = PATH_RUN.exec(line)?.[0] ?? ''
  const plain = (isBold ? run.split('*')[0] : run).replace(/\\(?=\W|_)/g, '')

  return [
    plain,
    plain.replace(TRAILING_MARKS, ''),
    decoded(plain),
    // A code span whole, since a name may hold a space.
    ...(isClosed ? [line] : []),
  ]
}

/** The scratch folders a project-relative path can sit under, the retired one included. */
const SCRATCH_PREFIXES = ['.canon/tmp/', `${LEGACY_SCRATCH_REL}/`] as const

/** A project-relative path made relative to scratch, or undefined outside it. */
function insideScratch(path: string): string | undefined {
  const normal = posix.normalize(path).replace(/\/+$/, '')
  const prefix = SCRATCH_PREFIXES.find((at) => normal.startsWith(at))
  return prefix === undefined ? undefined : normal.slice(prefix.length)
}

/** The scratch paths a record names. `folder` is its own, which a relative path climbs from. */
function scratchPathsIn(text: string, folder: string): Set<string> {
  const found = new Set<string>()
  for (const match of text.matchAll(CITATION)) {
    const [, , , rest, close] = match
    const lineStart = text.lastIndexOf('\n', match.index - 1) + 1
    const isBold = isEmphasized(text.slice(lineStart, match.index))
    const base = match.groups?.climb
      ? `${folder}/${match.groups.climb}`
      : SCRATCH_PREFIXES[0]

    for (const reading of readingsOf(rest, close !== '', isBold)) {
      const named = withoutPattern(reading)
      const path = named && insideScratch(`${base}${named}`)
      if (path) found.add(path)
    }
  }
  return found
}

/**
 * The record folders at both roots. A half-moved project holds some at each, and reading one
 * root alone would offer what the other's records name.
 */
async function recordFolders(root: string): Promise<string[]> {
  const perRoot = await Promise.all(
    RECORD_ROOTS.map(async (at) => {
      const entries = await listFolder(join(root, at))
      return entries
        .filter(
          (entry) => entry.isDirectory() && isRecordFolder(at, entry.name),
        )
        .map((entry) => join(root, at, entry.name))
    }),
  )
  return perRoot.flat()
}

/** The older root also holds rules and skills, so a folder there counts by name. */
function isRecordFolder(at: RecordRoot, name: string): boolean {
  if (
    name === SCRATCH ||
    (EXCLUDED_ENTRIES as readonly string[]).includes(name)
  )
    return false
  return at === CREATION_ROOT || isRecordEntry(name)
}

/**
 * Every path under the scratch folder that a markdown record names, relative to that folder,
 * mapped to the records naming it, sorted and relative to `root`. A record is any markdown file
 * in a record folder, an archived one included.
 */
export async function citedScratch(
  root: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const folders = await Promise.all(
    (await recordFolders(root)).map(markdownUnder),
  )
  const records = folders
    .flat()
    .map((path) => relative(root, path))
    .sort()
  const texts = await Promise.all(
    records.map((record) => readRecord(join(root, record))),
  )

  const cited = new Map<string, string[]>()
  records.forEach((record, index) => {
    for (const path of scratchPathsIn(texts[index], dirname(record))) {
      const naming = cited.get(path) ?? []
      naming.push(record)
      cited.set(path, naming)
    }
  })
  return cited
}
