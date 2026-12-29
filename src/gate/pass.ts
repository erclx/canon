import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { RunCommand } from '@/gate/measures'

/**
 * How each program a push stage runs from outside the tree states its version.
 * Bun can stand in as `node`, and answers no `--version` there.
 */
const VERSION_PROBES: readonly (readonly [string, ...string[]])[] = [
  ['bun', '--version'],
  ['node', '-p', 'process.version'],
  ['git', '--version'],
  ['claude', '--version'],
  ['shfmt', '--version'],
  ['shellcheck', '--version'],
  ['jq', '--version'],
]

const PASS_FILE = 'canon-gate-pass'

/** Everything a verdict rests on but the merge base, or why it cannot be named. */
type Content =
  | { readonly kind: 'read'; readonly text: string }
  | { readonly kind: 'unread'; readonly reason: string }

export interface PassOptions {
  readonly root: string
  readonly run: RunCommand
  /** Pathspecs a stage compares against the index, where unstaging alone turns a pass into a failure. */
  readonly stagedPathspecs: readonly string[]
}

export interface Pass {
  /** Whether this worktree's last kept pass covered this content and base. */
  readonly holds: (base: string) => boolean
  /** Forgets the last pass, so a run that fails or stops leaves none. */
  readonly drop: () => void
  /** Keeps this run as the last pass, or answers why it cannot. */
  readonly keep: (base: string) => Promise<string | undefined>
}

/**
 * Reads what a gate run is about to check, so a later run of the same content
 * can skip. Open it before reading the changed set, since an edit between the
 * two reads then changes the content and keeps no pass.
 */
export async function openPass(options: PassOptions): Promise<Pass> {
  const [path, content] = await Promise.all([
    passPath(options.run),
    readContent(options),
  ])

  return {
    holds: (base) =>
      path !== undefined &&
      content.kind === 'read' &&
      existsSync(path) &&
      readFileSync(path, 'utf8') === passText(content.text, base),
    drop: () => {
      if (path !== undefined) rmSync(path, { force: true })
    },
    keep: async (base) => {
      if (path === undefined) return 'git named no directory to keep it in'
      if (content.kind === 'unread') return content.reason
      const after = await readContent(options)
      if (after.kind === 'unread') return after.reason
      if (after.text !== content.text) {
        return 'the content or a tool changed while the check ran'
      }
      writeFileSync(path, passText(content.text, base))
      return undefined
    },
  }
}

const passText = (content: string, base: string): string =>
  `${base}\n${content}\n`

/** In the worktree's own git directory, so no worktree reads another's pass. */
async function passPath(run: RunCommand): Promise<string | undefined> {
  const directory = await run(['git', 'rev-parse', '--absolute-git-dir'])
  return directory.exitCode === 0
    ? join(directory.stdout.trimEnd(), PASS_FILE)
    : undefined
}

const unread = (reason: string): Content => ({ kind: 'unread', reason })

/**
 * Which files are untracked is a fact of its own, since several stages read
 * tracked files alone and the tree holds both kinds the same way.
 */
async function readContent(options: PassOptions): Promise<Content> {
  const { root, run, stagedPathspecs } = options
  const [tree, untracked, unstaged, tools, packages] = await Promise.all([
    writeTree(root, run),
    run(['git', 'ls-files', '-z', '--others', '--exclude-standard']),
    run(['git', 'diff', '--name-only', '-z', '--', ...stagedPathspecs]),
    readTools(run),
    readPackages(root),
  ])
  if (
    tree === undefined ||
    untracked.exitCode !== 0 ||
    unstaged.exitCode !== 0
  ) {
    return unread('git could not write this content as a tree')
  }
  if (tools.missing !== undefined) {
    return unread(`${tools.missing} reported no version`)
  }
  if (packages.missing !== undefined) {
    return unread(`${packages.missing} is declared and not installed`)
  }
  return {
    kind: 'read',
    text: JSON.stringify({
      tree,
      untracked: untracked.stdout,
      unstaged: unstaged.stdout,
      tools: tools.versions,
      packages: packages.versions,
    }),
  }
}

