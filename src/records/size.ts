import { existsSync, type Stats } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecordEntry, RECORD_ROOTS, recordDir, SCRATCH } from '@/roots/record'
import { candidateFolders } from '@/records/backup'

/**
 * The folders a size reading covers at `root`, resolved the way a push resolves its scope.
 * It is the backed set plus scratch, and `.records.git` and `worktrees/` stay out, being the
 * backup history and checkouts with their own removal verb.
 */
export function sizedFolders(root: string): string[] {
  return [...candidateFolders(root), SCRATCH]
}

/**
 * Folders canon writes under `.canon/` alone. They stay out of `RECORD_ENTRIES`, since that
 * list also names what a migration moves out of `.claude/`.
 */
const CANON_ONLY_FOLDERS: readonly string[] = [
  'board',
  'compact',
  'dispatch',
  'video',
]

/** Whether canon writes a folder of this name, so anything else is a stray someone left. */
export function isKnownFolder(folder: string): boolean {
  return isRecordEntry(folder) || CANON_ONLY_FOLDERS.includes(folder)
}

/**
 * The windows a reading reports, in days. A single window cannot separate a folder that grows
 * steadily from one that took a single batch, so there are two.
 */
export const GROWTH_WINDOWS = [7, 30] as const

const DAY_MS = 24 * 60 * 60 * 1000

export interface WindowCount {
  readonly days: number
  readonly files: number
}

export interface FolderSize {
  /** Relative to the record root, which is the name a reader opens. */
  readonly folder: string
  /** True for a folder canon writes, false for a stray one. */
  readonly known: boolean
  readonly present: boolean
  readonly files: number
  readonly bytes: number
  /** `YYYY-MM-DD` of the least and most recently modified file, absent when the folder holds none. */
  readonly oldest?: string
  readonly newest?: string
  readonly touched: readonly WindowCount[]
}

export interface SizeReport {
  readonly ok: true
  readonly root: string
  readonly folders: readonly FolderSize[]
  readonly files: number
  readonly bytes: number
}

export const SIZE_REFUSALS = ['no-folder'] as const

export type SizeRefusal = (typeof SIZE_REFUSALS)[number]

export interface SizeRefused {
  readonly ok: false
  readonly reason: SizeRefusal
  readonly message: string
}

export type SizeOutcome = SizeReport | SizeRefused

/** A file other paths may hold too, which goes only when every one of its `links` does. */
export interface LinkedFile {
  /** Paired with `ino`, since two disks can give one inode number to different files. */
  readonly dev: number
  readonly ino: number
  readonly bytes: number
  readonly links: number
}

interface Walked {
  files: number
  bytes: number
  oldest?: number
  newest?: number
  touched: number[]
  linked: LinkedFile[]
}

/**
 * Renders the calendar date the writer saw, which is the local one. `toISOString` renders in
 * UTC and would date a late-evening file to the next day, and the reading is per-machine
 * already.
 */
export function day(ms: number): string {
  const at = new Date(ms)
  const month = String(at.getMonth() + 1).padStart(2, '0')
  const date = String(at.getDate()).padStart(2, '0')
  return `${at.getFullYear()}-${month}-${date}`
}

/** The file as a linked one, or nothing when this path is its only link. */
export function linkedFiles(info: Stats): LinkedFile[] {
  if (info.nlink <= 1) return []
  return [{ dev: info.dev, ino: info.ino, bytes: info.size, links: info.nlink }]
}

/**
 * Adds one file to the running totals. The window counts read `mtime`, which overstates growth
 * and never understates it, and a machine restored by `canon records pull` re-dates every
 * file, so the caveat is published.
 */
function absorb(into: Walked, info: Stats, now: number): void {
  const mtime = info.mtimeMs
  into.files += 1
  into.bytes += info.size
  into.linked.push(...linkedFiles(info))
  into.oldest = into.oldest === undefined ? mtime : Math.min(into.oldest, mtime)
  into.newest = into.newest === undefined ? mtime : Math.max(into.newest, mtime)

  GROWTH_WINDOWS.forEach((days, index) => {
    if (now - mtime <= days * DAY_MS) into.touched[index] += 1
  })
}

