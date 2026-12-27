import { $ } from 'bun'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { gitEnv } from '@/git/env'
import { RETRY_WINDOW_MS } from '@/version/install-retry'

/**
 * Resolves the root of the checkout the caller is standing in, the linked
 * worktree when a session is inside one. The directory is an argument so an
 * injected root asks about that one.
 */
export async function currentWorktreeRoot(
  cwd: string = process.cwd(),
): Promise<string> {
  const result = await $`git -C ${cwd} rev-parse --show-toplevel`
    .env(gitEnv())
    .quiet()
    .nothrow()
  if (result.exitCode !== 0) return cwd

  return result.stdout.toString().trim() || cwd
}

/**
 * Resolves the root every shared-scratch folder lives under, the first entry of
 * `git worktree list` read from `cwd`. The file-editing tools refuse a main-root
 * path from a linked worktree, so a verb resolves it in-process.
 */
export async function mainWorktreeRoot(
  cwd: string = process.cwd(),
): Promise<string> {
  const result = await $`git -C ${cwd} worktree list --porcelain`
    .env(gitEnv())
    .quiet()
    .nothrow()
  if (result.exitCode !== 0) return cwd

  const line = result.stdout
    .toString()
    .split('\n')
    .find((entry) => entry.startsWith('worktree '))

  return line ? line.slice('worktree '.length).trim() : cwd
}

export interface WorktreeEntry {
  readonly path: string
  readonly branch: string | null
}

export interface RefReport {
  /** False when the ref read itself failed, so an empty `refs` says nothing about whether the branch exists. */
  readonly readable: boolean
  readonly refs: readonly string[]
}

/**
 * Reports which of the local head and the `origin` remote-tracking ref already
 * name a branch, separating an absent branch from a failed read. A ref path is a
 * pattern, so the over-match names a blocking branch.
 */
export async function branchRefs(
  branch: string,
  cwd: string = process.cwd(),
): Promise<RefReport> {
  // Every argument is interpolated, since Bun's shell parses the parentheses in `%(refname)`.
  const args = [
    '--format=%(refname)',
    `refs/heads/${branch}`,
    `refs/remotes/origin/${branch}`,
  ]

  const result = await $`git -C ${cwd} for-each-ref ${args}`
    .env(gitEnv())
    .quiet()
    .nothrow()
  if (result.exitCode !== 0) return { readable: false, refs: [] }

  return {
    readable: true,
    refs: result.stdout
      .toString()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  }
}

/**
 * Parses `git worktree list --porcelain`, which emits one block per worktree
 * separated by a blank line. A detached worktree carries no `branch` line,
 * reported here as `null` rather than a guessed name.
 */
export async function listWorktrees(
  cwd: string = process.cwd(),
): Promise<readonly WorktreeEntry[]> {
  const result = await $`git -C ${cwd} worktree list --porcelain`
    .env(gitEnv())
    .quiet()
    .nothrow()
  if (result.exitCode !== 0) return []

  const entries: WorktreeEntry[] = []
  let path: string | undefined
  let branch: string | null = null

  for (const line of result.stdout.toString().split('\n')) {
    if (line.startsWith('worktree ')) {
      if (path !== undefined) entries.push({ path, branch })
      path = line.slice('worktree '.length).trim()
      branch = null
      continue
    }

    if (line.startsWith('branch ')) {
      const ref = line.slice('branch '.length).trim()
      branch = ref.startsWith('refs/heads/')
        ? ref.slice('refs/heads/'.length)
        : ref
    }
  }

  if (path !== undefined) entries.push({ path, branch })

  return entries
}

/** What a fast-forward of the main worktree did, with a stable code per outcome. */
export type MainPull =
  | {
      readonly outcome: 'pulled'
      readonly reason: 'fast-forwarded' | 'up-to-date'
    }
  | {
      readonly outcome: 'skipped'
      readonly reason: 'not-a-repo' | 'linked-worktree' | 'off-trunk'
    }
  | {
      readonly outcome: 'refused'
      readonly reason: 'dirty-tree' | 'diverged' | 'pull-failed'
    }

/** The merge fires `post-merge`, whose CLI upgrade can wait out the whole install retry window. */
const PULL_TIMEOUT_MS = 120_000 + RETRY_WINDOW_MS

async function gitRead(
  cwd: string,
  args: readonly string[],
): Promise<string | undefined> {
  const result = await $`git -C ${cwd} ${args}`.env(gitEnv()).quiet().nothrow()
  return result.exitCode === 0 ? result.stdout.toString().trim() : undefined
}

/** The commit `cwd`'s worktree holds, or undefined when git cannot read it. */
export function readWorktreeHead(cwd: string): Promise<string | undefined> {
  return gitRead(cwd, ['rev-parse', 'HEAD'])
}

/** The worktree's own git directory and the one every worktree shares, or undefined outside a repository. */
async function gitDirs(
  cwd: string,
): Promise<{ readonly own: string; readonly common: string } | undefined> {
  const dirs = (
    await gitRead(cwd, [
      'rev-parse',
      '--path-format=absolute',
      '--git-dir',
      '--git-common-dir',
    ])
  )?.split('\n')
  const [own, common] = dirs ?? []
  return own === undefined || common === undefined
    ? undefined
    : { own: resolve(own), common: resolve(common) }
}

/**
 * Whether `cwd` sits in a linked worktree. A submodule reads false, though its
 * tree also sits apart from the root `git worktree list` names.
 */
