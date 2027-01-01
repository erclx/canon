import { realpath } from 'node:fs/promises'
import { $ } from 'bun'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { type HeadRefusal } from '@/pr/head'
import { type GitRunner } from '@/pr/lift'
import {
  commentRowOf,
  identityOf,
  type PullIdentity,
  type RestComment,
  type RestPull,
  type RestReview,
  selectBranchPull,
} from '@/pr/rest'
import {
  conditionalRead,
  etagStoreDir,
  type GhRun,
  pruneStored,
  storableRead,
  storeKey,
} from '@/pr/etag-store'
import { coreShareOf, type RateLimit, rateLimitOf } from '@/pr/rate-limit'
import { logStep, logWarn, outro } from '@/cli/ui'

export const GH_TIMEOUT_MS = 30_000

export interface ReadOptions {
  readonly root?: string
  readonly json?: boolean
}

/** Shared by every verb that resolves a pull request from the checkout's branch. */
export const AMBIGUOUS_PULL =
  'More than one pull request is open on this branch, each against another base. Name the pull request number.'

/** Why a head-sensitive read produced no answer about a commit. */
export type PullRefusal =
  | 'gh-missing'
  | 'gh-failed'
  | 'ambiguous-pull'
  | 'no-branch'
  | 'runs-unreadable'
  | 'reviews-unreadable'
  | 'bad-input'
  | 'no-pull'

/** What a reader does about each way the two sha-keyed verbs produced nothing. */
export const PULL_REFUSALS: Record<PullRefusal | HeadRefusal, string> = {
  'gh-missing':
    'gh is not on the path, so no pull request could be resolved. Name the branch through a checkout that carries one.',
  'gh-failed':
    'gh could not answer for this branch. Name the pull request number instead.',
  'ambiguous-pull': AMBIGUOUS_PULL,
  'no-branch':
    'The pull request carries no head branch name, so no ref could be read for it.',
  'unresolvable-ref':
    'git could not read the remote, so the branch tip is unknown. That is a failed read rather than an absent branch, so nothing is reported about the head.',
  'no-remote-branch':
    'The remote carries no branch by that name. It was deleted or never pushed, so there is no tip to compare against.',
  'no-object-head':
    'The pull request object reported no head commit, so there is nothing to compare the tip against.',
  'runs-unreadable':
    'The check runs or commit statuses for this commit could not be read. An empty answer here would report a commit as having no check rather than as unread, so nothing is reported.',
  'reviews-unreadable':
    'The reviews on this pull request could not be read. An empty answer here would report a reviewed pull request as never reviewed, which routes the next pass to the whole change, so nothing is reported.',
  'bad-input':
    'A pull request number is a positive whole number, such as 3348, with no # or other characters.',
  'no-pull': 'No pull request carries that number on this repository.',
}

/** A refusal, carrying the number the caller named when the reason is about it. */
export interface NumberedRefusal {
  readonly reason: PullRefusal | HeadRefusal
  readonly number?: string
}

/** The refusal's message, naming the number where the shared text cannot. */
export function pullRefusalMessage(refusal: NumberedRefusal): string {
  const { reason, number } = refusal
  if (number !== undefined && reason === 'bad-input') {
    return `${JSON.stringify(number)} is not a pull request number. ${PULL_REFUSALS['bad-input']}`
  }
  if (number !== undefined && reason === 'no-pull') {
    return `No pull request #${number} exists on this repository, so nothing was read.`
  }
  return PULL_REFUSALS[reason]
}

/** Refuses on a resolver reason, with the named number in the record where it decided the refusal. */
export function refusePull(
  refusal: NumberedRefusal,
  emitJson: boolean,
  root: string,
): number {
  const extra =
    refusal.number === undefined
      ? {}
      : refusal.reason === 'no-pull'
        ? { number: Number(refusal.number) }
        : refusal.reason === 'bad-input'
          ? { input: refusal.number }
          : {}
  return refuseWith(
    refusal.reason,
    pullRefusalMessage(refusal),
    emitJson,
    root,
    extra,
  )
}

