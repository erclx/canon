import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Types release-please cuts a release for. A breaking marker bumps whatever
 * type carries it, so `checkReleaseType` reads the bang beside this list.
 */
const BUMPING_TYPES: ReadonlySet<string> = new Set(['feat', 'fix', 'perf'])

/**
 * Top-level folders a project's tests, scripts, and end to end runs live in.
 * `.github` stays out, since a workflow fix can change what a user downloads.
 */
const DEV_FOLDERS: ReadonlySet<string> = new Set([
  'e2e',
  'test',
  'tests',
  'scripts',
])

const TEST_FILE = /\.test\.[^/]+$/
const TITLE_TYPE = /^([a-z]+)(?:\([^)]*\))?(!)?: /

const RELEASE_CONFIG = 'release-please-config.json'

export interface ReleaseTypeReading {
  /** The title's conventional type, or null when the title has no such shape. */
  readonly type: string | null
  readonly bumping: boolean
  /** A bumping title whose every changed file is dev or release-excluded. */
  readonly warned: boolean
}

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`)
}

function isDevPath(path: string, excludes: readonly string[]): boolean {
  const top = path.split('/')[0] ?? ''
  return (
    DEV_FOLDERS.has(top) ||
    TEST_FILE.test(path) ||
    excludes.some((prefix) => isUnder(path, prefix))
  )
}

/**
 * Reads whether a title's type cuts a release over a changed set that ships
 * nothing a user receives. It warns rather than fails, since the type is the
 * author's judgment and a dev-only `feat` can be right for a shipped tool.
 */
export function checkReleaseType(
  title: string,
  changed: readonly string[],
  excludes: readonly string[],
): ReleaseTypeReading {
  const match = TITLE_TYPE.exec(title)
  if (match === null) return { type: null, bumping: false, warned: false }

  const [, type, bang] = match
  const bumping = BUMPING_TYPES.has(type) || bang !== undefined
  const warned =
    bumping &&
    changed.length > 0 &&
    changed.every((path) => isDevPath(path, excludes))

  return { type, bumping, warned }
}

function trimSlashes(path: string): string {
  return path.replace(/^\.\/|\/+$/g, '')
}

/**
 * Every `exclude-paths` entry in the root release-please config, joined onto
 * its package path. An absent or unreadable config reads as no excludes, since
 * the fixed dev folders still give the check a reading.
 */
export function readReleaseExcludes(root: string): string[] {
  let config: unknown
  try {
    config = JSON.parse(readFileSync(join(root, RELEASE_CONFIG), 'utf8'))
  } catch {
    return []
  }

  if (typeof config !== 'object' || config === null) return []
  const packages = (config as Record<string, unknown>).packages
  if (typeof packages !== 'object' || packages === null) return []

  const excludes: string[] = []
  for (const [packagePath, entry] of Object.entries(packages)) {
    if (typeof entry !== 'object' || entry === null) continue
    const paths = (entry as Record<string, unknown>)['exclude-paths']
    if (!Array.isArray(paths)) continue

    const base = trimSlashes(packagePath)
    for (const path of paths) {
      if (typeof path !== 'string' || trimSlashes(path) === '') continue
      excludes.push(
        base === '' || base === '.'
          ? trimSlashes(path)
          : `${base}/${trimSlashes(path)}`,
      )
    }
  }
  return excludes
}
