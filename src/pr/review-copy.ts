import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { listWorktrees } from '@/git/worktree'
import {
  addPinnedCheckout,
  checkoutParent,
  loadPreviewConfig,
  type PinnedCheckout,
  removePinnedCheckout,
} from '@/pr/drive-copy'
import { loadProveConfig } from '@/pr/prove'

/** The locked install per lockfile, first match winning, a modern yarn aside. */
const LOCKED_INSTALLS: readonly (readonly [string, readonly string[]])[] = [
  ['bun.lock', ['bun', 'install', '--frozen-lockfile']],
  ['bun.lockb', ['bun', 'install', '--frozen-lockfile']],
  ['pnpm-lock.yaml', ['pnpm', 'install', '--frozen-lockfile']],
  ['yarn.lock', ['yarn', 'install', '--frozen-lockfile']],
  ['package-lock.json', ['npm', 'ci']],
  ['uv.lock', ['uv', 'sync', '--frozen']],
]

const EXECUTABLE_BITS = 0o111

export interface ReviewCopy {
  /** The temp folder holding everything below, which a removal takes whole. */
  readonly folder: string
  readonly checkout: string
  /** An empty folder for test repositories. */
  readonly scratch: string
  /** The folder a shell puts first on `PATH`, and an upward search finds unaided. */
  readonly bin: string
  /** The project's commands `bin` provides, sorted. */
  readonly commands: readonly string[]
  /** The commands declared with no usable file in the checkout, sorted, so a call by name reaches an installed one. */
  readonly missing: readonly string[]
  /** What was installed, absent when the commit names no install and holds no lockfile. */
  readonly install?: readonly string[]
}

export type ReviewCopyRun =
  | { readonly kind: 'ready'; readonly copy: ReviewCopy }
  | (Extract<PinnedCheckout, { kind: 'failed' }> & {
      readonly install?: readonly string[]
    })

export interface ReviewCopyInput {
  /** Any checkout of the repository, whose own files are never read or run. */
  readonly repo: string
  readonly number: number
  /** The branch fetched from `origin` when the commit is not local. */
  readonly branch: string
  readonly commit: string
}

export interface ReviewCopyRemoval {
  readonly removed: readonly string[]
  readonly left: readonly { readonly path: string; readonly detail: string }[]
}

/** The install a checkout declares for its preview or its proof, or else its lockfile's. */
export function installFor(checkout: string): readonly string[] | undefined {
  const preview = loadPreviewConfig(checkout)
  if (preview.kind === 'read' && preview.config.install !== undefined) {
    return preview.config.install
  }
  const prove = loadProveConfig(checkout)
  if (prove.kind === 'read' && prove.config.install !== undefined) {
    return prove.config.install
  }
  const locked = LOCKED_INSTALLS.find(([lock]) =>
    existsSync(join(checkout, lock)),
  )
  return locked?.[0] === 'yarn.lock' &&
    existsSync(join(checkout, '.yarnrc.yml'))
    ? ['yarn', 'install', '--immutable']
    : locked?.[1]
}

/**
 * Lays out a throwaway copy of `commit`. The `node_modules/.bin` sits above both
 * folders because a tool such as lint-staged searches upward for a command and
 * then beside Node, so an installed copy there beats anything on `PATH`.
 */
export async function makeReviewCopy(
  input: ReviewCopyInput,
): Promise<ReviewCopyRun> {
  const folder = mkdtempSync(join(checkoutParent(), folderPrefix(input.number)))
  let install: readonly string[] | undefined
  const added = await addPinnedCheckout({
    worktree: input.repo,
    branch: input.branch,
    commit: input.commit,
    parent: folder,
    install: (checkout) => (install = installFor(checkout)),
  })
  const installed = install === undefined ? {} : { install }
  if (added.kind === 'failed') {
    rmSync(folder, { recursive: true, force: true })
    return { ...added, ...installed }
  }

  const scratch = join(folder, 'scratch')
  const bin = join(folder, 'node_modules', '.bin')
  mkdirSync(scratch)
  mkdirSync(bin, { recursive: true })
  return {
    kind: 'ready',
    copy: {
      folder,
      checkout: added.path,
      scratch,
      bin,
      ...linkCommands(added.path, bin),
      ...installed,
    },
  }
}

/**
 * Removes every copy made for `number`, found through git's own worktree list
 * so no record can go stale. A copy it could not remove is named under `left`.
 */
export async function removeReviewCopies(
  repo: string,
  number: number,
): Promise<ReviewCopyRemoval> {
  const removed: string[] = []
  const left: { path: string; detail: string }[] = []
  for (const { path } of await listWorktrees(repo)) {
    const folder = dirname(path)
    if (!basename(folder).startsWith(folderPrefix(number))) continue
    try {
      const removal = await removePinnedCheckout(repo, path, folder)
      if (removal.removed) {
        rmSync(folder, { recursive: true, force: true })
        removed.push(folder)
      } else {
        left.push({ path: folder, detail: removal.detail })
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      left.push({ path: folder, detail })
    }
  }
  return { removed, left }
}

function folderPrefix(number: number): string {
  return `canon-review-${number}-`
}

/** Links each declared command into `bin`, making its file executable as a package manager's own install does. */
function linkCommands(
  checkout: string,
  bin: string,
): Pick<ReviewCopy, 'commands' | 'missing'> {
  const commands: string[] = []
  const missing: string[] = []
  for (const [name, file] of declaredCommands(checkout)) {
    const target = commandFile(checkout, file)
    if (target === undefined || !isPlainName(name)) {
      missing.push(name)
      continue
    }
    const { mode } = statSync(target)
    if ((mode & EXECUTABLE_BITS) === 0)
      chmodSync(target, mode | EXECUTABLE_BITS)
    symlinkSync(target, join(bin, name))
    commands.push(name)
  }
  return { commands: commands.sort(), missing: missing.sort() }
}

function isPlainName(name: string): boolean {
  return name !== '' && !name.startsWith('.') && basename(name) === name
}

/** The file a command points at, or undefined when it is absent, no file, or outside the checkout. */
function commandFile(checkout: string, file: string): string | undefined {
  const path = join(checkout, file)
  if (!existsSync(path)) return undefined
  const target = realpathSync(path)
  return target.startsWith(checkout + sep) && statSync(target).isFile()
    ? target
    : undefined
}

/** The `bin` entries of the checkout's `package.json`, a lone path taking the package's own name. */
function declaredCommands(checkout: string): readonly [string, string][] {
  const { name, bin } = readPackage(join(checkout, 'package.json'))
  if (typeof bin === 'string') {
    return typeof name === 'string' ? [[basename(name), bin]] : []
  }
  return Object.entries(bin ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  )
}

function readPackage(path: string): { name?: unknown; bin?: unknown } {
  if (!existsSync(path)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}
