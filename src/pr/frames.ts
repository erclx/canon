import { readFile } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { REEL_MAX_BYTES } from '@/take/reel'
import { type BeatStrings, readReelStrings } from '@/take/strings'

/** The branch holding review frames. It never merges into a branch anyone checks out. */
export const FRAMES_BRANCH = 'canon/frames'

/** The branch frames lived on before the rename. A drop and a prune drain it and an add never writes it. */
export const LEGACY_FRAMES_BRANCH = 'canon-frames'

/** The eight bytes every PNG opens with. A frame that lacks them embeds as a broken image. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** A WebP opens on `RIFF`, four bytes of size, then `WEBP`. */
const RIFF = [0x52, 0x49, 0x46, 0x46]
const WEBP = [0x57, 0x45, 0x42, 0x50]

const SHORT_HEAD_LENGTH = 7

const HEAD_PATTERN = /^[0-9a-f]{7,40}$/

/** A compact UTC instant such as `20261002T154450Z`, the form `date -u +%Y%m%dT%H%M%SZ` prints. */
const PASS_PATTERN = /^\d{8}T\d{6}Z$/

/** How many times an add rebuilds on a tip another writer moved. */
const ADD_ATTEMPTS = 3

/** One half of a reference address. It opens on a letter or digit and holds no separator, so `..` and `/` cannot survive it. */
const REFERENCE_PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const FOLDER_PATTERN = /^pr-(\d+)$/

const DAY_MS = 86_400_000

const THEMES = ['dark', 'light'] as const

export type FrameTheme = (typeof THEMES)[number]

export interface TreeEntry {
  readonly path: string
  readonly mode: string
  readonly type: 'blob' | 'tree'
  readonly sha: string
}

export type Tip =
  | { readonly kind: 'found'; readonly commit: string; readonly tree: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable' }

/** How a ref write landed. `conflict` means another writer holds the ref the call expected to own. */
export type RefWrite = 'ok' | 'conflict' | 'failed'

export interface PullClosure {
  readonly state: 'open' | 'closed'
  readonly closedAt?: string
}

/**
 * The git data API calls a frame write needs, injected so the logic runs
 * without a network. Every read that fails returns undefined rather than
 * throwing, and each caller decides what an absent answer means.
 */
export interface FramesApi {
  readTip(): Promise<Tip>
  listTree(tree: string): Promise<readonly TreeEntry[] | undefined>
  createBlob(base64: string): Promise<string | undefined>
  createTree(
    entries: readonly TreeEntry[],
    base?: string,
  ): Promise<string | undefined>
  createCommit(
    message: string,
    tree: string,
    parents: readonly string[],
  ): Promise<string | undefined>
  createRef(commit: string): Promise<RefWrite>
  moveRef(commit: string, force: boolean): Promise<RefWrite>
  deleteRef(): Promise<boolean>
  readPull(number: number): Promise<PullClosure | undefined>
}

export type FramesRefusal = 'unreadable-tip' | 'push-failed' | 'ref-conflict'

export interface FrameInput {
  readonly number: number
  readonly head: string
  readonly pass: string
  readonly box?: number
  readonly reference?: string
  readonly theme?: FrameTheme
  /** The width the pass's reel was filmed at, in place of a box or a reference. */
  readonly reelWidth?: number
  readonly bytes: Uint8Array
}

export type ReelRead =
  | { readonly kind: 'read'; readonly bytes: Uint8Array }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'too-large'; readonly size: number }

export type PushResult =
  | {
      readonly kind: 'pushed'
      readonly commit: string
      readonly path: string
      readonly created: boolean
    }
  | { readonly kind: 'refused'; readonly reason: FramesRefusal }

/** The part of one pull request's folder a drop removes, a head's passes or one of them. */
export interface DropScope {
  readonly head: string
  readonly pass?: string
}

export type DropResult =
  | {
      readonly kind: 'dropped'
      /** The pull requests whose whole folder went. */
      readonly removed: readonly number[]
      /** The folders a scoped drop removed, empty when it found none, absent on a whole drop. */
      readonly paths?: readonly string[]
      readonly commit?: string
      readonly deleted?: boolean
      readonly legacy?: true
    }
  | { readonly kind: 'refused'; readonly reason: FramesRefusal }

