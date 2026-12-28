import { spawn } from 'node:child_process'
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { execa } from 'execa'
import { readAppTable } from '@/config/app'
import { gitEnv } from '@/git/env'
import {
  addPinnedCheckout,
  endGroup,
  INSTALL_TIMEOUT_MS,
  isArgv,
  isContained,
  logTail,
  removePinnedCheckout,
} from '@/pr/drive-copy'
import { type ClipReel, renderClipReel } from '@/take/clip-reel'
import { FfmpegMissing, requireFfmpeg } from '@/take/encode'
import { writeReelBeats } from '@/take/strings'

/** How long a proof command may run, long enough for a first run that downloads the app it opens. */
export const PROVE_TIMEOUT_MS = 900_000

/** The `[prove]` table of `canon/config/app.toml`. */
export interface ProveConfig {
  /** An argv list, spawned with no shell, that starts the app and leaves its proof. */
  readonly run: readonly string[]
  /** An argv list that installs the checkout before the run. */
  readonly install?: readonly string[]
  /** Globs relative to the repository root, naming the pictures the run writes. */
  readonly pictures: readonly string[]
  readonly clips: readonly string[]
}

export type ProveConfigRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'read'; readonly config: ProveConfig }
  | {
      readonly kind: 'refused'
      readonly reason: 'bad-config' | 'unsafe-path'
      readonly detail: string
    }

export interface ProofFile {
  /** The path the command wrote, relative to the repository root. */
  readonly name: string
  /** Where the copy that outlives the checkout sits. */
  readonly path: string
}

export interface ProofClip extends ProofFile {
  /** The strings the clip shows, off the `<clip>.txt` beside it. Absent when the command left none. */
  readonly text?: readonly string[]
}

export interface ProofFiles {
  readonly pictures: readonly ProofFile[]
  readonly clips: readonly ProofClip[]
}

export interface ProofRun {
  /** Null when a signal or the limit ended it, or it never started. */
  readonly exit: number | null
  readonly timedOut: boolean
  /** The last lines of its stdout and stderr together. */
  readonly output: readonly string[]
  /** Why it never started, such as a command not on `PATH`. */
  readonly error?: string
}

interface Ran {
  readonly config: ProveConfig
  readonly run: ProofRun
  /** Whether the commit declares a `[preview]` too, which the command stands in for. */
  readonly hasPreview: boolean
}

/** What one run came to. Every kind but `proved` and `absent` is a run nothing may be judged from. */
export type Proof = (
  | { readonly kind: 'absent' }
  | Extract<ProveConfigRead, { kind: 'refused' }>
  | {
      readonly kind: 'no-checkout'
      readonly detail: string
      readonly output: readonly string[]
    }
  | ({ readonly kind: 'failed'; readonly stage: 'install' } & Ran)
  | ({ readonly kind: 'failed'; readonly stage: 'run' } & Ran & ProofFiles)
  | { readonly kind: 'interrupted' }
  | ({ readonly kind: 'empty' } & Ran)
  | ({ readonly kind: 'proved' } & Ran & ProofFiles)
) & {
  /** The checkout, present only when it could not be removed. */
  readonly leftover?: { readonly path: string; readonly detail: string }
}

export interface ProveInput {
  /** Any checkout of the repository, whose own files are never read or run. */
  readonly repo: string
  /** The branch fetched from `origin` when the commit is not local. */
  readonly branch: string
  readonly commit: string
  /** An empty folder the log and the proof are written to. */
  readonly out: string
  readonly timeoutMs?: number
  /** Aborting it ends the command and still removes the checkout. */
  readonly signal?: AbortSignal
}

/**
 * Waited between the stamps and the run. A kernel stamps files off a clock that
 * moves every 10 ms at the slowest, so a rewrite inside one tick reads as none.
 */
const STAMP_TICK_MS = 50

const PROVE_LOG = 'output.log'

/** The text file a command leaves beside a clip, holding one string the clip shows per line. */
const TEXT_SUFFIX = '.txt'