type IdentityRead =
  | { readonly kind: 'read'; readonly identity: PullIdentity }
  | {
      readonly kind: 'refused'
      readonly reason: PullRefusal
      readonly number?: string
    }

/**
 * One `gh` call's stdout, or null on failure. The environment is stripped since
 * gh resolves its repository through git's variables, which beat `cwd` in a hook.
 */
export async function gh(
  cwd: string,
  args: readonly string[],
): Promise<string | null> {
  const result = await ghRead(cwd, args)
  return result.kind === 'read' ? result.stdout : null
}

/**
 * One Actions job's log, or null when GitHub serves none. It goes around the
 * etag store, which would keep megabytes of log nobody reads twice.
 */
export async function readJobLog(
  cwd: string,
  job: number,
): Promise<string | null> {
  const path = `repos/{owner}/{repo}/actions/jobs/${job}/logs`
  const result = await ghPlain(cwd, ['api', path])
  return result.kind === 'read' ? result.stdout : null
}

type GhRead =
  | { readonly kind: 'read'; readonly stdout: string }
  | { readonly kind: 'failed'; readonly stderr: string }

/**
 * How long one process reuses an identical read without asking GitHub again,
 * well under the first gap a wait sleeps, so a polling verb never reads its
 * own earlier answer on the next round.
 */
export const GH_MEMO_MS = 5_000

const memo = new Map<
  string,
  { readonly at: number; readonly read: Promise<GhRead> }
>()

/** A flag that sends a body, which makes the call a write whatever its method. */
const BODY_FLAGS: ReadonlySet<string> = new Set([
  '-f',
  '--raw-field',
  '-F',
  '--field',
  '--input',
])

/** Whether the call is a `gh api` GET whose answer one process may reuse. */
function isMemoRead(args: readonly string[]): boolean {
  if (args[0] !== 'api') return false
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (BODY_FLAGS.has(arg)) return false
    if ((arg === '-X' || arg === '--method') && args[i + 1] !== 'GET') {
      return false
    }
    if (/^\/?rate_limit\b/.test(arg)) return false
  }
  return true
}

/**
 * One `gh` call, keeping stderr so a caller can tell a 404 from a failed read.
 * An identical GET within `GH_MEMO_MS` reuses the first answer, and any other
 * call drops every reused answer, since a write can change the next read.
 */
export async function ghRead(
  cwd: string,
  args: readonly string[],
): Promise<GhRead> {
  if (!isMemoRead(args)) {
    memo.clear()
    return ghPlain(cwd, args)
  }
  const key = JSON.stringify([cwd, args])
  const now = Date.now()
  const held = memo.get(key)
  if (held !== undefined && now - held.at < GH_MEMO_MS) return held.read

  const read = ghFresh(cwd, args)
  const entry = { at: now, read }
  memo.set(key, entry)
  const settled = await read
  if (settled.kind === 'failed' && memo.get(key) === entry) memo.delete(key)
  return settled
}

/** A GET the etag store can serve goes as a conditional read, and any other as a plain call. */
async function ghFresh(cwd: string, args: readonly string[]): Promise<GhRead> {
  const storable = storableRead(args)
  if (storable === undefined || process.env.CANON_GH_ETAGS === 'off') {
    return ghPlain(cwd, args)
  }

  const dir = etagStoreDir()
  pruned ??= pruneStored(dir, Date.now())
  const [repo] = await Promise.all([repoOf(cwd, storable.path), pruned])
  const key = storeKey({ host: process.env.GH_HOST ?? '', repo, ...storable })
  const outcome = await conditionalRead(dir, key, args, (call) =>
    runGh(cwd, call),
  )
  if (outcome.kind === 'read') return { kind: 'read', stdout: outcome.stdout }
  if (outcome.kind === 'unread') return ghPlain(cwd, args)
  await noteRateLimit(cwd, outcome.stderr)
  return { kind: 'failed', stderr: outcome.stderr }
}

/** Drops every reused answer, so a wait's read after a sleep never returns one from before it. */
export function forgetGhReads(): void {
  memo.clear()
}