export type PruneResult =
  | {
      readonly kind: 'dropped'
      readonly removed: readonly number[]
      readonly kept: readonly number[]
      readonly unread: readonly number[]
      readonly commit?: string
      readonly deleted?: boolean
      readonly legacy?: true
    }
  | { readonly kind: 'refused'; readonly reason: FramesRefusal }

/** Whether a value names a commit, so a branch name or a path never becomes a folder. */
export function isFrameHead(head: string): boolean {
  return HEAD_PATTERN.test(head)
}

/** Whether a value is a compact UTC stamp, the only pass segment the path takes. */
export function isFramePass(pass: string): boolean {
  return PASS_PATTERN.test(pass)
}

/** Whether a value names a theme a box can be shot at, the only theme segment the path takes. */
export function isFrameTheme(theme: string): theme is FrameTheme {
  return (THEMES as readonly string[]).includes(theme)
}

/**
 * Where a frame lands. The pass segment keeps a second pass at the same head
 * from replacing the image an earlier review comment shows, since a branch-path
 * link reads whatever the path holds now. The theme segment keeps shots apart.
 */
export function framePath(
  number: number,
  head: string,
  pass: string,
  box: number,
  theme?: FrameTheme,
): string {
  const name = theme === undefined ? `box-${box}` : `box-${box}-${theme}`
  return `pr-${number}/${head.slice(0, SHORT_HEAD_LENGTH)}/${pass}/${name}.png`
}

/**
 * The embed link, by branch path rather than by commit, since a commit-pinned
 * link would stop resolving once GitHub collects the commit. It is the blob
 * form `canon pr evidence` embeds, which a private repository's browser can open.
 */
export function frameLink(repo: string, path: string): string {
  return `https://github.com/${repo}/blob/${FRAMES_BRANCH}/${path}?raw=true`
}

/**
 * The file-name slug of a `<page>/<frame>` address, or undefined when it would
 * not round-trip: each half opens on a letter or digit, holds only
 * `[A-Za-z0-9._-]`, and carries no `--`, so no path escapes the folder.
 */
export function referenceSlug(address: string): string | undefined {
  const parts = address.split('/')
  if (parts.length !== 2) return undefined
  const [page, frame] = parts as [string, string]
  const valid = [page, frame].every(
    (part) => REFERENCE_PART.test(part) && !part.includes('--'),
  )
  return valid ? `${page}--${frame}` : undefined
}

/**
 * Where a design reference capture lands, beside the evidence frames of one
 * pass. The slug repeats for one reference, so a second capture in a pass
 * overwrites only itself. Undefined when the address has no valid slug.
 */
export function referencePath(
  number: number,
  head: string,
  pass: string,
  address: string,
): string | undefined {
  const slug = referenceSlug(address)
  if (slug === undefined) return undefined
  return `pr-${number}/${head.slice(0, SHORT_HEAD_LENGTH)}/${pass}/ref-${slug}.png`
}

/** Where a pass's reel lands, one per width beside its box frames, so two widths in one pass never collide. */
export function reelPath(
  number: number,
  head: string,
  pass: string,
  width: number,
): string {
  return `pr-${number}/${head.slice(0, SHORT_HEAD_LENGTH)}/${pass}/reel-${width}.webp`
}

/** A reel path `reelPath` writes, or the bare `reel.webp` one written before reels carried a width. */
const REEL_PATH =
  /^pr-\d+\/[0-9a-f]+\/(\d{8}T\d{6}Z)\/reel(?:-([1-9]\d*))?\.webp$/

/** The widest reel of the newest pass among the paths, a bare `reel.webp` reading as 1280, or undefined when none is a reel. */
export function newestReelPath(paths: readonly string[]): string | undefined {
  const reels = paths.flatMap((path) => {
    const match = REEL_PATH.exec(path)
    return match?.[1] === undefined
      ? []
      : [{ path, pass: match[1], width: Number(match[2] ?? 1280) }]
  })
  reels.sort((a, b) => a.pass.localeCompare(b.pass) || a.width - b.width)
  return reels.at(-1)?.path
}

/** The reel's bytes, refusing a file that is absent, not a WebP, or past the cap. */
export async function readReel(path: string): Promise<ReelRead> {
  const bytes = await readFile(path).catch(() => undefined)
  if (bytes === undefined || bytes.length <= 12) return { kind: 'unreadable' }
  const webp =
    RIFF.every((byte, index) => bytes[index] === byte) &&
    WEBP.every((byte, index) => bytes[index + 8] === byte)
  if (!webp) return { kind: 'unreadable' }
  if (bytes.length > REEL_MAX_BYTES) {
    return { kind: 'too-large', size: bytes.length }
  }
  return { kind: 'read', bytes: new Uint8Array(bytes) }
}

