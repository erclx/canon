import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { $ } from 'bun'
import { gitEnv } from '@/git/env'
import { listChangedFiles, resolveBaseRef } from '@/git/files'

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
  /** Changed files the release tool skips, each under an excluded folder. */
  readonly excluded: readonly string[]
  /** Changed files users never receive that the release tool still counts. */
  readonly dev: readonly string[]
  /** Whether the release tool would list the change under this title. */
  readonly counted: boolean
}

/** Matches the way release-please does, on a folder prefix and never a file. */
function isExcluded(path: string, excludes: readonly string[]): boolean {
  return excludes.some((prefix) => path.startsWith(`${prefix}/`))
}

function isDevPath(path: string, excludes: readonly string[]): boolean {
  const top = path.split('/')[0] ?? ''
  return DEV_FOLDERS.has(top) || TEST_FILE.test(path) || excludes.includes(path)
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
  const excluded = changed.filter((path) => isExcluded(path, excludes))
  const dev = changed.filter(
    (path) => !isExcluded(path, excludes) && isDevPath(path, excludes),
  )

  const match = TITLE_TYPE.exec(title)
  if (match === null) {
    return {
      type: null,
      bumping: false,
      warned: false,
      excluded,
      dev,
      counted: false,
    }
  }

  const [, type, bang] = match
  const bumping = BUMPING_TYPES.has(type) || bang !== undefined
  const warned =
    bumping &&
    changed.length > 0 &&
    excluded.length + dev.length === changed.length
  const counted = bumping && excluded.length < changed.length

  return { type, bumping, warned, excluded, dev, counted }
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

/**
 * Why the scan gave no release-type reading. Each names a missing input rather
 * than a pass, so a reader of the record cannot take a skip for a clean title.
 */
export type ReleaseTypeSkip =
  | 'no-title'
  | 'release'
  | 'no-pull-request'
  | 'other-branch'
  | 'no-base'
  | 'unreadable-changes'

export type ReleaseTypeRecord =
  | ({ readonly checked: true } & ReleaseTypeReading)
  | { readonly checked: false; readonly skipped: ReleaseTypeSkip }

export interface ReleaseTypeInput {
  readonly title: string
  /** Whether a `--head` flag or an event payload names the pull request. */
  readonly namesPullRequest: boolean
  /** The `--head` flag alone, since a CI checkout sits on a detached merge commit. */
  readonly headFlag?: string
  readonly isRelease: boolean
}

async function git(
  cwd: string,
  args: readonly string[],
): Promise<string | undefined> {
  const result = await $`git -C ${cwd} ${args}`.env(gitEnv()).quiet().nothrow()
  return result.exitCode === 0 ? result.text().trim() : undefined
}

/**
 * Grades the title's type against the checkout's changes since the trunk,
 * skipping a `--head` naming another branch, whose tree is not the checkout.
 */
export async function readReleaseType(
  cwd: string,
  input: ReleaseTypeInput,
): Promise<ReleaseTypeRecord> {
  if (input.title === '') return { checked: false, skipped: 'no-title' }
  if (input.isRelease) return { checked: false, skipped: 'release' }
  if (!input.namesPullRequest) {
    return { checked: false, skipped: 'no-pull-request' }
  }

  const root = await git(cwd, ['rev-parse', '--show-toplevel'])
  if (root === undefined) return { checked: false, skipped: 'no-base' }

  if (input.headFlag !== undefined) {
    const branch = await git(root, ['branch', '--show-current'])
    if (branch !== input.headFlag) {
      return { checked: false, skipped: 'other-branch' }
    }
  }

  const base = await resolveBaseRef(root)
  if (base === undefined) return { checked: false, skipped: 'no-base' }

  const changed = await listChangedFiles(root, base)
  if (changed === undefined) {
    return { checked: false, skipped: 'unreadable-changes' }
  }

  return {
    checked: true,
    ...checkReleaseType(input.title, changed, readReleaseExcludes(root)),
  }
}
