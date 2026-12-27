import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gitEnv } from '@/git/env'
import { PROJECT_ROOT } from '@/roots/project'
import { readStamp, stampedChain } from '@/sync/stamp'
import { scriptAddress } from '@/tooling/disposition'
import { type Manifest, resolveChain } from '@/tooling/manifest'
import { resolveScript } from '@/tooling/package'
import { heldConfigs, scan } from '@/tooling/scan'

/** The stack holding the hooks, scripts, and configs an init lays down. */
const BASE_TOOLING = 'base'

/**
 * Why base tooling stays out of a project unless the operator asks for it. A `stack` is the one nearest
 * the project in the chain it already recorded, which is what a later tooling sync takes.
 */
export type LeaveReason = 'has-code' | 'unread' | { readonly stack: string }

export interface ProjectReading {
  /** Absent on a fresh project, the one state where a base sync can lose nothing. */
  readonly leave?: LeaveReason
  /**
   * The files and `package.json:<key>` scripts a base sync would replace.
   * Absent when the project could not be compared, which is not the same as none.
   */
  readonly replaces?: readonly string[]
}

const TEXT_AT_ROOT =
  /^(readme|licen[cs]e|copying)(-\w+)?(\.(md|txt|rst|adoc))?$/i
const GIT_FILE = /(^|\/)\.git(ignore|attributes|keep)$/

/**
 * Whether the target already has its own code, so `canon init` can leave its hooks and scripts alone.
 * Every failed read lands on a `leave` reason, since a project taken for fresh by mistake loses files.
 */
export function readProject(target: string): ProjectReading {
  const chain = resolveChain(PROJECT_ROOT, BASE_TOOLING)
  const replaces = readReplaced(chain, target)
  const leave = readLeave(target, replaces)

  return {
    ...(leave === undefined ? {} : { leave }),
    ...(replaces === undefined ? {} : { replaces }),
  }
}

function readLeave(
  target: string,
  replaces: readonly string[] | undefined,
): LeaveReason | undefined {
  const recorded = stampedChain(readStamp(target), 'tooling')
  if (recorded.includes(BASE_TOOLING)) return { stack: recorded[0] }
  if (replaces === undefined) return 'unread'
  if (replaces.length > 0) return 'has-code'

  const committed = committedFiles(target)
  if (committed === undefined) return 'unread'
  return committed.some(isCode) ? 'has-code' : undefined
}

/** Undefined when the comparison throws, as on a folder sitting where a config belongs. */
function readReplaced(
  chain: readonly Manifest[],
  target: string,
): string[] | undefined {
  try {
    const result = scan(chain, target)
    const held = new Set(heldConfigs(result, new Set(), chain, target))

    return [
      ...result.configs
        .filter((entry) => entry.state === 'drifted' && !held.has(entry))
        .map((entry) => entry.dest),
      // A sync fills a plain script only where it is missing, so an override alone replaces one.
      ...result.scripts
        .filter(
          ({ key, state }) =>
            state === 'drifted' && resolveScript(chain, key)?.override === true,
        )
        .map(({ key }) => scriptAddress(key)),
    ]
  } catch {
    return undefined
  }
}

function isCode(path: string): boolean {
  return !TEXT_AT_ROOT.test(path) && !GIT_FILE.test(path)
}

/**
 * The files the last commit holds under the target, none where there is no commit or no repository, and
 * undefined where git cannot say.
 */
function committedFiles(target: string): string[] | undefined {
  if (git(target, 'rev-parse', '--is-inside-work-tree') !== 'true') {
    return hasGitAbove(target) ? undefined : []
  }

  if (git(target, 'rev-parse', '--verify', '--quiet', 'HEAD') === undefined) {
    // A broken branch fails the same read as one with no commit, and only the second still names its branch.
    return git(target, 'symbolic-ref', '--quiet', 'HEAD') === undefined
      ? undefined
      : []
  }

  return git(target, 'ls-tree', '-r', '-z', '--name-only', 'HEAD')
    ?.split('\0')
    .filter(Boolean)
}

/** Tells a folder outside any repository from one whose repository git refused to read. */
function hasGitAbove(target: string): boolean {
  let dir = resolve(target)
  while (!existsSync(join(dir, '.git'))) {
    const parent = dirname(dir)
    if (parent === dir) return false
    dir = parent
  }
  return true
}

function git(target: string, ...args: string[]): string | undefined {
  try {
    const result = Bun.spawnSync(['git', '-C', target, ...args], {
      env: gitEnv(),
      stdout: 'pipe',
      stderr: 'ignore',
    })
    return result.exitCode === 0 ? result.stdout.toString().trim() : undefined
  } catch {
    return undefined
  }
}