/** Reads and judges `[prove]` under `root`, refusing a command with nowhere to leave its proof. */
export function loadProveConfig(root: string): ProveConfigRead {
  const read = readAppTable(root, 'prove')
  if (read.kind === 'absent') return read
  const refuse = (
    detail: string,
    reason: 'bad-config' | 'unsafe-path' = 'bad-config',
  ): ProveConfigRead => ({
    kind: 'refused',
    reason,
    detail: `${read.source} ${detail}`,
  })
  if (read.kind === 'unparsable') return refuse(`${read.detail}.`)
  if (
    typeof read.value !== 'object' ||
    read.value === null ||
    Array.isArray(read.value)
  ) {
    return refuse('names a "prove" that is not a table.')
  }

  const {
    run,
    install,
    pictures = [],
    clips = [],
  } = read.value as Record<string, unknown>
  if (!isArgv(run)) {
    return refuse('needs "prove.run" as a list opening on a command.')
  }
  if (install !== undefined && !isArgv(install)) {
    return refuse('needs "prove.install" as a list opening on a command.')
  }
  if (!isStrings(pictures)) {
    return refuse('needs "prove.pictures" as a list of globs.')
  }
  if (!isStrings(clips)) {
    return refuse('needs "prove.clips" as a list of globs.')
  }
  const globs = [...pictures, ...clips]
  if (globs.length === 0) {
    return refuse(
      'needs "prove.pictures" or "prove.clips", since nothing says where the command leaves its proof.',
    )
  }
  const unsafe = globs.find((glob) => !isContained(glob))
  if (unsafe !== undefined) {
    return refuse(
      `names "${unsafe}" under "prove", which leaves the repository.`,
      'unsafe-path',
    )
  }
  return {
    kind: 'read',
    config: {
      run,
      ...(install === undefined ? {} : { install }),
      pictures,
      clips,
    },
  }
}

function isStrings(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/**
 * Runs the project's proof command on a clean checkout of `commit` and copies
 * what it wrote into `out`. The config is the commit's own, so the command, the
 * globs, and the code all come from the head under review.
 */
export async function prove(input: ProveInput): Promise<Proof> {
  const added = await addPinnedCheckout({
    worktree: input.repo,
    branch: input.branch,
    commit: input.commit,
  })
  if (added.kind === 'failed') {
    return {
      kind: 'no-checkout',
      detail: added.detail,
      output: added.cause === 'checkout' ? added.output : [],
    }
  }
  const { path } = added

  let proof: Proof
  try {
    proof = await proveIn(path, input)
  } catch (error) {
    await removePinnedCheckout(input.repo, path)
    throw error
  }
  const removal = await removePinnedCheckout(input.repo, path)
  return removal.removed
    ? proof
    : { ...proof, leftover: { path, detail: removal.detail } }
}

async function proveIn(checkout: string, input: ProveInput): Promise<Proof> {
  const read = loadProveConfig(checkout)
  if (read.kind !== 'read') return read
  const { config } = read
  const hasPreview = readAppTable(checkout, 'preview').kind !== 'absent'
  const { signal } = input
  const spawnIn = (argv: readonly string[], timeoutMs: number) =>
    runLogged(argv, checkout, join(input.out, PROVE_LOG), timeoutMs, signal)

  if (config.install !== undefined) {
    const run = await spawnIn(config.install, INSTALL_TIMEOUT_MS)
    if (signal?.aborted) return { kind: 'interrupted' }
    if (run.exit !== 0) {
      return { kind: 'failed', stage: 'install', config, run, hasPreview }
    }
  }

  const before = stampsOf(checkout, config)
  await sleep(STAMP_TICK_MS)
  const run = await spawnIn(config.run, input.timeoutMs ?? PROVE_TIMEOUT_MS)
  if (signal?.aborted) return { kind: 'interrupted' }

  const isFresh = (name: string) => {
    const stamp = stampOf(checkout, name)
    return stamp !== undefined && stamp !== before.get(name)
  }
  const pictures = scan(checkout, config.pictures)
    .filter(isFresh)
    .map((name) => copyOut(checkout, name, input.out))
  const clips = scan(checkout, config.clips)
    .filter(isFresh)
    .map((name) => {
      const beside = `${name}${TEXT_SUFFIX}`
      const text = isFresh(beside) ? linesOf(join(checkout, beside)) : []
      return {
        ...copyOut(checkout, name, input.out),
        ...(text.length === 0 ? {} : { text }),
      }
    })

  const ran = { config, run, hasPreview }
  if (run.exit !== 0) {
    return { kind: 'failed', stage: 'run', ...ran, pictures, clips }
  }
  return pictures.length + clips.length === 0
    ? { kind: 'empty', ...ran }
    : { kind: 'proved', ...ran, pictures, clips }
}

export type ProofReel =
  | (ClipReel & {
      readonly kind: 'made'
      readonly path: string
      /** Whether the clip's text sits beside the reel, which a push scans and refuses a reel without. */
      readonly postable: boolean
    })
  | {
      readonly kind: 'skipped'
      readonly reason: 'no-clip' | 'ffmpeg-missing' | 'reel-failed'
      readonly message: string
    }

/** Makes the first clip into `reel.webp` under `out`, with its text beside it when the command left any. */
export async function makeProofReel(
  clips: readonly ProofClip[],
  out: string,
): Promise<ProofReel> {
  const [clip] = clips
  if (clip === undefined) {
    return {
      kind: 'skipped',
      reason: 'no-clip',
      message: 'The command left no clip, so there is nothing to play.',
    }
  }
  const path = join(out, 'reel.webp')
  try {
    await requireFfmpeg()
    const reel = await renderClipReel(clip.path, path)
    if (clip.text !== undefined) {
      writeReelBeats(path, [{ name: clip.name, strings: clip.text }])
    }
    return { kind: 'made', path, ...reel, postable: clip.text !== undefined }
  } catch (error) {
    return {
      kind: 'skipped',
      reason: error instanceof FfmpegMissing ? 'ffmpeg-missing' : 'reel-failed',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Runs an argv with no shell, its output in `log` rather than a pipe, since a
 * helper that outlives the command would hold a pipe open. The command leads
 * its own process group, which ends with it. An app that left that group ends
 * too when the command is stopped, and outlives a command that exits first.
 */
async function runLogged(
  argv: readonly string[],
  cwd: string,
  log: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<ProofRun> {
  if (signal?.aborted) return { exit: null, timedOut: false, output: [] }
  const [command = '', ...args] = argv
  const fd = openSync(log, 'w')
  const child = spawn(command, args, {
    cwd,
    env: gitEnv(),
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)

  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: (() => void) | undefined
  const ended = await Promise.race([
    new Promise<{ exit: number | null; error?: string }>((resolve) => {
      child.once('error', (error) =>
        resolve({ exit: null, error: error.message }),
      )
      child.once('exit', (exit) => resolve({ exit }))
    }),
    new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs)
    }),
    new Promise<'aborted'>((resolve) => {
      stop = () => resolve('aborted')
      signal?.addEventListener('abort', stop)
    }),
  ])
  clearTimeout(timer)
  if (stop !== undefined) signal?.removeEventListener('abort', stop)
  if (child.pid !== undefined) await endTree(child.pid)

  const output = logTail(log)
  return typeof ended === 'string'
    ? { exit: null, timedOut: ended === 'timeout', output }
    : { ...ended, timedOut: false, output }
}

/**
 * Ends the group `pid` leads and every group a process under it leads, since a
 * browser or editor launcher often starts its app in one of its own. The tree
 * is read first, because a process loses its parent once that parent ends.
 */
async function endTree(pid: number): Promise<void> {
  const under = await descendantsOf(pid)
  await Promise.all([pid, ...under].map(endGroup))
}

async function descendantsOf(pid: number): Promise<number[]> {
  const table = await execa('ps', ['-A', '-o', 'pid=,ppid='], {
    stdin: 'ignore',
    reject: false,
  })
  const childrenOf = new Map<number, number[]>()
  for (const row of (table.stdout ?? '').split('\n')) {
    const [child = 0, parent = 0] = row.trim().split(/\s+/).map(Number)
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), child])
  }
  const under = (parent: number): number[] =>
    (childrenOf.get(parent) ?? []).flatMap((child) => [child, ...under(child)])
  return under(pid)
}

