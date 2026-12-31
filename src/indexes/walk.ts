import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { listIgnored } from '@/git/ignore'

const INDEX_FILE = 'index.md'

const PRUNED_SEGMENTS = ['node_modules', '.git']

function isPruned(relativePath: string): boolean {
  return relativePath
    .split('/')
    .some((segment) => PRUNED_SEGMENTS.includes(segment))
}

/**
 * Lists every folder index under `root`, ignored ones included. Vendored and
 * git trees are pruned by path segment, since `Bun.Glob` has no exclude.
 */
export async function scanIndexes(root: string): Promise<string[]> {
  const glob = new Bun.Glob(`**/${INDEX_FILE}`)
  const candidates: string[] = []

  for await (const rel of glob.scan({
    cwd: root,
    onlyFiles: true,
    dot: true,
  })) {
    if (isPruned(rel)) continue
    candidates.push(resolve(root, rel))
  }
  return candidates.sort()
}

/**
 * Lists every folder index under `root` that git does not ignore, so a
 * project's `.gitignore` governs.
 */
export async function listIndexes(root: string): Promise<string[]> {
  const candidates = await scanIndexes(root)
  const ignored = await listIgnored(root, candidates)
  if (ignored.size === 0) return candidates

  return candidates.filter((path) => !ignored.has(path))
}

/**
 * Reports whether git ignores `path`. Positional regen reaches an ignored
 * folder and staging there always fails, so the caller checks first and skips
 * the attempt rather than warning on a no-op.
 */
export async function isIgnored(root: string, path: string): Promise<boolean> {
  const ignored = await listIgnored(root, [resolve(path)])
  return ignored.has(resolve(path))
}

/**
 * Walks up from `path` to the nearest folder holding an index, stopping at
 * `root`. Returns undefined when the path escapes the boundary or nothing
 * indexed is found.
 */
export function findIndexedAncestor(
  path: string,
  root: string,
): string | undefined {
  if (!existsSync(path)) return undefined

  const rootAbs = resolve(root)
  let dir = statSync(path).isDirectory()
    ? resolve(path)
    : dirname(resolve(path))

  while (isWithin(dir, rootAbs)) {
    if (existsSync(`${dir}/${INDEX_FILE}`)) return dir
    if (dir === rootAbs) return undefined
    dir = dirname(dir)
  }

  return undefined
}

/**
 * Why a path led to no index. Only `file-not-indexed` is routine, since a
 * commit hook passes every staged file whether or not an index covers it.
 */
export type UnresolvedReason =
  | 'missing'
  | 'outside-root'
  | 'folder-not-indexed'
  | 'file-not-indexed'

export type IndexLocation =
  | { readonly dir: string }
  | { readonly reason: UnresolvedReason }

/** Finds the indexed folder `path` belongs to, spelled under `root`, or says why there is none. */
export function locateIndexedFolder(path: string, root: string): IndexLocation {
  if (!hasEntry(path)) return { reason: 'missing' }

  const isFolder = existsSync(path) && statSync(path).isDirectory()
  const start = respellUnder(isFolder ? path : dirname(path), root)
  if (start === undefined) return { reason: 'outside-root' }

  const dir = findIndexedAncestor(start, root)
  if (dir !== undefined) return { dir }

  return { reason: isFolder ? 'folder-not-indexed' : 'file-not-indexed' }
}

/** Counts a link whose target is gone as present, since git still commits it. */
function hasEntry(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * Spells an existing folder as a path under `root`, or returns undefined when
 * it lies outside. The two can name one place through different symlinks, so
 * the real paths are compared where the given ones disagree.
 */
function respellUnder(folder: string, root: string): string | undefined {
  const folderAbs = resolve(folder)
  const rootAbs = resolve(root)
  if (isWithin(folderAbs, rootAbs)) return folderAbs

  const folderReal = realpathSync(folderAbs)
  const rootReal = realpathSync(rootAbs)
  if (!isWithin(folderReal, rootReal)) return undefined

  return join(rootAbs, relative(rootReal, folderReal))
}

function isWithin(path: string, root: string): boolean {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

export { INDEX_FILE, PRUNED_SEGMENTS }
