import { spawn } from 'node:child_process'
import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { execa } from 'execa'
import { readAppTable } from '@/config/app'
import { gitEnv } from '@/git/env'
import { pastCheckoutRace } from '@/pr/checkout-race'
import { isLocalPath, toFolder } from '@/pr/health'

/** The variable a preview server reads for the copy root when the project names none. */
export const DEFAULT_PREVIEW_ENV = 'CANON_PREVIEW_ROOT'

/** How long a seed may run before the rebuild stops it and refuses. */
export const SEED_TIMEOUT_MS = 120_000

/** How many trailing stderr lines a failed seed carries on the record. */
const SEED_STDERR_LINES = 20

/** The type vocabulary of `git-branch`'s branch standard, which the slug transform drops. */
const BRANCH_TYPES = new Set([
  'feat',
  'fix',
  'refactor',
  'docs',
  'chore',
  'perf',
  'test',
  'style',
  'build',
  'ci',
  'revert',
])

export interface PreviewConfig {
  readonly writes: readonly string[]
  readonly env: string
  /** Paths inside a declared path that a rebuild leaves as the server wrote them. */
  readonly keep: readonly string[]
  /**
   * An argv list, spawned with no shell, that lays state into the copy after
   * each rebuild. Absent when the project declares none.
   */
  readonly seed?: readonly string[]
  /**
   * An argv list, spawned with no shell, that installs dependencies in a pinned
   * checkout of the pull request's head, so a pass serves from that checkout.
   * Absent when the project declares none, and the pass serves the worktree.
   */
  readonly install?: readonly string[]
  /**
   * An argv list, spawned with no shell and detached, that starts a fresh
   * server on the copy for one UI pass. Absent when the project declares none.
   */
  readonly serve?: readonly string[]
  /** The port the project's server takes before the worktree offset is added. */
  readonly port?: number
}

/** One app's own preview, from a `[preview.targets.<name>]` table. No key falls back to the flat table. */
export interface PreviewTarget extends PreviewConfig {
  readonly name: string
  /** The app's folder relative to the worktree, which its commands run from. */
  readonly root: string
  /** Further folders or files whose change counts as this app's. */
  readonly paths: readonly string[]
  /** The app's own health paths, empty when it declares none. */
  readonly health: readonly string[]
}

/** The name the flat `[preview]` table answers to, which no target may take. */
export const MAIN_TARGET = 'main'

interface PreviewRefusal {
  readonly kind: 'refused'
  readonly reason: 'bad-config' | 'unsafe-path'
  readonly detail: string
}

export type PreviewConfigRead =
  | { readonly kind: 'absent' }
  | {
      readonly kind: 'read'
      readonly config: PreviewConfig
      /** In the order the file lists them, and absent when it declares none. */
      readonly targets?: readonly PreviewTarget[]
    }
  /** Targets with no flat table beside them, so a change under none has no preview. */
  | { readonly kind: 'targets'; readonly targets: readonly PreviewTarget[] }
  | PreviewRefusal

/**
 * The branch-to-slug transform every branch-derived name shares: a leading type
 * segment comes off when a further one follows, and each `/` becomes `-`. The
 * worker and the reviewer both land on the same folder through this one function.
 */
export function branchSlug(branch: string): string {
  const segments = branch.split('/')
  const rest =
    segments.length > 1 && BRANCH_TYPES.has(segments[0] ?? '')
      ? segments.slice(1)
      : segments
  return rest.join('-')
}

export function isContained(path: string): boolean {
  return (
    path.length > 0 && !isAbsolute(path) && !path.split(/[\\/]/).includes('..')
  )
}

/** Whether `path` is `parent` or stands below it, both relative to one root. */
export function isWithin(path: string, parent: string): boolean {
  const rel = relative(join('/', parent), join('/', path))
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  )
}

/** An argv list opening on a non-empty command. */
export function isArgv(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item): item is string => typeof item === 'string') &&
    (value[0] ?? '') !== ''
  )
}

/**
 * Refuses rather than reading as absent on a bad parse, a path leaving the worktree, a `keep` outside or equal to a
 * `writes` path, or a `serve` with no `port` to wait on. A target refuses the
 * same way under its own key, except that it may leave `writes` out.
 */
