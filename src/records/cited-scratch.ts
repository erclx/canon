import type { Dirent } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, posix, relative } from 'node:path'
import { candidateFolders } from '@/records/backup'
import { LEGACY_SCRATCH_REL, recordDir } from '@/roots/record'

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
 * Each spelling scratch has had, with the rest of the line up to a backtick. The rest sits in a
 * lookahead so a second path on the same line still matches.
 */
const CITATION = new RegExp(
  `(?:\\.canon/tmp|${LEGACY_SCRATCH_REL.replaceAll('.', '\\.')})/(?=([^\\n\`]*)(\`?))`,
  'g',
)

/** Where a path ends in prose, a line reference and an anchor included. */
const PATH_RUN = /^[^\s'"()|,;:#]*/

/** A path carrying one of these describes a folder pattern, so it names nothing on disk. */
const PLACEHOLDER = /[<*${]/

/** The path one citation names, relative to scratch, or undefined when it names no entry. */
function toScratchPath(raw: string): string | undefined {
  // Bold markup closing on a name reads as a wildcard otherwise.
  const unwrapped = raw.replace(/(?<=[^/*])\*+$/, '')
  if (PLACEHOLDER.test(unwrapped)) return undefined

  const path = posix
    .normalize(unwrapped.replace(/[.!?\]>}]+$/, ''))
    .replace(/^\/+|\/+$/g, '')
  return path === '' || path === '.' || path.startsWith('..') ? undefined : path
}

/**
 * Reads a code span whole beside its first run, since a name may hold a space and a span may
 * hold a command. The extra spelling is harmless, as it matches no entry unless one has that name.
 */
function scratchPathsIn(text: string): Set<string> {
  const found = new Set<string>()
  for (const [, rest, close] of text.matchAll(CITATION)) {
    const spellings = [PATH_RUN.exec(rest)?.[0] ?? '']
    if (close !== '') spellings.push(rest)
    for (const spelling of spellings) {
      const path = toScratchPath(spelling)
      if (path !== undefined) found.add(path)
    }
  }
  return found
}

/**
 * Every path under the scratch folder that a markdown record names, relative to that folder,
 * mapped to the records naming it, sorted and relative to `root`. A record is any markdown file
 * in a folder `canon records push` backs up, an archived one included.
 */
export async function citedScratch(
  root: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const folders = await Promise.all(
    candidateFolders(root).map((folder) =>
      markdownUnder(recordDir(root, folder)),
    ),
  )
  const records = folders.flat().sort()
  const texts = await Promise.all(records.map(readRecord))

  const cited = new Map<string, string[]>()
  records.forEach((record, index) => {
    for (const path of scratchPathsIn(texts[index])) {
      const naming = cited.get(path) ?? []
      naming.push(relative(root, record))
      cited.set(path, naming)
    }
  })
  return cited
}