export async function isLinkedWorktree(
  cwd: string = process.cwd(),
): Promise<boolean> {
  const dirs = await gitDirs(cwd)
  return dirs !== undefined && dirs.own !== dirs.common
}

const LOCK_RETRY_WAITS_MS: readonly number[] = [250, 1000]
const LOCK_ERROR = /cannot lock ref/

type Sleep = (ms: number) => Promise<void>

const realSleep: Sleep = (ms) => new Promise((done) => setTimeout(done, ms))

interface GitWriteResult {
  readonly ok: boolean
  readonly stderr: string
}

const STDERR_DRAIN_MS = 200

/**
 * Pins only the message language, so a hook keeps the caller's charset. `LC_ALL`
 * and `LANGUAGE` are dropped since either overrides `LC_MESSAGES`.
 */
function englishMessagesEnv(): Record<string, string> {
  const { LC_ALL: _all, LANGUAGE: _language, ...rest } = gitEnv()
  return { ...rest, LC_MESSAGES: 'C' }
}

/**
 * Runs a git write with its output on stderr, so a caller's stdout stays a clean
 * record, and returns that stderr in English for the retry to read. It ends at
 * git's exit plus a short drain, since a hook's child can hold the pipe open.
 */
function gitWrite(
  cwd: string,
  args: readonly string[],
): Promise<GitWriteResult> {
  return new Promise((done) => {
    const child = spawn('git', ['-C', cwd, ...args], {
      env: englishMessagesEnv(),
      stdio: ['ignore', 2, 'pipe'],
      timeout: PULL_TIMEOUT_MS,
    })
    const chunks: Buffer[] = []
    let settled = false
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      child.stderr?.destroy()
      done({ ok, stderr: Buffer.concat(chunks).toString() })
    }
    child.stderr?.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      process.stderr.write(chunk)
    })
    child.on('error', () => finish(false))
    child.on('exit', (code) => {
      setTimeout(() => finish(code === 0), STDERR_DRAIN_MS)
    })
    child.on('close', (code) => finish(code === 0))
  })
}

/**
 * Runs a git write, retrying it only while its stderr names a ref lock, which
 * a concurrent fetch or merge in the same checkout releases within moments.
 */
async function gitWriteRetryingLock(
  cwd: string,
  args: readonly string[],
  sleep: Sleep,
): Promise<boolean> {
  let result = await gitWrite(cwd, args)
  for (const wait of LOCK_RETRY_WAITS_MS) {
    if (result.ok || !LOCK_ERROR.test(result.stderr)) break
    await sleep(wait)
    result = await gitWrite(cwd, args)
  }
  return result.ok
}

/**
 * Fast-forwards the main worktree at `cwd` to its remote trunk, firing `post-merge`
 * as a hand pull does, and retries a fetch or merge that meets a ref lock. Every
 * outcome but `pulled` leaves the checkout as it was.
 */
export async function fastForwardMain(
  cwd: string,
  sleep: Sleep = realSleep,
): Promise<MainPull> {
  const dirs = await gitDirs(cwd)
  if (dirs === undefined) {
    return { outcome: 'skipped', reason: 'not-a-repo' }
  }
  if (dirs.own !== dirs.common) {
    return { outcome: 'skipped', reason: 'linked-worktree' }
  }

  const remoteHead = await gitRead(cwd, [
    'symbolic-ref',
    '--short',
    'refs/remotes/origin/HEAD',
  ])
  const trunk = remoteHead?.replace(/^origin\//, '') || 'main'
  const branch = await gitRead(cwd, ['branch', '--show-current'])
  if (branch !== trunk) return { outcome: 'skipped', reason: 'off-trunk' }

  const status = await gitRead(cwd, [
    'status',
    '--porcelain',
    '--untracked-files=no',
  ])
  if (status === undefined) return { outcome: 'refused', reason: 'pull-failed' }
  if (status !== '') return { outcome: 'refused', reason: 'dirty-tree' }

  const fetched = await gitWriteRetryingLock(
    cwd,
    ['fetch', '--quiet', 'origin', trunk],
    sleep,
  )
  if (!fetched) {
    return { outcome: 'refused', reason: 'pull-failed' }
  }
  const remote = `refs/remotes/origin/${trunk}`
  const [local, upstream] = await Promise.all([
    gitRead(cwd, ['rev-parse', 'HEAD']),
    gitRead(cwd, ['rev-parse', remote]),
  ])
  if (local === undefined || upstream === undefined) {
    return { outcome: 'refused', reason: 'pull-failed' }
  }
  if (local === upstream) return { outcome: 'pulled', reason: 'up-to-date' }

  const isBehind =
    await $`git -C ${cwd} merge-base --is-ancestor HEAD ${remote}`
      .env(gitEnv())
      .quiet()
      .nothrow()
  if (isBehind.exitCode !== 0) return { outcome: 'refused', reason: 'diverged' }

  const merged = await gitWriteRetryingLock(
    cwd,
    ['merge', '--ff-only', '--quiet', remote],
    sleep,
  )
  if (merged) {
    return { outcome: 'pulled', reason: 'fast-forwarded' }
  }
  // The `post-merge` hook runs inside the timed merge, so a kill can land after HEAD moved.
  return (await gitRead(cwd, ['rev-parse', 'HEAD'])) === upstream
    ? { outcome: 'pulled', reason: 'fast-forwarded' }
    : { outcome: 'refused', reason: 'pull-failed' }
}