export function loadPreviewConfig(worktree: string): PreviewConfigRead {
  const read = readAppTable(worktree, 'preview')
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'unparsable') {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${read.source} ${read.detail}.`,
    }
  }
  const { value: parsed, source, spell } = read
  if (typeof parsed !== 'object' || parsed === null) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} is not an object.`,
    }
  }

  const { targets, ...flat } = parsed as Record<string, unknown>
  if (targets === undefined) return readPreviewKeys(flat, source, spell)

  const declared = readTargets(targets, source, spell)
  if (declared.kind === 'refused') return declared
  if (Object.keys(flat).length === 0) return declared
  const main = readPreviewKeys(flat, source, spell)
  return main.kind === 'refused' ? main : { ...main, targets: declared.targets }
}

/** A target's name becomes a folder beside the copy, so it holds nothing a path would read. */
const TARGET_NAME = /^[A-Za-z0-9][\w-]*$/

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readTargets(
  value: unknown,
  source: string,
  spell: (key: string) => string,
): Extract<PreviewConfigRead, { kind: 'targets' }> | PreviewRefusal {
  if (!isTable(value)) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('targets')}" that is not a table of targets.`,
    }
  }
  const targets: PreviewTarget[] = []
  for (const [name, table] of Object.entries(value)) {
    const read = readTarget(name, table, source, (key) =>
      spell(`targets.${name}${key === '' ? '' : `.${key}`}`),
    )
    if ('kind' in read) return read
    targets.push(read)
  }
  return { kind: 'targets', targets }
}

function readTarget(
  name: string,
  table: unknown,
  source: string,
  spell: (key: string) => string,
): PreviewTarget | PreviewRefusal {
  const refuse = (
    detail: string,
    reason: PreviewRefusal['reason'] = 'bad-config',
  ): PreviewRefusal => ({ kind: 'refused', reason, detail })

  if (name === MAIN_TARGET || !TARGET_NAME.test(name)) {
    return refuse(
      `${source} names "${spell('')}", and a target's name is letters, digits, "-", or "_", never "${MAIN_TARGET}", which names the flat table.`,
    )
  }
  if (!isTable(table)) {
    return refuse(`${source} names a "${spell('')}" that is not a table.`)
  }

  const { root, paths = [], health = [], ...keys } = table
  if (typeof root !== 'string') {
    return refuse(`${source} carries no "${spell('root')}" folder.`)
  }
  if (
    !Array.isArray(paths) ||
    !paths.every((item): item is string => typeof item === 'string')
  ) {
    return refuse(
      `${source} names a "${spell('paths')}" that is not a list of paths.`,
    )
  }
  const unsafe = [root, ...paths].find((item) => !isContained(item))
  if (unsafe !== undefined) {
    return refuse(
      `${source} names "${unsafe}" under "${spell('')}", which leaves the worktree.`,
      'unsafe-path',
    )
  }
  const folder = toFolder(root)
  const covered = paths.map(toFolder)
  if (folder === undefined || covered.includes(undefined)) {
    return refuse(
      `${source} needs "${spell('root')}" and each "${spell('paths')}" entry to name something below the repository root.`,
    )
  }
  if (!Array.isArray(health) || !health.every(isLocalPath)) {
    return refuse(
      `${source} needs "${spell('health')}" as a list of paths, each starting with a single /.`,
    )
  }

  const read = readPreviewKeys({ writes: [], ...keys }, source, spell)
  if (read.kind === 'refused') return read
  return {
    ...read.config,
    name,
    root: folder,
    paths: covered.filter((item) => item !== undefined),
    health,
  }
}