/** What a string on screen gives away about the machine that filmed it. */
export type LocalKind = 'home-folder' | 'user-name' | 'jobs-folder'

/** The machine's own names, read at push time and passed in, never stored. */
export interface LocalMachine {
  readonly home: string
  readonly user: string
  /** Where background sessions keep their scratch, which an app can show under a `~`. */
  readonly jobs: string
}

/** One kind of local text one beat showed. It names no value, since a refusal can itself be posted. */
export interface LocalHit {
  readonly beat: string
  readonly kind: LocalKind
}

export type ReelScan =
  | { readonly kind: 'clean' }
  | { readonly kind: 'unscanned'; readonly strings: 'missing' | 'malformed' }
  | { readonly kind: 'local-text'; readonly hits: readonly LocalHit[] }

/** A folder shorter than this names the root, which every path would match. */
const MIN_FOLDER_LENGTH = 2

const WORD = '[A-Za-z0-9_]'

function folderOf(path: string): string | undefined {
  const folder = path.endsWith(sep) ? path.slice(0, -1) : path
  return folder.length < MIN_FOLDER_LENGTH ? undefined : folder
}

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** A folder whose children are named for accounts, on Linux, macOS, and Windows. */
const HOMES_FOLDER = '[/\\\\](?:home|users)'

/**
 * Matches the public `owner/name` standing alone, as a package, or on github.com.
 * One inside a longer path or name never matches, since `/mnt/c/Users/<owner>/<name>`
 * names an account on this machine.
 */
function publicAddress(repo: string): RegExp {
  const before = `(?<![\\w/\\\\~.:@…-]|[/\\\\]\\s+|${HOMES_FOLDER}\\W+)`
  const host = '(?:https?://|(?:ssh://)?git@)?github\\.com[/:]'
  const after = '(?!\\.*[\\w/\\\\-])'
  return new RegExp(
    `${before}(?:${host}|@)?${literal(repo)}(?:\\.git)?${after}`,
    'gi',
  )
}

/**
 * A string ending in a folder and its closing slash, or in a folder of homes and
 * any punctuation, which a page can draw apart from the rest of the path. A
 * slash alone is a typed key or a separator.
 */
const PARENT_FOLDER = new RegExp(
  `[^\\s/\\\\].*[/\\\\]$|${HOMES_FOLDER}\\W*$`,
  'i',
)

/**
 * Each kind of local text each beat showed, in beat order. The user name matches
 * as a whole word outside the home folder and the public address `repo` names.
 * The jobs folder matches by its path under the home too, so a `~` still reads.
 */
export function localText(
  beats: readonly BeatStrings[],
  machine: LocalMachine,
  repo?: string,
): LocalHit[] {
  const home = folderOf(machine.home)
  const jobs = folderOf(machine.jobs)
  const underHome =
    home !== undefined && jobs?.startsWith(`${home}${sep}`)
      ? relative(home, jobs)
      : undefined
  const user =
    machine.user === ''
      ? undefined
      : new RegExp(`(?<!${WORD})${literal(machine.user)}(?!${WORD})`, 'i')
  const address = repo ? publicAddress(repo) : undefined
  const outsideAddress = (text: string, beside: readonly string[]) =>
    address === undefined || beside.some((other) => PARENT_FOLDER.test(other))
      ? text
      : text.replace(address, ' ')
  const shows: Record<
    LocalKind,
    (text: string, beside: readonly string[]) => boolean
  > = {
    'home-folder': (text) => home !== undefined && text.includes(home),
    'user-name': (text, beside) =>
      user !== undefined &&
      user.test(
        outsideAddress(
          home === undefined ? text : text.replaceAll(home, ''),
          beside,
        ),
      ),
    'jobs-folder': (text) =>
      jobs !== undefined &&
      (text.includes(jobs) ||
        (underHome !== undefined && text.includes(underHome))),
  }
  const kinds: readonly LocalKind[] = [
    'home-folder',
    'user-name',
    'jobs-folder',
  ]
  return beats.flatMap((beat) =>
    kinds
      .filter((kind) =>
        beat.strings.some((text) => shows[kind](text, beat.strings)),
      )
      .map((kind) => ({ beat: beat.name, kind })),
  )
}