/**
 * The tree of every file git tracks or would track, written through a copy of
 * the index so the real one never moves. Answers `undefined` where git cannot
 * hold the content, as in a nested repository.
 */
async function writeTree(
  root: string,
  run: RunCommand,
): Promise<string | undefined> {
  const named = await run(['git', 'rev-parse', '--git-path', 'index'])
  if (named.exitCode !== 0) return undefined
  const real = resolve(root, named.stdout.trimEnd())

  const scratch = mkdtempSync(join(tmpdir(), 'canon-gate-index-'))
  const env = { GIT_INDEX_FILE: join(scratch, 'index') }
  try {
    if (existsSync(real)) copyIndex(real, env.GIT_INDEX_FILE)
    const added = await run(['git', 'add', '--all'], env)
    if (added.exitCode !== 0) return undefined
    const entries = await run(['git', 'ls-files', '--stage'], env)
    if (entries.exitCode !== 0 || /^160000 /m.test(entries.stdout)) {
      return undefined
    }
    const tree = await run(['git', 'write-tree'], env)
    return tree.exitCode === 0 ? tree.stdout.trim() : undefined
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * Git rereads a file whose time is no older than the index's, so a copy stamped
 * now would hide an edit made in the second the index was written. An older
 * stamp only makes git read more.
 */
function copyIndex(from: string, to: string): void {
  copyFileSync(from, to)
  const seconds = Math.floor(statSync(from).mtimeMs / 1000) - 1
  utimesSync(to, seconds, seconds)
}

interface Versions {
  readonly versions: Readonly<Record<string, string>>
  /** The first name whose version could not be read. */
  readonly missing?: string
}

/** An absent tool is a version of its own, so installing it checks again. */
async function readTools(run: RunCommand): Promise<Versions> {
  const entries = await Promise.all(
    VERSION_PROBES.map(async (probe) => {
      const [tool] = probe
      const answer = await run(probe)
      if (answer.spawnError !== undefined) return [tool, 'absent'] as const
      return [
        tool,
        answer.exitCode === 0 ? answer.stdout.trim() : undefined,
      ] as const
    }),
  )
  return {
    versions: Object.fromEntries(
      entries.flatMap(([tool, version]) =>
        version === undefined ? [] : [[tool, version]],
      ),
    ),
    missing: entries.find(([, version]) => version === undefined)?.[0],
  }
}

/**
 * Every installed package, since a stage reads ones no manifest here names, as
 * the type checker does `@types/node`. The tree leaves `node_modules` out, and
 * the lockfile in it can run ahead of the install.
 */
function readPackages(root: string): Versions {
  const modules = join(root, 'node_modules')
  const versions = Object.fromEntries(
    listPackages(modules).map((path) => [
      path,
      readManifest(join(modules, path, 'package.json'))?.version ?? 'none',
    ]),
  )
  const manifest = readManifest(join(root, 'package.json'))
  const declared = Object.keys({
    ...manifest?.dependencies,
    ...manifest?.devDependencies,
  })
  return { versions, missing: declared.find((name) => !(name in versions)) }
}

/** Package folders under `modules`, nested installs included. Dot folders hold caches a run rewrites. */
function listPackages(modules: string): string[] {
  if (!existsSync(modules)) return []
  return readdirSync(modules)
    .filter((name) => !name.startsWith('.'))
    .sort()
    .flatMap((name) => {
      const folder = join(modules, name)
      if (name.startsWith('@')) {
        return listPackages(folder).map((path) => `${name}/${path}`)
      }
      const nested = listPackages(join(folder, 'node_modules'))
      return [name, ...nested.map((path) => `${name}/node_modules/${path}`)]
    })
}

interface Manifest {
  readonly version?: string
  readonly dependencies?: Readonly<Record<string, string>>
  readonly devDependencies?: Readonly<Record<string, string>>
}

function readManifest(path: string): Manifest | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Manifest
  } catch {
    return undefined
  }
}