/** The keys the flat table and a target share, judged alike with `spell` naming the table at fault. */
function readPreviewKeys(
  table: Record<string, unknown>,
  source: string,
  spell: (key: string) => string,
): { readonly kind: 'read'; readonly config: PreviewConfig } | PreviewRefusal {
  const { writes, env, keep = [], seed, install, serve, port } = table
  if (
    !Array.isArray(writes) ||
    !writes.every((item): item is string => typeof item === 'string')
  ) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} carries no "${spell('writes')}" list of paths.`,
    }
  }
  if (
    !Array.isArray(keep) ||
    !keep.every((item): item is string => typeof item === 'string')
  ) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('keep')}" that is not a list of paths.`,
    }
  }
  if (env !== undefined && (typeof env !== 'string' || env === '')) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names an "${spell('env')}" that is not a variable name.`,
    }
  }

  if (seed !== undefined && !isArgv(seed)) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('seed')}" that is not a list opening on a command.`,
    }
  }

  if (install !== undefined && !isArgv(install)) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names an "${spell('install')}" that is not a list opening on a command.`,
    }
  }

  if (serve !== undefined && !isArgv(serve)) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('serve')}" that is not a list opening on a command.`,
    }
  }
  if (
    port !== undefined &&
    (typeof port !== 'number' ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65_535)
  ) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('port')}" that is not a whole number from 1 to 65535.`,
    }
  }
  if (serve !== undefined && port === undefined) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} names a "${spell('serve')}" with no "${spell('port')}", so a started server has no address to wait on.`,
    }
  }

  const unsafe = [...writes, ...keep].find((item) => !isContained(item))
  if (unsafe !== undefined) {
    return {
      kind: 'refused',
      reason: 'unsafe-path',
      detail: `${source} names "${unsafe}", which leaves the worktree.`,
    }
  }

  const stray = keep.find(
    (item) => !writes.some((path) => isWithin(item, path)),
  )
  if (stray !== undefined) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} keeps "${stray}", which no "${spell('writes')}" path holds.`,
    }
  }

  const clash = keep.find((item) =>
    writes.some((path) => isWithin(item, path) && isWithin(path, item)),
  )
  if (clash !== undefined) {
    return {
      kind: 'refused',
      reason: 'bad-config',
      detail: `${source} keeps "${clash}", which is also a "${spell('writes')}" path, so the rebuild would never reset it.`,
    }
  }

  return {
    kind: 'read',
    config: {
      writes,
      env: env ?? DEFAULT_PREVIEW_ENV,
      keep,
      ...(seed === undefined ? {} : { seed }),
      ...(install === undefined ? {} : { install }),
      ...(serve === undefined ? {} : { serve }),
      ...(port === undefined ? {} : { port }),
    },
  }
}

/**
 * Removes `target` except the `keep` paths at or below it, where `rel` is
 * `target` relative to the root `keep` is read against. A folder holding a
 * kept path is emptied around it rather than removed.
 */
function clearAround(
  target: string,
  rel: string,
  keep: readonly string[],
): void {
  if (keep.includes(rel)) return
  const stat = lstatSync(target, { throwIfNoEntry: false })
  if (stat === undefined) return
  if (!stat.isDirectory() || !keep.some((path) => isWithin(path, rel))) {
    rmSync(target, { recursive: true, force: true })
    return
  }
  for (const entry of readdirSync(target)) {
    clearAround(join(target, entry), join(rel, entry), keep)
  }
}

/**
 * Resets each declared path in the copy, so a pass's drives never reach the next. A `keep` path is neither cleared
 * nor copied, and a path the worktree lacks is named. The copy root always exists after, for the seed and server.
 */
export function buildDriveCopy(
  worktree: string,
  copyRoot: string,
  writes: readonly string[],
  keep: readonly string[] = [],
): { readonly copied: readonly string[]; readonly missing: readonly string[] } {
  mkdirSync(copyRoot, { recursive: true })
  const kept = keep.map((path) => relative(worktree, join(worktree, path)))
  const copied: string[] = []
  const missing: string[] = []
  for (const path of writes) {
    const source = join(worktree, path)
    clearAround(join(copyRoot, path), relative(worktree, source), kept)
    if (!existsSync(source)) {
      missing.push(path)
      continue
    }
    cpSync(source, join(copyRoot, path), {
      recursive: true,
      filter: (item) => !kept.includes(relative(worktree, item)),
    })
    copied.push(path)
  }
  return { copied, missing }
}

export type BoundedRun =
  | { readonly kind: 'ran'; readonly exit: 0 }
  | {
      readonly kind: 'failed'
      readonly exit: number | null
      readonly timedOut: boolean
      readonly stderr: readonly string[]
      /** Why the command never started, such as a command not on `PATH`. */
      readonly error?: string
    }

export type SeedRun = BoundedRun

/**
 * Runs an argv with no shell from `cwd` under a time limit, its stdout on
 * stderr, since stdout carries the JSON record. The child leads its own process
 * group, since a grandchild under `sh -c` escapes execa's `timeout`.
 */