/** A wait's sleep, after which no read reuses an answer from before it. */
export async function waitSleep(ms: number): Promise<void> {
  await new Promise((done) => setTimeout(done, ms))
  forgetGhReads()
}

/** The core quota's remaining share off `rate_limit`, which GitHub does not count against it. */
export async function readQuotaShare(cwd: string): Promise<number | undefined> {
  const result = await runGh(cwd, ['api', 'rate_limit'])
  return result.exitCode === 0 ? coreShareOf(result.stdout) : undefined
}

/** Pruned once a process, on its first stored read. */
let pruned: Promise<void> | undefined

/** The repository `{owner}/{repo}` names, read once per folder, so one path in two repositories keys apart. */
const repos = new Map<string, Promise<string>>()

function repoOf(cwd: string, path: string): Promise<string> {
  if (!/\{owner\}|\{repo\}/.test(path)) return Promise.resolve('')
  if (process.env.GH_REPO) return Promise.resolve(process.env.GH_REPO)
  let repo = repos.get(cwd)
  if (repo === undefined) {
    repo = execa('git', ['-C', cwd, 'remote', 'get-url', 'origin'], {
      env: gitEnv(),
      extendEnv: false,
    }).then(
      (result) => result.stdout.trim(),
      () => cwd,
    )
    repos.set(cwd, repo)
  }
  return repo
}

async function runGh(cwd: string, args: readonly string[]): Promise<GhRun> {
  const result = await execa('gh', [...args], {
    cwd,
    timeout: GH_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
    reject: false,
  })
  return {
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
    exitCode: result.failed && result.exitCode === 0 ? 1 : result.exitCode,
  }
}

async function ghPlain(cwd: string, args: readonly string[]): Promise<GhRead> {
  const result = await runGh(cwd, args)
  if (result.exitCode === 0) return { kind: 'read', stdout: result.stdout }
  await noteRateLimit(cwd, result.stderr)
  return { kind: 'failed', stderr: result.stderr }
}

/** Process-wide, since one spent quota refuses every later call until its reset. */
let rateLimit: RateLimit | undefined

/**
 * Latches the rate limit a refused gh call's stderr names, reading the bucket
 * off `rate_limit`, which GitHub does not count against the quota. A caller
 * running gh outside `gh()` passes its own stderr here.
 */
export async function noteRateLimit(
  cwd: string,
  stderr: string,
): Promise<void> {
  if (rateLimit !== undefined || rateLimitOf(stderr, undefined) === undefined) {
    return
  }
  const buckets = await execa('gh', ['api', 'rate_limit'], {
    cwd,
    timeout: GH_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  }).then(
    (result) => result.stdout,
    () => undefined,
  )
  rateLimit = rateLimitOf(stderr, buckets)
}

/** The refusals a failed gh read produces, which a spent quota explains. */
const GH_READ_REFUSALS: ReadonlySet<string> = new Set([
  'gh-failed',
  'runs-unreadable',
  'reviews-unreadable',
])

export function rateLimitMessage(limit: RateLimit): string {
  const bucket = limit.bucket === undefined ? 'A' : `The ${limit.bucket}`
  const until = limit.resetAt === undefined ? '' : ` until ${limit.resetAt}`
  return `${bucket} GitHub rate limit is spent${until}, so nothing was read. Wait for the reset rather than retrying, since a retry spends what is left.`
}

/**
 * The record a refused gh read leaves, renamed `rate-limited` with the bucket
 * and reset once a call in this process hit the limit, and unchanged otherwise.
 */
export function withRateLimit<T extends { readonly reason: string }>(
  record: T,
): T | (Omit<T, 'reason'> & RateLimit & { readonly reason: 'rate-limited' }) {
  const limit = rateLimitFor(record.reason)
  return limit === undefined
    ? record
    : { ...record, reason: 'rate-limited', ...limit }
}

function rateLimitFor(reason: string): RateLimit | undefined {
  return GH_READ_REFUSALS.has(reason) ? rateLimit : undefined
}