/**
 * Scans the strings filmed beside a reel before it goes public. A reel with no
 * strings, or strings no reader trusts, is unscanned and never clean. `repo` is
 * the `owner/name` GitHub reports, the one spelling of the user name that passes.
 */
export function scanReel(
  path: string,
  machine: LocalMachine,
  repo?: string,
): ReelScan {
  const read = readReelStrings(path)
  if (read.kind !== 'read') return { kind: 'unscanned', strings: read.kind }
  const hits = localText(read.beats, machine, repo)
  return hits.length === 0 ? { kind: 'clean' } : { kind: 'local-text', hits }
}

/** The frame's bytes, or undefined when the file is absent, empty, or not a PNG. */
export async function readFrame(path: string): Promise<Uint8Array | undefined> {
  const bytes = await readFile(path).catch(() => undefined)
  if (bytes === undefined || bytes.length <= PNG_SIGNATURE.length) {
    return undefined
  }
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
    ? new Uint8Array(bytes)
    : undefined
}

/**
 * Commits one frame onto the branch, creating it with a root commit when
 * missing. The ref only fast-forwards, so a drop or add landing between the read
 * and the move fails the move, and the add rebuilds on the tip that writer left.
 */
export async function pushFrame(
  api: FramesApi,
  input: FrameInput,
): Promise<PushResult> {
  const path =
    input.reelWidth !== undefined
      ? reelPath(input.number, input.head, input.pass, input.reelWidth)
      : input.reference === undefined
        ? framePath(
            input.number,
            input.head,
            input.pass,
            input.box ?? 0,
            input.theme,
          )
        : referencePath(input.number, input.head, input.pass, input.reference)
  if (path === undefined) return { kind: 'refused', reason: 'push-failed' }
  const blob = await api.createBlob(Buffer.from(input.bytes).toString('base64'))
  if (blob === undefined) return { kind: 'refused', reason: 'push-failed' }
  const entry: TreeEntry = { path, mode: '100644', type: 'blob', sha: blob }
  const message =
    input.reelWidth !== undefined
      ? `chore(frames): add ${input.reelWidth} reel of #${input.number}`
      : input.reference === undefined
        ? `chore(frames): add box ${input.box} of #${input.number}`
        : `chore(frames): add reference ${input.reference} of #${input.number}`

  for (let attempt = 0; attempt < ADD_ATTEMPTS; attempt += 1) {
    const tip = await api.readTip()
    if (tip.kind === 'unreadable') {
      return { kind: 'refused', reason: 'unreadable-tip' }
    }

    const base = tip.kind === 'found' ? tip.tree : undefined
    const tree = await api.createTree([entry], base)
    if (tree === undefined) return { kind: 'refused', reason: 'push-failed' }
    const parents = tip.kind === 'found' ? [tip.commit] : []
    const commit = await api.createCommit(message, tree, parents)
    if (commit === undefined) return { kind: 'refused', reason: 'push-failed' }

    const write =
      tip.kind === 'found'
        ? await api.moveRef(commit, false)
        : await api.createRef(commit)
    if (write === 'failed') return { kind: 'refused', reason: 'push-failed' }
    if (write === 'ok') {
      return { kind: 'pushed', commit, path, created: tip.kind === 'missing' }
    }
  }
  return { kind: 'refused', reason: 'ref-conflict' }
}

function folderNumber(entry: TreeEntry): number | undefined {
  if (entry.type !== 'tree') return undefined
  const match = FOLDER_PATTERN.exec(entry.path)
  return match?.[1] === undefined ? undefined : Number(match[1])
}

async function readFolders(
  api: FramesApi,
): Promise<
  | { readonly kind: 'read'; readonly entries: readonly TreeEntry[] }
  | { readonly kind: 'missing' }
  | { readonly kind: 'refused'; readonly reason: FramesRefusal }
> {
  const tip = await api.readTip()
  if (tip.kind === 'missing') return { kind: 'missing' }
  if (tip.kind === 'unreadable') {
    return { kind: 'refused', reason: 'unreadable-tip' }
  }
  const entries = await api.listTree(tip.tree)
  if (entries === undefined) {
    return { kind: 'refused', reason: 'unreadable-tip' }
  }
  return { kind: 'read', entries }
}

/**
 * Rewrites the branch without the named pull requests' folders, as one root
 * commit the ref is force-moved to, since a plain delete commit would keep every
 * dropped image reachable. A branch left empty is deleted.
 */