async function runBounded(
  argv: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>>,
  timeoutMs: number,
): Promise<BoundedRun> {
  const [command = '', ...args] = argv
  const subprocess = execa(command, args, {
    cwd,
    env,
    stdin: 'ignore',
    stdout: 2,
    stderr: ['pipe', 'inherit'],
    detached: true,
    reject: false,
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    if (subprocess.pid === undefined) return
    try {
      process.kill(-subprocess.pid, 'SIGKILL')
    } catch {
      // The group already exited between the limit and the signal.
    }
  }, timeoutMs)
  const result = await subprocess
  clearTimeout(timer)
  if (result.exitCode === 0 && !timedOut) return { kind: 'ran', exit: 0 }
  const stderr = (result.stderr ?? '').split('\n')
  while (stderr.length > 0 && stderr.at(-1)?.trim() === '') stderr.pop()
  return {
    kind: 'failed',
    exit: result.exitCode ?? null,
    timedOut,
    stderr: stderr.slice(-SEED_STDERR_LINES),
    ...(result.exitCode === undefined && result.signal === undefined
      ? { error: result.originalMessage ?? result.shortMessage }
      : {}),
  }
}

/**
 * Runs a project's seed against a rebuilt copy, from `cwd` with the copy root in
 * `env`, so metacharacters in its argv run as written.
 */
export function runSeed(
  cwd: string,
  copyRoot: string,
  seed: readonly string[],
  env: string,
  timeoutMs: number = SEED_TIMEOUT_MS,
): Promise<SeedRun> {
  return runBounded(seed, cwd, { [env]: copyRoot }, timeoutMs)
}

/** How long an install in a pinned checkout may run before it is stopped and refused. */
export const INSTALL_TIMEOUT_MS = 300_000

/** The folder-name prefix that marks a temp folder as a pinned checkout this module made. */
const CHECKOUT_PREFIX = 'canon-pass-'

export type PinnedCheckout =
  | { readonly kind: 'ready'; readonly path: string }
  | {
      readonly kind: 'failed'
      readonly cause: 'checkout'
      readonly commit: string
      readonly output: readonly string[]
      readonly detail: string
    }
  | {
      readonly kind: 'failed'
      readonly cause: 'install'
      readonly run: Extract<BoundedRun, { kind: 'failed' }>
      readonly detail: string
    }

export interface PinnedCheckoutInput {
  /** Any checkout of the repository, whose git directory the new checkout registers in. */
  readonly worktree: string
  /** The branch fetched from `origin` when the commit is not local. */
  readonly branch: string
  readonly commit: string
  /**
   * Absent leaves the checkout uninstalled, for a caller that runs its own. A
   * function picks the command from the files the checkout holds.
   */
  readonly install?:
    | readonly string[]
    | ((checkout: string) => readonly string[] | undefined)
  /** The folder in the checkout the install runs from, defaulting to its root. */
  readonly folder?: string
  /** A folder the caller made directly under `checkoutParent()` to hold the checkout, in place of the temp root itself. */
  readonly parent?: string
  readonly timeoutMs?: number
}

export type CheckoutRemoval =
  | { readonly removed: true }
  | { readonly removed: false; readonly detail: string }

interface GitRun {
  readonly ok: boolean
  readonly stderr: string
}

async function runGit(
  cwd: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): Promise<GitRun> {
  const result = await execa('git', ['-C', cwd, ...args], {
    env: { ...gitEnv(), ...env },
    extendEnv: false,
    stdin: 'ignore',
    reject: false,
  })
  return { ok: result.exitCode === 0, stderr: result.stderr.trim() }
}

function tailOf(text: string): readonly string[] {
  return text === '' ? [] : text.split('\n').slice(-SEED_STDERR_LINES)
}

async function hasCommit(worktree: string, commit: string): Promise<boolean> {
  return (await runGit(worktree, ['cat-file', '-e', `${commit}^{commit}`])).ok
}

/** The temp root a checkout sits under, resolved so it matches what git records. */
export function checkoutParent(): string {
  return realpathSync(tmpdir())
}

/**
 * Makes one attempt in a folder of its own and removes that folder on failure. A failed add can delete the folder it was
 * given, and git would make it again readable by every user. The C locale keeps the text `pastCheckoutRace` matches.
 */
async function addDetached(
  worktree: string,
  commit: string,
  parent: string,
): Promise<GitRun & { readonly path: string }> {
  const path = mkdtempSync(join(parent, CHECKOUT_PREFIX))
  const run = await runGit(
    worktree,
    ['worktree', 'add', '-q', '--detach', path, commit],
    { LC_ALL: 'C' },
  )
  if (!run.ok) rmSync(path, { recursive: true, force: true })
  return { ...run, path }
}

