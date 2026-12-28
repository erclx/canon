import { spawn, spawnSync } from 'child_process'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'fs'
import { connect } from 'net'
import path from 'path'

import { CAPTURE_SLOTS } from './capture-slots'

/** What a running preview saves, from the project's `[preview]` table. */
export interface PreviewWrites {
  /** The folder every path below is relative to. */
  readonly root: string
  /** The variable the server reads for the root it saves under. */
  readonly env: string
  readonly writes: readonly string[]
  /** Paths holding a running server's own state, which a second server must not start from. */
  readonly keep: readonly string[]
}

export type PreviewRead =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly detail: string }
  | { readonly kind: 'read'; readonly preview: PreviewWrites }

const DEFAULT_PREVIEW_ENV = 'CANON_PREVIEW_ROOT'

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The `[preview]` table of `app.toml`, else `preview.json`, where it lived before `canon migrate app-config`. */
function readTable(root: string): unknown {
  const app = path.join(root, 'canon/config/app.toml')
  if (existsSync(app)) {
    // Read off the global rather than imported, so a target without Bun's types still typechecks the harness.
    const bun = (
      globalThis as unknown as {
        Bun?: { TOML: { parse: (text: string) => unknown } }
      }
    ).Bun
    if (bun === undefined) throw new Error('app.toml is read under Bun alone')
    const parsed = bun.TOML.parse(readFileSync(app, 'utf8'))
    if (isTable(parsed) && 'preview' in parsed) return parsed.preview
  }
  const legacy = path.join(root, 'canon/config/preview.json')
  return existsSync(legacy)
    ? JSON.parse(readFileSync(legacy, 'utf8'))
    : undefined
}

function isPathList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'string' &&
        path.normalize(item) !== '.' &&
        !path.isAbsolute(item) &&
        !item.split(/[\\/]/).includes('..'),
    )
  )
}

/**
 * What the app in `cwd` declares its preview saves. The nearest table at or above it is read, up to the repository
 * root, being the flat one for an app beside the table and the target naming its folder as `root` for one below.
 */
export function readPreviewWrites(cwd: string): PreviewRead {
  let root = cwd
  let table: unknown
  try {
    for (;;) {
      table = readTable(root)
      const above = path.dirname(root)
      if (table !== undefined || above === root) break
      if (existsSync(path.join(root, '.git'))) break
      root = above
    }
  } catch (error) {
    return { kind: 'refused', detail: `does not parse: ${String(error)}` }
  }
  if (table === undefined) return { kind: 'none' }
  if (!isTable(table)) return { kind: 'refused', detail: 'is not a table' }

  const folder = path.relative(root, cwd)
  const targets = isTable(table.targets) ? Object.values(table.targets) : []
  const own =
    folder === ''
      ? table
      : targets.find(
          (target) =>
            isTable(target) &&
            typeof target.root === 'string' &&
            path.relative(target.root, folder) === '',
        )
  if (!isTable(own)) return { kind: 'none' }

  const { writes = [], keep = [], env = DEFAULT_PREVIEW_ENV } = own
  if (!isPathList(writes) || !isPathList(keep)) {
    return {
      kind: 'refused',
      detail: 'needs writes and keep as lists of paths inside the project',
    }
  }
  if (typeof env !== 'string' || env === '') {
    return { kind: 'refused', detail: 'names an env that is no variable name' }
  }
  if (writes.length === 0) return { kind: 'none' }
  return { kind: 'read', preview: { root, env, writes, keep } }
}

/** Copies a path with its times, folders included, since an app may sort by them. A socket or pipe is left out. */
function copyWithTimes(
  from: string,
  to: string,
  skip: ReadonlySet<string>,
): void {
  if (skip.has(from)) return
  const stat = lstatSync(from)
  if (stat.isSymbolicLink()) {
    symlinkSync(readlinkSync(from), to)
    return
  }
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true })
    for (const name of readdirSync(from)) {
      copyWithTimes(path.join(from, name), path.join(to, name), skip)
    }
  } else if (stat.isFile()) {
    copyFileSync(from, to)
  } else {
    return
  }
  utimesSync(to, stat.atime, stat.mtime)
}

