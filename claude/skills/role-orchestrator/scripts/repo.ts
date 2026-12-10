// Shared by the poll and the watch. Imports are `node:` builtins only, since
// the plugin ships `claude/` alone and a cached plugin root carries no
// `node_modules`.
import { spawn, spawnSync } from 'node:child_process'

export interface RunResult {
  isOk: boolean
  stdout: string
}

/**
 * How long one command may run before it is killed and read as failed. A
 * background wait has no caller to cut a hung `git fetch` or `gh api` off, so
 * without this bound one stalled read would hold the wait past its cap.
 */
export const RUN_TIMEOUT_MS = 60_000

/** Runs a command to completion. A command that cannot start reads as failed. */
export const run = (command: string, args: string[]): RunResult => {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: RUN_TIMEOUT_MS,
  })

  return { isOk: result.status === 0, stdout: result.stdout ?? '' }
}

/** `run` without blocking, so reads for several pull requests overlap. */
export const runAsync = (
  command: string,
  args: string[],
  timeoutMs = RUN_TIMEOUT_MS,
): Promise<RunResult> =>
  new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: timeoutMs,
    })
    let stdout = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.on('error', () => resolve({ isOk: false, stdout: '' }))
    child.on('close', (status) => resolve({ isOk: status === 0, stdout }))
  })

/**
 * Maps every item with at most `limit` in flight, keeping results in input
 * order, so output stays stable however the reads finish.
 */
export const mapPool = async <T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = Array.from({ length: items.length })
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await map(items[index] as T)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )

  return results
}

/**
 * The main worktree root rather than the current one, so a script started from
 * a linked worktree reads the same repository and state as one started from
 * main.
 */
export const mainRoot = (): null | string => {
  const listed = run('git', ['worktree', 'list', '--porcelain'])
  if (!listed.isOk) return null

  const first = listed.stdout
    .split('\n')
    .find((line) => line.startsWith('worktree '))

  return first === undefined ? null : first.slice('worktree '.length)
}

/** The repository `.git` path, which is the field a session roster row carries. */
export const gitPath = (root: string): string => `${root}/.git`

/**
 * The base ref is read rather than assumed, since this ships to projects that
 * do not all call it `main`. A wrong base is not a visible failure: merge-tree
 * reports every pull request as conflicted against a ref that does not resolve.
 */
export const baseRef = (): string => {
  const symbolic = run('git', [
    'symbolic-ref',
    '--quiet',
    '--short',
    'refs/remotes/origin/HEAD',
  ])
  const ref = symbolic.stdout.trim()
  if (symbolic.isOk && ref !== '') return ref

  const repo = run('gh', [
    'api',
    'repos/{owner}/{repo}',
    '--jq',
    '.default_branch',
  ])
  const name = repo.isOk ? repo.stdout.trim() : ''

  return `origin/${name === '' ? 'main' : name}`
}

export const baseBranch = (ref: string): string =>
  ref.startsWith('origin/') ? ref.slice('origin/'.length) : ref

/**
 * The record a `canon` verb printed under `--json`, read off the last line of
 * stdout. Undefined when none printed, which is how a binary older than the
 * verb answers, so a caller can fall back rather than read it as a refusal.
 */
export const verbRecord = (
  stdout: string,
): Record<string, unknown> | undefined => {
  const last = stdout.trimEnd().split('\n').at(-1) ?? ''
  try {
    const parsed: unknown = JSON.parse(last)
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

export interface OpenPull {
  headRef: string
  number: number
  title: string
}

/** What `canon pr list` answered: the open pull requests, a refusal, or no record at all. */
export type OpenPullsRead =
  | { kind: 'absent' }
  | { kind: 'read'; pulls: OpenPull[] }
  | { kind: 'refused' }

/**
 * The open pull requests through `canon pr list`, which reads each page through
 * the etag store. A record carrying no `pulls` array is a refusal, since any
 * list read off it would report an open pull request as gone.
 */
export const readOpenPulls = (): OpenPullsRead => {
  const record = verbRecord(run('canon', ['pr', 'list', '--json']).stdout)
  if (record === undefined) return { kind: 'absent' }
  if (!Array.isArray(record.pulls)) return { kind: 'refused' }

  const pulls: OpenPull[] = []
  for (const pull of record.pulls as unknown[]) {
    if (typeof pull !== 'object' || pull === null) return { kind: 'refused' }
    const { headRef, number, title } = pull as Record<string, unknown>
    if (typeof number !== 'number') return { kind: 'refused' }
    pulls.push({
      headRef: typeof headRef === 'string' ? headRef : '',
      number,
      title: typeof title === 'string' ? title : '',
    })
  }

  return { kind: 'read', pulls }
}