/**
 * Reads one entry, or undefined when it left between the listing and the read, which is the
 * answer the count wants. Every other error propagates, since a permission or IO failure
 * would undercount with nothing said.
 */
async function readSize(path: string): Promise<Stats | undefined> {
  try {
    return await stat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * Walks one folder, counting files and never following a symlink. `isFile()` answers false
 * for a link, so the corpus symlinks into the authoring roots are not counted twice.
 * Files under a `.git/` land in `gitInto`, so a caller can total them apart.
 */
async function walk(
  dir: string,
  into: Walked,
  now: number,
  gitInto: Walked = into,
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    },
  )

  for (const entry of entries) {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) {
      await walk(path, entry.name === '.git' ? gitInto : into, now, gitInto)
      continue
    }
    if (!entry.isFile()) continue

    const info = await readSize(path)
    if (info) absorb(into, info, now)
  }
}

async function measure(
  root: string,
  folder: string,
  now: number,
): Promise<FolderSize> {
  const path = recordDir(root, folder)
  const known = isKnownFolder(folder)
  const empty = GROWTH_WINDOWS.map((days) => ({ days, files: 0 }))

  if (!existsSync(path)) {
    return {
      folder,
      known,
      present: false,
      files: 0,
      bytes: 0,
      touched: empty,
    }
  }

  const walked = emptyWalk()
  await walk(path, walked, now)

  return {
    folder,
    known,
    present: true,
    files: walked.files,
    bytes: walked.bytes,
    oldest: walked.oldest === undefined ? undefined : day(walked.oldest),
    newest: walked.newest === undefined ? undefined : day(walked.newest),
    touched: GROWTH_WINDOWS.map((days, index) => ({
      days,
      files: walked.touched[index],
    })),
  }
}

/**
 * Reports what each record folder holds and how much of it is recent. Every folder is
 * reported whether or not it exists, so the keys are stable. `now` is a parameter so a test
 * can pin the windows.
 */
export async function sizeRecords(
  root: string,
  now: number = Date.now(),
): Promise<SizeOutcome> {
  // Either root answers, so a migrated tree is read, and `present` names the folders held.
  if (!RECORD_ROOTS.some((name) => existsSync(join(root, name)))) {
    return {
      ok: false,
      reason: 'no-folder',
      message: `No ${RECORD_ROOTS.join(' or ')} directory at ${root}, so there are no record folders to read.`,
    }
  }

  // Each folder is walked independently, and `Promise.all` keeps the caller's input order.
  const folders = await Promise.all(
    sizedFolders(root).map((folder) => measure(root, folder, now)),
  )

  return {
    ok: true,
    root,
    folders,
    files: folders.reduce((total, entry) => total + entry.files, 0),
    bytes: folders.reduce((total, entry) => total + entry.bytes, 0),
  }
}

function emptyWalk(): Walked {
  return {
    files: 0,
    bytes: 0,
    touched: GROWTH_WINDOWS.map(() => 0),
    linked: [],
  }
}

/**
 * The file count, byte total, linked files, and newest `mtime` under one path. A background
 * fetch rewrites files under `.git/` in a clone nobody opened, so those count toward the size
 * and date the path only when it holds nothing else.
 */
export async function newestMtime(path: string): Promise<
  | {
      files: number
      bytes: number
      newest?: number
      linked: readonly LinkedFile[]
    }
  | undefined
> {
  if (!existsSync(path)) return undefined

  const own = emptyWalk()
  const git = emptyWalk()
  await walk(path, own, Date.now(), git)

  return {
    files: own.files + git.files,
    bytes: own.bytes + git.bytes,
    newest: own.newest ?? git.newest,
    linked: [...own.linked, ...git.linked],
  }
}

const UNITS = ['B', 'K', 'M', 'G'] as const

/**
 * Renders a byte count at three significant figures or fewer. The reading is a prompt to go
 * and look rather than an accounting figure.
 */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0

  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }

  const rendered =
    unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)
  return `${rendered}${UNITS[unit]}`
}
