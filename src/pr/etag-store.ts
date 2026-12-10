/**
 * A per-machine store of the etag and body each `gh api` GET last returned, so
 * a later identical read can ask GitHub whether it changed and pay nothing for
 * a `304`. GitHub's etag comparison decides every answer: the store only holds
 * the body GitHub says is still current, and its key decides the hit rate,
 * never whether a body is served.
 */
import { createHash, randomBytes } from 'node:crypto'
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Bumped when the entry shape changes, so an older canon's entry is never served. */
const ENTRY_VERSION = 1

/** An entry no read has replaced for this long is pruned, since its resource has likely gone quiet. */
export const ETAG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface StoredRead {
  readonly etag: string
  readonly body: string
}

/** The parts of a GET that pick its stored entry. */
export interface ReadKey {
  /** `GH_HOST`, empty for github.com. */
  readonly host: string
  /** The repository `{owner}/{repo}` resolves to, empty when the path names none. */
  readonly repo: string
  readonly path: string
  /** Every request header, so an accept header asking for a diff never serves the JSON body. */
  readonly headers: readonly string[]
}

/** The store folder: the user's cache, since every repository's sessions share the account's quota. */
export function etagStoreDir(env: NodeJS.ProcessEnv = process.env): string {
  const cache =
    env.XDG_CACHE_HOME !== undefined && env.XDG_CACHE_HOME !== ''
      ? env.XDG_CACHE_HOME
      : join(env.HOME ?? homedir(), '.cache')
  return join(cache, 'canon', 'gh-etags')
}

export function storeKey(key: ReadKey): string {
  const headers = [...key.headers].map((h) => h.toLowerCase()).sort()
  return createHash('sha256')
    .update(JSON.stringify([key.host, key.repo, key.path, headers]))
    .digest('hex')
}

/**
 * The path and headers of a plain `gh api` GET, or undefined for any call the
 * store must not serve: a write, a filter or a pager whose body a `304` cannot
 * rebuild, the free `rate_limit` read, or a flag this reader does not know.
 */
export function storableRead(
  args: readonly string[],
): { readonly path: string; readonly headers: readonly string[] } | undefined {
  if (args[0] !== 'api') return undefined
  let path: string | undefined
  const headers: string[] = []
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-H' || arg === '--header') {
      const value = args[++i]
      if (value === undefined) return undefined
      headers.push(value)
    } else if (arg === '-X' || arg === '--method') {
      if (args[++i]?.toUpperCase() !== 'GET') return undefined
    } else if (arg.startsWith('-') || path !== undefined) {
      return undefined
    } else {
      path = arg
    }
  }
  if (path === undefined || /^\/?rate_limit\b/.test(path)) return undefined
  return { path, headers }
}

/** The stored entry, or undefined when it is absent, torn, or written by another entry version. */
export async function readStored(
  dir: string,
  key: string,
): Promise<StoredRead | undefined> {
  let text: string
  try {
    text = await readFile(join(dir, `${key}.json`), 'utf8')
  } catch {
    return undefined
  }
  try {
    const entry = JSON.parse(text) as Record<string, unknown>
    if (
      entry.v !== ENTRY_VERSION ||
      typeof entry.etag !== 'string' ||
      entry.etag === '' ||
      typeof entry.body !== 'string'
    ) {
      return undefined
    }
    return { etag: entry.etag, body: entry.body }
  } catch {
    return undefined
  }
}

/**
 * Writes the entry to a temp file and renames it over the old one, so a
 * concurrent reader sees the old entry or the new one and never half of one.
 * A failed write is dropped, since the next read simply pays for a plain GET.
 */
