import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { execaSync } from 'execa'
import { gitEnv } from '@/git/env'

/** Blob SHA to the newest commit whose post-image for that path held it. */
export type PathHistory = ReadonlyMap<string, string>

/** Source path relative to the toolkit root, to that path's known blobs. */
export type HistoryIndex = ReadonlyMap<string, PathHistory>

const EMPTY_BLOB = '0000000000000000000000000000000000000000'

/**
 * Git's own object name for a file's contents: sha1 over `blob <len>\0` and the bytes, computed
 * here to avoid a process per file. A repository normalizing line endings stores a blob the working
 * tree never holds, so it matches nothing and the file is unattributed.
 */
export function gitBlobHash(content: Buffer): string {
  const header = Buffer.from(`blob ${content.length}\0`, 'utf8')
  return createHash('sha1').update(header).update(content).digest('hex')
}

/**
 * Reads `--raw` log output into blob-to-commit maps, one per path. Input is newest first, so the
 * first commit naming a blob is kept and an existing key is never overwritten.
 */
export function parseRawLog(output: string): HistoryIndex {
  const index = new Map<string, Map<string, string>>()
  let commit = ''

  for (const line of output.split('\n')) {
    if (line === '') continue

    if (!line.startsWith(':')) {
      commit = line.trim()
      continue
    }

    const [meta, path] = line.split('\t')
    if (path === undefined || commit === '') continue

    const blob = meta.trim().split(/\s+/)[3]
    if (blob === undefined || blob === EMPTY_BLOB) continue

    const blobs = index.get(path) ?? new Map<string, string>()
    if (!blobs.has(blob)) blobs.set(blob, commit)
    index.set(path, blobs)
  }

  return index
}

/**
 * Every historical version of the given toolkit-relative paths, or `undefined` when this toolkit has
 * no history, as a registry install ships without `.git`. Renames are disabled so a raw line
 * always carries exactly one path.
 */
export function readHistoryIndex(
  toolkitRoot: string,
  paths: readonly string[],
): HistoryIndex | undefined {
  if (paths.length === 0) return new Map()

  const result = execaSync(
    'git',
    [
      '-C',
      toolkitRoot,
      'log',
      '--all',
      '--raw',
      '--no-renames',
      '--no-abbrev',
      '--relative',
      '--format=%H',
      '--',
      ...paths.map(toRepoPath),
    ],
    { reject: false, env: gitEnv(), extendEnv: false },
  )

  return result.exitCode === 0 ? parseRawLog(result.stdout) : undefined
}

/**
 * Where the publish job writes the seed history a registry install reads in place of git, relative to
 * the toolkit root. It is generated and gitignored, so only a published package carries it.
 */
export const SHIPPED_HISTORY_PATH = 'tooling/claude/seed-history.json'

const SHIPPED_HISTORY_VERSION = 1

/** The shipped index as JSON, carrying a version so a later shape reads as absent to this binary. */
export function serializeHistory(index: HistoryIndex): string {
  const paths: Record<string, Record<string, string>> = {}
  for (const [path, blobs] of index) paths[path] = Object.fromEntries(blobs)

  return `${JSON.stringify({ version: SHIPPED_HISTORY_VERSION, paths }, null, 2)}\n`
}

/**
 * The seed history the publish job shipped, or `undefined` when the file is absent, unparseable, or
 * of another version, so a damaged index degrades to no history rather than failing the report.
 */
export function readShippedHistory(
  toolkitRoot: string,
): HistoryIndex | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(
      readFileSync(join(toolkitRoot, SHIPPED_HISTORY_PATH), 'utf8'),
    )
  } catch {
    return undefined
  }

  if (!isRecord(parsed) || parsed.version !== SHIPPED_HISTORY_VERSION) {
    return undefined
  }
  if (!isRecord(parsed.paths)) return undefined

  const index = new Map<string, PathHistory>()
  for (const [path, blobs] of Object.entries(parsed.paths)) {
    if (!isRecord(blobs)) return undefined

    const history = new Map<string, string>()
    for (const [blob, commit] of Object.entries(blobs)) {
      if (typeof commit !== 'string') return undefined
      history.set(blob, commit)
    }
    index.set(path, history)
  }

  return index
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Git prints and accepts posix separators on every platform, so a Windows
 * caller's `relative()` output has to be converted before it can match a path
 * the log emitted.
 */
export function toRepoPath(path: string): string {
  return path.split(sep).join('/')
}

/**
 * The commit whose version of `sourceRel` matches what sits at `installedPath`. A match proves the
 * file is untouched since install, and no match is a local edit that stays unattributed.
 */
export function findInstalledOrigin(
  index: HistoryIndex,
  sourceRel: string,
  installedPath: string,
): string | undefined {
  const blobs = index.get(toRepoPath(sourceRel))
  if (blobs === undefined) return undefined

  return blobs.get(gitBlobHash(readFileSync(installedPath)))
}