/**
 * Adds a detached checkout of `commit` outside the repository, so an install's walk-up never reaches the project, and
 * runs any install there. It fetches a commit the repository lacks, and leaves no checkout behind on any failure.
 */
export async function addPinnedCheckout(
  input: PinnedCheckoutInput,
): Promise<PinnedCheckout> {
  const { worktree, branch, commit, parent = checkoutParent() } = input
  await runGit(worktree, ['worktree', 'prune'])
  const refuseCheckout = (output: string, detail: string): PinnedCheckout => ({
    kind: 'failed',
    cause: 'checkout',
    commit,
    output: tailOf(output),
    detail,
  })

  if (!(await hasCommit(worktree, commit))) {
    const fetched = await runGit(worktree, ['fetch', '-q', 'origin', branch])
    if (!(await hasCommit(worktree, commit))) {
      return refuseCheckout(
        fetched.stderr,
        `Commit ${commit} is not in the repository, and fetching ${branch} from origin did not bring it.`,
      )
    }
  }

  const added = await pastCheckoutRace(() =>
    addDetached(worktree, commit, parent),
  )
  const { path } = added
  if (!added.ok) {
    return refuseCheckout(
      added.stderr,
      `git could not add a checkout of ${commit} at ${path}.`,
    )
  }

  const install =
    typeof input.install === 'function' ? input.install(path) : input.install
  if (install === undefined) return { kind: 'ready', path }

  const timeoutMs = input.timeoutMs ?? INSTALL_TIMEOUT_MS
  const run = await runBounded(
    install,
    join(path, input.folder ?? ''),
    {},
    timeoutMs,
  )
  if (run.kind === 'ran') return { kind: 'ready', path }
  await removePinnedCheckout(worktree, path, parent)
  return {
    kind: 'failed',
    cause: 'install',
    run,
    detail:
      run.error !== undefined
        ? `The install command could not start: ${run.error}`
        : run.timedOut
          ? `The install ran past ${timeoutMs / 1000} seconds and was stopped.`
          : `The install exited ${run.exit ?? 'on a signal'}.`,
  }
}

/**
 * Removes a checkout `addPinnedCheckout` made and its registration, run from
 * `repo`, any checkout of the repository. A path lacking the prefix, or not
 * directly under `parent`, is left alone, since the path comes from a file on
 * disk. So is one whose `parent` is not the temp root or directly under it.
 */
export async function removePinnedCheckout(
  repo: string,
  path: string,
  parent: string = checkoutParent(),
): Promise<CheckoutRemoval> {
  const root = checkoutParent()
  if (
    (parent !== root && dirname(parent) !== root) ||
    dirname(path) !== parent ||
    !basename(path).startsWith(CHECKOUT_PREFIX)
  ) {
    return {
      removed: false,
      detail: `${path} is not a pinned checkout folder, so it was left in place.`,
    }
  }
  const removal = await runGit(repo, ['worktree', 'remove', '--force', path])
  rmSync(path, { recursive: true, force: true })
  await runGit(repo, ['worktree', 'prune'])
  return existsSync(path)
    ? {
        removed: false,
        detail:
          removal.stderr === '' ? `${path} survived removal.` : removal.stderr,
      }
    : { removed: true }
}

/** The helper a project installs to derive each worktree's port offset. */
export const WORKTREE_PORT_SCRIPT = join('scripts', 'worktree-port.sh')

export type WorktreeOffset =
  | { readonly kind: 'offset'; readonly value: number }
  | { readonly kind: 'refused'; readonly detail: string }

/**
 * The offset the project's port helper derives for `worktree`, run from that
 * tree with a base of 0 so the helper stays the one owner of the rule and its
 * `WORKTREE_PORT_OFFSET` override. A project with no helper serves at offset 0.
 */
export async function readWorktreeOffset(
  worktree: string,
  env: Readonly<Record<string, string>> = {},
): Promise<WorktreeOffset> {
  if (!existsSync(join(worktree, WORKTREE_PORT_SCRIPT))) {
    return { kind: 'offset', value: 0 }
  }
  const result = await execa('bash', [WORKTREE_PORT_SCRIPT, '0'], {
    cwd: worktree,
    env,
    stdin: 'ignore',
    reject: false,
  })
  const printed = result.stdout.trim()
  if (result.exitCode === 0 && /^\d+$/.test(printed)) {
    return { kind: 'offset', value: Number(printed) }
  }
  const detail = result.stderr.trim()
  return {
    kind: 'refused',
    detail:
      detail === ''
        ? `${WORKTREE_PORT_SCRIPT} printed "${printed}" and exited ${result.exitCode ?? 'on a signal'}.`
        : detail,
  }
}