async function rewriteWithout(
  api: FramesApi,
  entries: readonly TreeEntry[],
  drop: ReadonlySet<number>,
): Promise<DropResult> {
  const removed = entries
    .map(folderNumber)
    .filter((n): n is number => n !== undefined && drop.has(n))
    .sort((a, b) => a - b)
  if (removed.length === 0) return { kind: 'dropped', removed: [] }

  const kept = entries.filter((entry) => {
    const n = folderNumber(entry)
    return n === undefined || !drop.has(n)
  })
  if (kept.length === 0) {
    return (await api.deleteRef())
      ? { kind: 'dropped', removed, deleted: true }
      : { kind: 'refused', reason: 'push-failed' }
  }

  const message = `chore(frames): drop ${removed.map((n) => `#${n}`).join(', ')}`
  const commit = await rewriteTo(api, kept, message)
  return commit === undefined
    ? { kind: 'refused', reason: 'push-failed' }
    : { kind: 'dropped', removed, commit }
}

/** Force-moves the ref to one root commit holding `entries`, or returns undefined when a write failed. */
async function rewriteTo(
  api: FramesApi,
  entries: readonly TreeEntry[],
  message: string,
): Promise<string | undefined> {
  const tree = await api.createTree(entries)
  if (tree === undefined) return undefined
  const commit = await api.createCommit(message, tree, [])
  if (commit === undefined) return undefined
  return (await api.moveRef(commit, true)) === 'ok' ? commit : undefined
}

/** The entries with `old` swapped for a tree at the same path, or left out when nothing is kept under it. */
async function withFolder(
  api: FramesApi,
  entries: readonly TreeEntry[],
  old: TreeEntry,
  kept: readonly TreeEntry[],
): Promise<readonly TreeEntry[] | undefined> {
  const others = entries.filter((entry) => entry !== old)
  if (kept.length === 0) return others
  const sha = await api.createTree(kept)
  return sha === undefined ? undefined : [...others, { ...old, sha }]
}

/**
 * Rewrites the branch without one head's folder under a pull request, or one
 * pass under it. A scope naming nothing writes nothing, and one emptying the
 * folder falls to the whole drop, which deletes a branch left empty.
 */
async function dropScoped(
  api: FramesApi,
  number: number,
  scope: DropScope,
): Promise<DropResult> {
  const nothing: DropResult = { kind: 'dropped', removed: [], paths: [] }
  const unreadable: DropResult = { kind: 'refused', reason: 'unreadable-tip' }
  const failed: DropResult = { kind: 'refused', reason: 'push-failed' }
  const folders = await readFolders(api)
  if (folders.kind === 'missing') return nothing
  if (folders.kind === 'refused') return folders

  const pull = folders.entries.find((entry) => folderNumber(entry) === number)
  if (pull === undefined) return nothing
  const heads = await api.listTree(pull.sha)
  if (heads === undefined) return unreadable
  const short = scope.head.slice(0, SHORT_HEAD_LENGTH)
  const head = heads.find((entry) => isFolder(entry, short))
  if (head === undefined) return nothing

  let path = `${pull.path}/${short}`
  let keptPasses: readonly TreeEntry[] = []
  if (scope.pass !== undefined) {
    const passes = await api.listTree(head.sha)
    if (passes === undefined) return unreadable
    const pass = passes.find((entry) => isFolder(entry, scope.pass ?? ''))
    if (pass === undefined) return nothing
    path = `${path}/${pass.path}`
    keptPasses = passes.filter((entry) => entry !== pass)
  }

  const keptHeads = await withFolder(api, heads, head, keptPasses)
  if (keptHeads === undefined) return failed
  if (keptHeads.length === 0) {
    const whole = await rewriteWithout(api, folders.entries, new Set([number]))
    return whole.kind === 'refused' ? whole : { ...whole, paths: [path] }
  }
  const kept = await withFolder(api, folders.entries, pull, keptHeads)
  if (kept === undefined) return failed
  const commit = await rewriteTo(api, kept, `chore(frames): drop ${path}`)
  return commit === undefined
    ? failed
    : { kind: 'dropped', removed: [], paths: [path], commit }
}

function isFolder(entry: TreeEntry, name: string): boolean {
  return entry.type === 'tree' && entry.path === name
}

/**
 * Drops the named pull requests' frames, or with a `scope` the one head or
 * pass of the first, which is the only number a scoped drop takes.
 */