/** Lays each `writes` path under `to`, without the `keep` paths. A path the project has not made yet is left out. */
export function copyWrites(
  from: string,
  to: string,
  { writes, keep }: Pick<PreviewWrites, 'writes' | 'keep'>,
): void {
  // Resolved rather than joined, since a join keeps the slash a declared folder may end in.
  const skip = new Set(keep.map((item) => path.resolve(from, item)))
  mkdirSync(to, { recursive: true })
  for (const item of writes) {
    const source = path.resolve(from, item)
    if (!existsSync(source)) continue
    const target = path.join(to, item)
    mkdirSync(path.dirname(target), { recursive: true })
    copyWithTimes(source, target, skip)
  }
}

/** Above every port the web stacks serve or derive from a worktree. */
const FIRST_PORT = 4600
const PORT_ROWS = 48

function isPortTaken(port: number): Promise<boolean> {
  const answers = (host: string) =>
    new Promise<boolean>((resolve) => {
      const socket = connect({ host, port })
      const settle = (taken: boolean) => {
        socket.destroy()
        resolve(taken)
      }
      socket.once('connect', () => settle(true))
      socket.once('error', () => settle(false))
    })
  return Promise.all([answers('127.0.0.1'), answers('::1')]).then((taken) =>
    taken.includes(true),
  )
}

/**
 * A free port only this slot can pick, since a slot has one holder on the machine and its ports are its own column.
 * Probing for any free port instead would let two runs find the same one.
 */
export async function portForSlot(slot: number): Promise<number> {
  for (let step = 0; step < PORT_ROWS; step++) {
    const row = (process.pid + step) % PORT_ROWS
    const port = FIRST_PORT + row * CAPTURE_SLOTS + slot
    if (!(await isPortTaken(port))) return port
  }
  throw new Error(`no free port for capture slot ${slot}`)
}

/** Whether anything answers at `url`, whatever the status. */
export async function isAnswering(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(5_000) })
    return true
  } catch {
    return false
  }
}

const START_TIMEOUT = 20_000

/** The offset the running preview was started on, which a stack's own server adds to its default port. */
function currentOffset(): number {
  if (process.env.WORKTREE_PORT_OFFSET) {
    return Number(process.env.WORKTREE_PORT_OFFSET)
  }
  const read = spawnSync('bash', ['scripts/worktree-port.sh'], {
    encoding: 'utf8',
  })
  return read.status === 0 ? Number(read.stdout) : 0
}

/** What a capture process needs to reach one server and the files it saves. */
export type ServerEnv = Readonly<Record<string, string>>

export interface ServerSet {
  /** Where `preview-server.sh` reads the servers its trap ends, and removes the copies. */
  readonly dir: string
  readonly baseUrl: string
  readonly preview: PreviewWrites
  readonly slots: readonly number[]
}

/**
 * One start per slot, each on its own copy. The copies are made before this returns, so none holds what a capture
 * saved, and every server is written down for the shell's trap, which ends it however the run finishes.
 */
export function prepareServers(
  set: ServerSet,
): (() => Promise<ServerEnv | undefined>)[] {
  const { baseUrl, preview, slots } = set
  const dir = realpathSync(set.dir)
  writeFileSync(path.join(dir, 'harness.pid'), `${process.pid}\n`)
  const from = path.resolve(preview.root, process.env[preview.env] || '.')
  const basePort = Number(new URL(baseUrl).port)
  const offset = currentOffset()

  return slots.map((slot) => {
    const copy = path.join(dir, `copy-${slot}`)
    copyWrites(from, copy, preview)
    return async () => {
      const port = await portForSlot(slot)
      const server = spawn('bun', ['run', 'preview'], {
        // Its own group, so the trap reaches a server the package script forked.
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          [preview.env]: copy,
          PREVIEW_PORT: String(port),
          // A stack's server adds the offset to its own default, and a project's script reads the port.
          WORKTREE_PORT_OFFSET: String(offset + port - basePort),
        },
      })
      let hasFailed = false
      server.once('error', () => (hasFailed = true))
      // A zero exit is a server that moved itself to the background.
      server.once('exit', (code) => (hasFailed = code !== 0))
      if (server.pid === undefined) return undefined
      appendFileSync(path.join(dir, 'servers'), `${server.pid} ${port}\n`)
      server.unref()

      const url = `http://localhost:${port}`
      const deadline = Date.now() + START_TIMEOUT
      while (!hasFailed && Date.now() < deadline) {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(5_000),
        }).catch(() => undefined)
        if (response?.ok) {
          return { SCREENSHOT_BASE_URL: url, [preview.env]: copy }
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      console.warn(
        `The preview for capture worker ${slot} did not answer on port ${port}, so the run goes on without it.`,
      )
      return undefined
    }
  })
}