/** How long a pass's server may take to answer HTTP, since a first dependency optimize runs long. */
export const SERVE_TIMEOUT_MS = 60_000

/** Added to the worktree's own offset: half the 50-port band the helper gives each worktree. */
export const PASS_OFFSET_SHIFT = 25

const STOP_GRACE_MS = 5_000
const PAGE_TIMEOUT_MS = 10_000
const SERVER_RECORD = 'server.json'
const SERVER_LOG = 'server.log'

export interface PassServer {
  readonly pid: number
  readonly port: number
  readonly url: string
  /** Where the server's stdout and stderr go, since a pipe would close when this process exits. */
  readonly log: string
}

interface ServerRecord extends PassServer {
  /**
   * The leader's start, so a recycled pid is never signalled: its start ticks
   * from `/proc` as digits alone, or the time `ps` prints where `/proc` is
   * absent and in a record written before the ticks.
   */
  readonly started?: string
  /** The pinned checkout the server runs from, so a stop hands it back for removal. */
  readonly checkout?: string
}

export type StatRead =
  | { readonly kind: 'line'; readonly line: string }
  /** `/proc` is mounted and the pid has no entry, so its leader has exited. */
  | { readonly kind: 'gone' }
  /** No `/proc` on this machine, as on macOS. */
  | { readonly kind: 'absent' }

/** How a pass server's leader start is read, passed in so a test fixes each reading. */
export interface StartReaders {
  readonly stat: (pid: number) => StatRead
  readonly lstart: (pid: number) => Promise<string | undefined>
}

export type PassStart =
  | { readonly kind: 'started'; readonly server: PassServer }
  | {
      readonly kind: 'failed'
      readonly cause: 'port-taken' | 'spawn' | 'exited' | 'timeout'
      readonly exit: number | null
      readonly output: readonly string[]
      readonly detail: string
    }

/** A recorded pinned checkout rides on `stopped` and `not-running`, since a dead server's checkout still needs removing. */
export type PassStop =
  | {
      readonly kind: 'stopped'
      readonly pid: number
      readonly port: number
      readonly checkout?: string
    }
  | { readonly kind: 'not-running'; readonly checkout?: string }
  | {
      readonly kind: 'failed'
      readonly pid: number
      readonly port: number
      readonly detail: string
    }

export interface PassStartInput {
  readonly worktree: string
  readonly copyRoot: string
  readonly serve: readonly string[]
  /** The variable the server reads for the copy root. */
  readonly env: string
  readonly basePort: number
  readonly worktreeOffset: number
  readonly timeoutMs?: number
  readonly readers?: StartReaders
  /** A pinned checkout to run the server from in place of the worktree, recorded beside the pid. */
  readonly checkout?: string
  /** The folder in that tree the server runs from, defaulting to its root. */
  readonly folder?: string
}

function recordPath(copyRoot: string): string {
  return join(dirname(copyRoot), SERVER_RECORD)
}

function isGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    return false
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal)
  } catch {
    // The group exited between the read and the signal.
  }
}

function readStat(pid: number): StatRead {
  if (!existsSync('/proc/self/stat')) return { kind: 'absent' }
  try {
    return { kind: 'line', line: readFileSync(`/proc/${pid}/stat`, 'utf8') }
  } catch {
    return { kind: 'gone' }
  }
}

async function readLstart(pid: number): Promise<string | undefined> {
  const result = await execa('ps', ['-o', 'lstart=', '-p', String(pid)], {
    stdin: 'ignore',
    reject: false,
  })
  const text = result.stdout.trim()
  return result.exitCode === 0 && text !== '' ? text : undefined
}

const SYSTEM_READERS: StartReaders = { stat: readStat, lstart: readLstart }

const TICKS = /^\d+$/

/**
 * Field 22 of a stat line, the start in clock ticks since boot. Field 2 is the
 * command name in parentheses and may hold spaces or a `)`, so the read starts
 * after the last `)`, where field 3 is the first.
 */
function startTicks(line: string): string | undefined {
  const ticks = line
    .slice(line.lastIndexOf(')') + 1)
    .trim()
    .split(/\s+/)[19]
  return ticks !== undefined && TICKS.test(ticks) ? ticks : undefined
}