/** Whether gh's stderr reports GitHub's 404, the one status meaning the object is absent. */
export function isNotFound(stderr: string): boolean {
  return /\(HTTP 404\)/.test(stderr)
}

/**
 * The named number when it is a positive whole number, checked before any call
 * since GitHub reads `33x8` as pull request 33 rather than refusing it.
 */
export function parsePullNumber(number: string):
  | { readonly kind: 'found'; readonly number: string }
  | {
      readonly kind: 'refused'
      readonly reason: 'bad-input'
      readonly number: string
    } {
  return POSITIVE_WHOLE.test(number)
    ? { kind: 'found', number }
    : { kind: 'refused', reason: 'bad-input', number }
}

type PullNumber =
  | { readonly kind: 'found'; readonly number: string }
  | {
      readonly kind: 'refused'
      readonly reason: 'gh-failed' | 'ambiguous-pull' | 'bad-input'
      readonly number?: string
    }

/**
 * The number the caller named, or the one open pull request on the checkout's
 * branch. `{owner}` in the head filter is the base owner, which heads share here.
 */
export async function resolvePullNumber(
  cwd: string,
  number: string | undefined,
): Promise<PullNumber> {
  if (number !== undefined) return parsePullNumber(number)

  const branch = await $`git -C ${cwd} symbolic-ref --short -q HEAD`
    .env(gitEnv())
    .quiet()
    .nothrow()
  const name = branch.exitCode === 0 ? branch.text().trim() : ''
  if (name === '') return { kind: 'refused', reason: 'gh-failed' }

  const stdout = await gh(cwd, [
    'api',
    `repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(name)}&state=open&per_page=100`,
  ])
  if (stdout === null) return { kind: 'refused', reason: 'gh-failed' }

  let rows: readonly RestPull[]
  try {
    rows = JSON.parse(stdout)
  } catch {
    return { kind: 'refused', reason: 'gh-failed' }
  }
  const selected = selectBranchPull(rows)
  return selected.kind === 'found'
    ? { kind: 'found', number: String(selected.number) }
    : selected
}

type PullRead =
  | { readonly kind: 'read'; readonly row: RestPull }
  | {
      readonly kind: 'refused'
      readonly reason: 'gh-failed' | 'ambiguous-pull' | 'bad-input' | 'no-pull'
      readonly number?: string
      /** What gh printed on a refused read, for a caller that reports GitHub's answer. */
      readonly stderr?: string
    }

/** The pull request object off the REST pull endpoint. */
export async function readPull(
  cwd: string,
  number: string | undefined,
): Promise<PullRead> {
  const resolved = await resolvePullNumber(cwd, number)
  if (resolved.kind === 'refused') return resolved

  const read = await ghRead(cwd, [
    'api',
    `repos/{owner}/{repo}/pulls/${resolved.number}`,
  ])
  if (read.kind === 'failed') {
    return isNotFound(read.stderr)
      ? { kind: 'refused', reason: 'no-pull', number: resolved.number }
      : { kind: 'refused', reason: 'gh-failed', stderr: read.stderr }
  }
  try {
    return { kind: 'read', row: JSON.parse(read.stdout) as RestPull }
  } catch {
    return { kind: 'refused', reason: 'gh-failed' }
  }
}

export type PagesRead<T> =
  | { readonly kind: 'read'; readonly rows: readonly T[] }
  | { readonly kind: 'refused'; readonly reason: 'gh-failed' | 'unparsed' }

/** GitHub's per_page cap on the listings these readers walk. */
const PAGE_SIZE = 100

/**
 * Every object of a listing, one plain GET per page so each page keeps its own
 * etag. A short page is the last, since a 304 carries no `Link` header. Any
 * failed page refuses, since a short review list routes a pass to the whole change.
 */