export async function writeStored(
  dir: string,
  key: string,
  read: StoredRead,
): Promise<void> {
  const tmp = join(
    dir,
    `${key}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  )
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(
      tmp,
      JSON.stringify({ v: ENTRY_VERSION, etag: read.etag, body: read.body }),
    )
    await rename(tmp, join(dir, `${key}.json`))
  } catch {
    await rm(tmp, { force: true }).catch(() => undefined)
  }
}

/** Removes every entry and stray temp file last written before `now - maxAgeMs`. */
export async function pruneStored(
  dir: string,
  now: number,
  maxAgeMs: number = ETAG_MAX_AGE_MS,
): Promise<void> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return
  }
  await Promise.all(
    names.map(async (name) => {
      const path = join(dir, name)
      try {
        if (now - (await stat(path)).mtimeMs > maxAgeMs) await rm(path)
      } catch {
        // Another session pruned or replaced it first.
      }
    }),
  )
}

/** A response `gh api -i` printed: the status, the etag when one came back, the body, and the quota headers. */
export interface IncludedResponse {
  readonly status: number
  readonly etag?: string
  readonly body: string
  readonly remaining?: number
  readonly limit?: number
  /** The bucket the quota headers describe, such as `core`. */
  readonly resource?: string
}

/**
 * Splits `gh api -i` stdout into its status line, headers, and body, or
 * undefined when it does not open on a status line.
 */
export function parseIncluded(stdout: string): IncludedResponse | undefined {
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(stdout)
  if (status === null) return undefined
  const split = /\r?\n\r?\n/.exec(stdout)
  const head = split === null ? stdout : stdout.slice(0, split.index)
  const body = split === null ? '' : stdout.slice(split.index + split[0].length)
  const header = (name: string): string | undefined => {
    const match = new RegExp(`^${name}:[ \\t]*(.*?)\\r?$`, 'im').exec(head)
    return match === null ? undefined : match[1]
  }
  const count = (name: string): number | undefined => {
    const value = header(name)
    return value !== undefined && /^\d+$/.test(value)
      ? Number(value)
      : undefined
  }
  const etag = header('etag')
  const remaining = count('x-ratelimit-remaining')
  const limit = count('x-ratelimit-limit')
  const resource = header('x-ratelimit-resource')
  return {
    status: Number(status[1]),
    ...(etag !== undefined && etag !== '' && { etag }),
    body,
    ...(remaining !== undefined && { remaining }),
    ...(limit !== undefined && { limit }),
    ...(resource !== undefined && resource !== '' && { resource }),
  }
}

/** The same GET printing its headers, conditional on `etag` when a stored entry carries one. */
export function conditionalArgs(
  args: readonly string[],
  etag: string | undefined,
): string[] {
  const [api, ...rest] = args
  return etag === undefined
    ? [api, '-i', ...rest]
    : [api, '-i', '-H', `If-None-Match: ${etag}`, ...rest]
}

/** One finished `gh` run, whatever its exit. */
export interface GhRun {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | undefined
}

export type StoredOutcome =
  | {
      readonly kind: 'read'
      readonly stdout: string
      readonly response: IncludedResponse
    }
  | { readonly kind: 'failed'; readonly stderr: string }
  /** The response could not be read as one, so the caller pays for a plain GET. */
  | { readonly kind: 'unread' }

/**
 * Runs a storable GET as a conditional read against the stored entry. A `304`
 * serves the stored body, which gh reports by exiting 1, so the status line is
 * read before the exit. A `200` replaces the entry and serves the new body.
 */
export async function conditionalRead(
  dir: string,
  key: string,
  args: readonly string[],
  run: (args: readonly string[]) => Promise<GhRun>,
): Promise<StoredOutcome> {
  const stored = await readStored(dir, key)
  const result = await run(conditionalArgs(args, stored?.etag))
  const response = parseIncluded(result.stdout)
  if (response === undefined) {
    return result.exitCode === 0
      ? { kind: 'unread' }
      : { kind: 'failed', stderr: result.stderr }
  }
  if (response.status === 304) {
    return stored === undefined
      ? { kind: 'unread' }
      : { kind: 'read', stdout: stored.body, response }
  }
  if (result.exitCode !== 0 || response.status < 200 || response.status > 299) {
    return { kind: 'failed', stderr: result.stderr }
  }
  if (response.etag !== undefined) {
    await writeStored(dir, key, { etag: response.etag, body: response.body })
  }
  return { kind: 'read', stdout: response.body, response }
}