async function leaderStart(
  pid: number,
  readers: StartReaders,
): Promise<string | undefined> {
  const stat = readers.stat(pid)
  if (stat.kind === 'line') return startTicks(stat.line)
  return stat.kind === 'absent' ? readers.lstart(pid) : undefined
}

/**
 * An exited leader reads as ours, since the kernel reuses no pid a live group
 * holds. A ticks record where `/proc` is absent has nothing to match, so not.
 */
async function isRecordedLeader(
  pid: number,
  started: string | undefined,
  readers: StartReaders,
): Promise<boolean> {
  if (started === undefined) return true
  if (!TICKS.test(started)) {
    const leader = await readers.lstart(pid)
    return leader === undefined || leader === started
  }
  const stat = readers.stat(pid)
  if (stat.kind === 'absent') return false
  return stat.kind === 'gone' || startTicks(stat.line) === started
}

/** Ends every process in the group, TERM first and KILL after the grace, and reports whether none is left. */
export async function endGroup(pid: number): Promise<boolean> {
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    signalGroup(pid, signal)
    const deadline = Date.now() + STOP_GRACE_MS
    while (isGroupAlive(pid) && Date.now() < deadline) await sleep(100)
    if (!isGroupAlive(pid)) return true
  }
  return false
}

async function isPortOpen(port: number): Promise<boolean> {
  const reads = ['127.0.0.1', '::1'].map(
    (host) =>
      new Promise<boolean>((resolve) => {
        const socket = createConnection({ host, port })
        socket.setTimeout(1_000)
        socket.once('connect', () => {
          socket.destroy()
          resolve(true)
        })
        socket.once('timeout', () => {
          socket.destroy()
          resolve(false)
        })
        socket.once('error', () => resolve(false))
      }),
  )
  return (await Promise.all(reads)).some(Boolean)
}