export async function readPages(
  cwd: string,
  path: string,
): Promise<PagesRead<Record<string, unknown>>> {
  const rows: Record<string, unknown>[] = []
  const join = path.includes('?') ? '&' : '?'
  for (let page = 1; ; page++) {
    const read = await ghRead(cwd, [
      'api',
      `${path}${join}per_page=${PAGE_SIZE}&page=${page}`,
    ])
    if (read.kind === 'failed') return { kind: 'refused', reason: 'gh-failed' }
    const parsed = parsePage(read.stdout)
    if (parsed === undefined) return { kind: 'refused', reason: 'unparsed' }
    rows.push(...parsed)
    if (parsed.length < PAGE_SIZE) return { kind: 'read', rows }
  }
}

/** A page's rows, or undefined when it is not an array of objects. */
function parsePage(body: string): Record<string, unknown>[] | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined
  return parsed.every(
    (row) => typeof row === 'object' && row !== null && !Array.isArray(row),
  )
    ? parsed
    : undefined
}

/**
 * Every row of a paginated listing cut to `fields`, a missing field reading
 * null as jq's `{field}` reads it.
 */
export async function listPages<T>(
  cwd: string,
  path: string,
  fields: readonly string[],
): Promise<PagesRead<T>> {
  const read = await readPages(cwd, path)
  if (read.kind === 'refused') return read
  const rows = read.rows.map(
    (row) =>
      Object.fromEntries(
        fields.map((field) => [field, row[field] ?? null]),
      ) as T,
  )
  return { kind: 'read', rows }
}

export async function listReviews(cwd: string, number: string) {
  return listPages<RestReview>(
    cwd,
    `repos/{owner}/{repo}/pulls/${number}/reviews`,
    ['id', 'body', 'commit_id', 'submitted_at', 'state'],
  )
}

/** The issue comments on a pull request, or undefined when the thread is unread. */
export async function listComments(
  cwd: string,
  number: string,
): Promise<readonly { url?: string; body: string }[] | undefined> {
  const read = await listPages<RestComment>(
    cwd,
    `repos/{owner}/{repo}/issues/${number}/comments`,
    ['html_url', 'body'],
  )
  return read.kind === 'read' ? read.rows.map(commentRowOf) : undefined
}

/**
 * Reads the head branch and the head the pull request object reports.
 *
 * Both come from one call, so the branch a ref is read for and the head that
 * ref is compared against describe the same object.
 */
export async function readIdentity(
  cwd: string,
  number: string | undefined,
): Promise<IdentityRead> {
  if (Bun.which('gh') === null) {
    return { kind: 'refused', reason: 'gh-missing' }
  }

  const pull = await readPull(cwd, number)
  if (pull.kind === 'refused') return pull

  const identity: PullIdentity = identityOf(pull.row)
  if (identity.branch === '') return { kind: 'refused', reason: 'no-branch' }

  return { kind: 'read', identity }
}

/**
 * Reads the branch tip from the remote rather than from a tracking ref.
 *
 * A tracking ref is only as current as the last fetch, and the push this is
 * meant to catch is one this process never saw.
 */
export function refReader(root: string) {
  return async (branch: string): Promise<string | null> => {
    const result = await $`git -C ${root} ls-remote --heads origin ${branch}`
      .env(gitEnv())
      .quiet()
      .nothrow()
    return result.exitCode === 0 ? result.text() : null
  }
}

interface PullFiles {
  /** Each path that still exists at the head, tagged with whether the pull request added it. */
  readonly present: ReadonlyMap<string, boolean>
  /** Each path the pull request removed, which a deploy's push filter still counts. */
  readonly removed: readonly string[]
  /** Each renamed path mapped to the path it sat at before the pull request. */
  readonly renamedFrom: ReadonlyMap<string, string>
}

/**
 * The paths a pull request changed, paginated so no view caps them. A copy or a
 * rename counts as added, and `renamedFrom` keeps each rename's old path for a
 * base read. Undefined on a failed read, which refuses rather than a short set.
 */