/** The files `globs` match, sorted and each once, dot folders included and linked folders not entered. */
function scan(root: string, globs: readonly string[]): string[] {
  const names = globs.flatMap((glob) => [
    ...new Bun.Glob(glob).scanSync({
      cwd: root,
      dot: true,
      followSymlinks: false,
    }),
  ])
  return [...new Set(names)].sort()
}

/**
 * What tells one write of a file from the next, a rewrite of the same bytes
 * included. Undefined for a file that is no proof, being absent, empty, a link,
 * or reached through a link that leaves the checkout.
 */
function stampOf(root: string, name: string): string | undefined {
  const path = join(root, name)
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (stat === undefined || !stat.isFile() || stat.size === 0n) return undefined
  if (!realpathSync(path).startsWith(`${realpathSync(root)}${sep}`)) {
    return undefined
  }
  return `${stat.ino}:${stat.size}:${stat.ctimeNs}`
}

/** The stamp of every file already there that a proof could be mistaken for, a clip's text with no clip yet included. */
function stampsOf(
  root: string,
  config: ProveConfig,
): ReadonlyMap<string, string> {
  const names = scan(root, [
    ...config.pictures,
    ...config.clips,
    ...config.clips.map((glob) => `${glob}${TEXT_SUFFIX}`),
  ])
  return new Map(
    names.flatMap((name) => {
      const stamp = stampOf(root, name)
      return stamp === undefined ? [] : [[name, stamp] as const]
    }),
  )
}

function copyOut(root: string, name: string, out: string): ProofFile {
  const path = join(out, 'files', name)
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) copyFileSync(join(root, name), path)
  return { name, path }
}

function linesOf(path: string): string[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}