/** The final status `path` answers after redirects, or null when nothing answers inside the timeout. */
async function statusOf(
  url: string,
  path: string,
  timeoutMs: number,
): Promise<number | null> {
  try {
    const response = await fetch(`${url}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel()
    return response.status
  } catch {
    return null
  }
}

export function logTail(log: string): readonly string[] {
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n') : []
  while (lines.length > 0 && lines.at(-1)?.trim() === '') lines.pop()
  return lines.slice(-SEED_STDERR_LINES)
}

function readServerRecord(path: string): ServerRecord | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const { pid, port } = parsed as Record<string, unknown>
    return Number.isInteger(pid) && Number(pid) > 0 && Number.isInteger(port)
      ? (parsed as ServerRecord)
      : undefined
  } catch {
    return undefined
  }
}

interface ServeExit {
  readonly code: number | null
  readonly error?: string
}

/**
 * Starts `serve` detached on the copy at the worktree's offset plus the shift and
 * waits for HTTP there. It never binds beside a port that already answers, and
 * on every failure it ends what it started and forgets it.
 */
export async function startPassPreview(
  input: PassStartInput,
): Promise<PassStart> {
  const offset = input.worktreeOffset + PASS_OFFSET_SHIFT
  const port = input.basePort + offset
  const url = `http://localhost:${port}`
  if (await isPortOpen(port)) {
    return {
      kind: 'failed',
      cause: 'port-taken',
      exit: null,
      output: [],
      detail: `Port ${port} already answers, so the pass's server would bind beside another server.`,
    }
  }

  const record = recordPath(input.copyRoot)
  const log = join(dirname(record), SERVER_LOG)
  const fd = openSync(log, 'w')
  const [command = '', ...args] = input.serve
  const child = spawn(command, args, {
    cwd: join(input.checkout ?? input.worktree, input.folder ?? ''),
    env: {
      ...process.env,
      [input.env]: input.copyRoot,
      WORKTREE_PORT_OFFSET: String(offset),
    },
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)
  let ended: ServeExit | undefined
  const exited = new Promise<ServeExit>((resolve) => {
    child.once('error', (error) =>
      resolve({ code: null, error: error.message }),
    )
    child.once('exit', (code) => resolve({ code }))
  }).then((exit) => (ended = exit))

  const pid = child.pid
  if (pid === undefined) {
    const exit = await exited
    return {
      kind: 'failed',
      cause: 'spawn',
      exit: null,
      output: logTail(log),
      detail: `The serve command could not start: ${exit.error ?? command}`,
    }
  }
  const server: PassServer = { pid, port, url, log }
  const started = await leaderStart(pid, input.readers ?? SYSTEM_READERS)
  writeFileSync(
    record,
    `${JSON.stringify({
      ...server,
      ...(started === undefined ? {} : { started }),
      ...(input.checkout === undefined ? {} : { checkout: input.checkout }),
    })}\n`,
  )

  const deadline = Date.now() + (input.timeoutMs ?? SERVE_TIMEOUT_MS)
  while (ended === undefined && Date.now() < deadline) {
    if ((await statusOf(url, '/', 2_000)) !== null) {
      child.unref()
      return { kind: 'started', server }
    }
    await sleep(250)
  }

  // Read before the kill, whose own exit event would otherwise read as an early exit.
  const exit = ended
  await endGroup(pid)
  rmSync(record, { force: true })
  const output = logTail(log)
  return exit === undefined
    ? {
        kind: 'failed',
        cause: 'timeout',
        exit: null,
        output,
        detail: `Nothing answered on ${url} within ${(input.timeoutMs ?? SERVE_TIMEOUT_MS) / 1000} seconds, so the server was stopped.`,
      }
    : {
        kind: 'failed',
        cause: 'exited',
        exit: exit.code,
        output,
        detail: `The serve command exited before ${url} answered.`,
      }
}

/**
 * Ends the server the last start recorded beside the copy root, its whole
 * process group, and forgets it. A record whose group is gone, or whose pid now
 * leads another process, reads as not running and is never signalled.
 */
export async function stopPassPreview(
  copyRoot: string,
  readers: StartReaders = SYSTEM_READERS,
): Promise<PassStop> {
  const path = recordPath(copyRoot)
  if (!existsSync(path)) return { kind: 'not-running' }
  const record = readServerRecord(path)
  const checkout =
    typeof record?.checkout === 'string' ? { checkout: record.checkout } : {}
  const ours =
    record !== undefined &&
    isGroupAlive(record.pid) &&
    (await isRecordedLeader(record.pid, record.started, readers))
  if (!ours) {
    rmSync(path, { force: true })
    return { kind: 'not-running', ...checkout }
  }
  const { pid, port } = record
  if (!(await endGroup(pid))) {
    return {
      kind: 'failed',
      pid,
      port,
      detail: `Process group ${pid} survived TERM and KILL, so the server on port ${port} may still answer.`,
    }
  }
  rmSync(path, { force: true })
  return { kind: 'stopped', pid, port, ...checkout }
}

const TARGETS_FOLDER = 'targets'

/**
 * The folder one app's copies and server record sit in under a branch's
 * scratch folder. The main app keeps the folder itself, where every record an
 * older binary wrote already is.
 */
export function previewHome(slugRoot: string, target?: string): string {
  return target === undefined
    ? slugRoot
    : join(slugRoot, TARGETS_FOLDER, target)
}

export interface EndedPass {
  /** Absent for the main app's server. */
  readonly target?: string
  readonly stop: PassStop
}

/**
 * Ends the server of the main app and of every target ever served under
 * `slugRoot`, read off the folders rather than the config, so a renamed target
 * or a crash between two passes strands none.
 */
export async function stopEveryPass(
  slugRoot: string,
): Promise<readonly EndedPass[]> {
  const folder = join(slugRoot, TARGETS_FOLDER)
  const targets = existsSync(folder) ? readdirSync(folder).sort() : []
  return Promise.all(
    [undefined, ...targets].map(async (target) => ({
      ...(target === undefined ? {} : { target }),
      stop: await stopPassPreview(join(previewHome(slugRoot, target), 'pass')),
    })),
  )
}

/**
 * Whether the pass's page is fresh: `/` answering inside the timeout with no
 * 5xx, and each declared health path answering 2xx. Returns the first failing
 * path, with a null status for no answer, or undefined when every one passes.
 */
export async function checkPassPage(
  url: string,
  healthPaths: readonly string[],
): Promise<
  { readonly path: string; readonly status: number | null } | undefined
> {
  const root = await statusOf(url, '/', PAGE_TIMEOUT_MS)
  if (root === null || root >= 500) return { path: '/', status: root }
  for (const path of healthPaths) {
    const status = await statusOf(url, path, PAGE_TIMEOUT_MS)
    if (status === null || status < 200 || status >= 300) {
      return { path, status }
    }
  }
  return undefined
}