export async function dropFrames(
  api: FramesApi,
  numbers: readonly number[],
  scope?: DropScope,
): Promise<DropResult> {
  const [first] = numbers
  if (scope !== undefined && first !== undefined) {
    return dropScoped(api, first, scope)
  }
  const folders = await readFolders(api)
  if (folders.kind === 'missing') return { kind: 'dropped', removed: [] }
  if (folders.kind === 'refused') return folders
  return rewriteWithout(api, folders.entries, new Set(numbers))
}

/**
 * Whether a pull request's frames are past keeping. Only a pull request
 * reading closed, with a close date strictly older than the window, expires,
 * so a reopened one, an unread one, and one at the boundary all stay.
 */
export function isExpired(
  closure: PullClosure | undefined,
  days: number,
  now: Date,
): boolean {
  if (closure?.state !== 'closed' || closure.closedAt === undefined) {
    return false
  }
  const closed = Date.parse(closure.closedAt)
  if (Number.isNaN(closed)) return false
  return now.getTime() - closed > days * DAY_MS
}

/**
 * Drops every pull request on the branch that closed more than `days` ago, in
 * one rewrite. A pull request whose state could not be read is kept and
 * listed under `unread`, so a failed read never deletes frames.
 */
export async function pruneFrames(
  api: FramesApi,
  days: number,
  now: Date,
): Promise<PruneResult> {
  const folders = await readFolders(api)
  if (folders.kind === 'missing') {
    return { kind: 'dropped', removed: [], kept: [], unread: [] }
  }
  if (folders.kind === 'refused') return folders

  const numbers = folders.entries
    .map(folderNumber)
    .filter((n): n is number => n !== undefined)
  const closures = await Promise.all(numbers.map((n) => api.readPull(n)))
  const expired = new Set<number>()
  const kept: number[] = []
  const unread: number[] = []
  numbers.forEach((n, index) => {
    const closure = closures[index]
    if (closure === undefined) unread.push(n)
    if (isExpired(closure, days, now)) expired.add(n)
    else kept.push(n)
  })

  const result = await rewriteWithout(api, folders.entries, expired)
  if (result.kind === 'refused') return result
  return {
    ...result,
    kept: kept.sort((a, b) => a - b),
    unread: unread.sort((a, b) => a - b),
  }
}

function mergeNumbers(
  first: readonly number[],
  second: readonly number[],
): number[] {
  return [...new Set([...first, ...second])].sort((a, b) => a - b)
}

/** Whether a drain pass changed the legacy ref, by removing a folder or deleting it. */
function touchedLegacy(result: DropResult): boolean {
  return (
    result.kind === 'dropped' &&
    (result.removed.length > 0 ||
      (result.paths?.length ?? 0) > 0 ||
      result.deleted === true)
  )
}

/**
 * Drops on the current branch, then on the legacy one. The legacy pass only
 * removes, and a refusal there never fails a drop the current branch finished,
 * since a token may be unable to read the legacy ref at all.
 */
export async function dropFramesWithLegacy(
  api: FramesApi,
  legacy: FramesApi,
  numbers: readonly number[],
  scope?: DropScope,
): Promise<DropResult> {
  const current = await dropFrames(api, numbers, scope)
  if (current.kind === 'refused') return current
  const drained = await dropFrames(legacy, numbers, scope)
  if (drained.kind === 'refused' || !touchedLegacy(drained)) return current
  return {
    ...current,
    removed: mergeNumbers(current.removed, drained.removed),
    ...(scope !== undefined && {
      paths: [...new Set([...(current.paths ?? []), ...(drained.paths ?? [])])],
    }),
    legacy: true,
  }
}

/** The prune counterpart of `dropFramesWithLegacy`, with the same legacy semantics. */
export async function pruneFramesWithLegacy(
  api: FramesApi,
  legacy: FramesApi,
  days: number,
  now: Date,
): Promise<PruneResult> {
  const current = await pruneFrames(api, days, now)
  if (current.kind === 'refused') return current
  const drained = await pruneFrames(legacy, days, now)
  if (drained.kind === 'refused') return current
  const touched = drained.removed.length > 0 || drained.deleted === true
  const kept = mergeNumbers(current.kept, drained.kept)
  const unread = mergeNumbers(current.unread, drained.unread)
  return {
    ...current,
    removed: mergeNumbers(current.removed, drained.removed),
    kept,
    unread,
    ...(touched && { legacy: true as const }),
  }
}