export async function listPullFiles(
  cwd: string,
  number: number,
): Promise<PullFiles | undefined> {
  const read = await readPages(
    cwd,
    `repos/{owner}/{repo}/pulls/${number}/files`,
  )
  if (read.kind === 'refused') return undefined
  const present = new Map<string, boolean>()
  const removed: string[] = []
  const renamedFrom = new Map<string, string>()
  for (const {
    status,
    filename: path,
    previous_filename: previous,
  } of read.rows) {
    if (typeof status !== 'string' || typeof path !== 'string') continue
    if (status === 'removed') removed.push(path)
    else present.set(path, status !== 'modified' && status !== 'changed')
    if (
      status === 'renamed' &&
      typeof previous === 'string' &&
      previous !== ''
    ) {
      renamedFrom.set(path, previous)
    }
  }
  return { present, removed, renamedFrom }
}

export function everyChangedPath(files: PullFiles): string[] {
  return [...files.present.keys(), ...files.removed]
}

/** Every path the change touches, a renamed file under its old name too. */
export function everyTouchedPath(files: PullFiles): string[] {
  return [...everyChangedPath(files), ...files.renamedFrom.values()]
}

/** GitHub's cap on the files one compare lists, which it signals with no flag, so a listing that reaches it may be cut. */
const COMPARE_FILES_CAP = 300

export type ComparedPaths =
  | { readonly kind: 'read'; readonly paths: readonly string[] }
  | { readonly kind: 'truncated' }

/**
 * The paths changed between two commits, renamed ones under both names, as a
 * push filter counts them. The files list arrives whole on the first page or
 * not at all, so the call never paginates. Undefined when the read fails.
 */
export async function listComparedPaths(
  cwd: string,
  from: string,
  to: string,
): Promise<ComparedPaths | undefined> {
  const stdout = await gh(cwd, [
    'api',
    `repos/{owner}/{repo}/compare/${from}...${to}`,
    '--jq',
    `if (.files | length) >= ${COMPARE_FILES_CAP} then "truncated" else "complete", (.files[] | .filename, (.previous_filename // empty)) end`,
  ])
  if (stdout === null) return undefined
  const [state, ...paths] = stdout.split('\n').filter(Boolean)
  if (state === 'truncated') return { kind: 'truncated' }
  if (state !== 'complete') return undefined
  return { kind: 'read', paths }
}

/** The worktree's toplevel with symlinks resolved, since a process cwd is read back resolved. */
export async function resolveWorktreeRoot(root: string): Promise<string> {
  const result = await $`git -C ${root} rev-parse --show-toplevel`
    .env(gitEnv())
    .quiet()
    .nothrow()
  const toplevel = result.exitCode === 0 ? result.text().trim() : root
  return realpath(toplevel).catch(() => toplevel)
}

export const POSITIVE_WHOLE = /^[1-9]\d*$/

/** Replaces a pull request's body through the REST pulls endpoint. */
export async function patchPullBody(
  root: string,
  number: number,
  body: string,
): Promise<boolean> {
  const patched = await gh(root, [
    'api',
    '-X',
    'PATCH',
    `repos/{owner}/{repo}/pulls/${number}`,
    '-f',
    `body=${body}`,
  ])
  return patched !== null
}

/** `owner/repo` off the REST repository read, since `gh repo view` runs on GraphQL. */
export async function readRepoName(root: string): Promise<string | undefined> {
  const row = await gh(root, ['api', 'repos/{owner}/{repo}'])
  if (row === null) return undefined
  try {
    const name = (JSON.parse(row) as { full_name?: unknown }).full_name
    return typeof name === 'string' ? name : undefined
  } catch {
    return undefined
  }
}

export function gitRunner(root: string): GitRunner {
  return async (args) => {
    const result = await execa('git', ['-C', root, ...args], {
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    })
    return result.exitCode === 0 ? String(result.stdout) : undefined
  }
}

export function refuseWith(
  reason: string,
  message: string,
  emitJson: boolean,
  root: string,
  extra: Record<string, unknown> = {},
): number {
  const limit = rateLimitFor(reason)
  const shown =
    limit === undefined
      ? { reason, message, extra }
      : {
          reason: 'rate-limited',
          message: rateLimitMessage(limit),
          extra: { ...extra, ...limit },
        }
  logStep('Refused')
  logWarn(shown.message)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, reason: shown.reason, message: shown.message, ...shown.extra })}\n`,
    )
  }
  return 1
}
