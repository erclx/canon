import { existsSync, type Dirent } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { RECORD_LAYOUT_MOVES } from '@/migrate/record-layout'
import { PROMOTED_FOLDERS } from '@/migrate/scratch-evidence'
import { RECORD_ROOTS, recordDir, SCRATCH } from '@/roots/record'
import { citedScratch } from '@/records/cited-scratch'
import { day, type LinkedFile, linkedFiles, newestMtime } from '@/records/size'

const DAY_MS = 24 * 60 * 60 * 1000

/** The default age a unit must clear before it is offered, in days. */
export const DEFAULT_OLDER_THAN_DAYS = 14

/**
 * Reserved subfolders under scratch. The scratch standard bars a session slug
 * from taking one of these five names, so a top-level entry carrying one is
 * always the reserved folder rather than an ordinary candidate.
 */
const RESERVED = ['runs', 'hooks', 'handoff', 'pr', 'render'] as const

/**
 * Pre-split names the scratch rename moved into a reserved subfolder, still at the scratch
 * root on an untouched tree. Reading them as slugs would offer an unread handoff for deletion.
 */
const LEGACY_MOVES: ReadonlyMap<string, string> = new Map([
  ['memory-routing', 'handoff/memory-routing'],
  ['teach-promotion', 'handoff/teach-promotion'],
  ['ui-checklist', 'handoff/ui-checklist'],
  ['pr-poll', 'pr/poll'],
])

/**
 * Scratch-root names a different migration moves out of scratch for good, derived from that
 * migration's own table: `RECORD_LAYOUT_MOVES` and `PROMOTED_FOLDERS`. A project that has not
 * run either still carries these at the scratch root, where an age test would offer them.
 */
function migratedScratchNames(): ReadonlyMap<string, string> {
  const names = new Map<string, string>()

  for (const move of RECORD_LAYOUT_MOVES) {
    if (move.from[0] === SCRATCH && move.from.length >= 2) {
      names.set(move.from[1], 'canon migrate record-layout')
    }
  }

  for (const folder of PROMOTED_FOLDERS) {
    names.set(folder, 'canon migrate scratch-evidence')
  }

  return names
}

const MIGRATED_SCRATCH_NAMES = migratedScratchNames()

export interface PruneUnit {
  /** Relative to the project root, at the scratch spelling the project carries. */
  readonly path: string
  readonly files: number
  readonly bytes: number
  /** The bytes a removal gives back, leaving out a file still linked from outside the unit. */
  readonly freed: number
  /** `YYYY-MM-DD` of the most recently modified file, absent when the unit holds none. */
  readonly newest?: string
}

/** An old unit a record names, which `--write` deletes only when the caller names it too. */
export interface CitedUnit extends PruneUnit {
  /** The records naming the unit or a path inside it, sorted and relative to the project root. */
  readonly citedBy: readonly string[]
}

export interface PruneSkip {
  readonly path: string
  readonly reason: string
}

export interface PruneFailure {
  readonly path: string
  readonly message: string
}

export interface PruneReport {
  readonly ok: true
  readonly root: string
  readonly olderThan: number
  readonly candidates: readonly PruneUnit[]
  readonly cited: readonly CitedUnit[]
  readonly kept: readonly PruneUnit[]
  readonly skipped: readonly PruneSkip[]
  readonly deleted: readonly string[]
  readonly failed: readonly PruneFailure[]
}

export const PRUNE_REFUSALS = ['no-folder', 'no-unit'] as const

export type PruneRefusal = (typeof PRUNE_REFUSALS)[number]

export interface PruneRefused {
  readonly ok: false
  readonly reason: PruneRefusal
  readonly message: string
}

export type PruneOutcome = PruneReport | PruneRefused

/** A unit still carrying the filesystem paths a write deletes, ahead of the public shape. */
interface RawUnit {
  readonly path: string
  readonly files: number
  readonly bytes: number
  readonly freed: number
  readonly newestMs?: number
  readonly targets: readonly string[]
}

function describeFailure(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

/**
 * The part of `bytes` that comes back when every path behind it goes. `bytes` counts a linked
 * file once per path, so each is taken out, then added back once when all its links are here.
 */
export function freedBytes(
  bytes: number,
  linked: readonly LinkedFile[],
): number {
  const found = new Map<string, number>()
  let freed = bytes

  for (const file of linked) {
    const key = `${file.dev}:${file.ino}`
    const seen = (found.get(key) ?? 0) + 1
    found.set(key, seen)
    freed -= file.bytes
    if (seen === file.links) freed += file.bytes
  }

  return freed
}

function toPublic(unit: RawUnit): PruneUnit {
  return {
    path: unit.path,
    files: unit.files,
    bytes: unit.bytes,
    freed: unit.freed,
    newest: unit.newestMs === undefined ? undefined : day(unit.newestMs),
  }
}

/** A unit with no files, empty subfolders included, is offered whatever its age. */
function isPrunable(unit: RawUnit, thresholdMs: number, now: number): boolean {
  if (unit.files === 0) return true
  return unit.newestMs !== undefined && now - unit.newestMs > thresholdMs
}

async function listDir(dir: string): Promise<Dirent[]> {
  return readdir(dir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    },
  )
}

async function statFile(path: string): Promise<
  | {
      files: number
      bytes: number
      newest: number
      linked: readonly LinkedFile[]
    }
  | undefined
> {
  try {
    const info = await stat(path)
    return {
      files: 1,
      bytes: info.size,
      newest: info.mtimeMs,
      linked: linkedFiles(info),
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function unitFromFolder(
  displayPath: string,
  absPath: string,
): Promise<RawUnit> {
  const info = await newestMtime(absPath)
  return {
    path: displayPath,
    files: info?.files ?? 0,
    bytes: info?.bytes ?? 0,
    freed: info ? freedBytes(info.bytes, info.linked) : 0,
    newestMs: info?.newest,
    targets: [absPath],
  }
}

async function unitFromFile(
  displayPath: string,
  absPath: string,
): Promise<RawUnit | undefined> {
  const info = await statFile(absPath)
  if (!info) return undefined

  return {
    path: displayPath,
    files: info.files,
    bytes: info.bytes,
    freed: freedBytes(info.bytes, info.linked),
    newestMs: info.newest,
    targets: [absPath],
  }
}

interface Member {
  /** Relative to the review folder, so a name inside `evidence/` carries that prefix. */
  readonly name: string
  readonly path: string
  readonly isFolder: boolean
}

/** One unit spanning several files and folders, for the per-pull-request grouping. */
async function groupedUnit(
  displayPath: string,
  members: readonly Member[],
): Promise<RawUnit> {
  const infos = await Promise.all(
    members.map(({ path, isFolder }) =>
      isFolder ? newestMtime(path) : statFile(path),
    ),
  )

  let bytes = 0
  let newestMs: number | undefined
  let count = 0

  for (const info of infos) {
    if (!info) continue
    count += info.files
    bytes += info.bytes
    if (info.newest === undefined) continue
    newestMs =
      newestMs === undefined ? info.newest : Math.max(newestMs, info.newest)
  }

  return {
    path: displayPath,
    files: count,
    bytes,
    freed: freedBytes(
      bytes,
      infos.flatMap((info) => info?.linked ?? []),
    ),
    newestMs,
    targets: members.map((member) => member.path),
  }
}

async function membersOf(reviewDir: string, prefix: string): Promise<Member[]> {
  const entries = await listDir(join(reviewDir, prefix))
  return entries
    .filter((entry) => entry.isFile() || entry.isDirectory())
    .map((entry) => ({
      name: `${prefix}${entry.name}`,
      path: join(reviewDir, prefix, entry.name),
      isFolder: entry.isDirectory(),
    }))
}

/**
 * The pull request a review name carries, as `4038/`, `body-4038-<sha>.md`, and
 * `head-tree-4038-main.json` do. A commit sha never reads as one, since a digit run has to
 * fill its whole dash-separated part.
 */
const REVIEW_NUMBER = /^(?:evidence\/)?(?:[a-z]+-)*(\d+)(?=[-.]|$)/

/**
 * A review folder groups by pull request rather than reporting as one folder unit, since a pass
 * on any pull request would keep every finished one. A name carrying no number stands alone.
 */
async function reviewUnits(
  displayPath: string,
  reviewDir: string,
): Promise<RawUnit[]> {
  const [direct, evidence] = await Promise.all([
    membersOf(reviewDir, ''),
    membersOf(reviewDir, 'evidence/'),
  ])
  const groups = new Map<string, Member[]>()

  for (const member of [...direct, ...evidence]) {
    if (member.isFolder && member.name === 'evidence') continue
    const key = REVIEW_NUMBER.exec(member.name)?.[1] ?? member.name
    const list = groups.get(key) ?? []
    list.push(member)
    groups.set(key, list)
  }

  return Promise.all(
    Array.from(groups.entries(), ([key, members]) =>
      groupedUnit(`${displayPath}/${key}`, members),
    ),
  )
}

async function oneHookUnits(
  displayPath: string,
  hookDir: string,
): Promise<RawUnit[]> {
  const markers = await listDir(hookDir)
  const units = await Promise.all(
    markers
      .filter((marker) => marker.isFile())
      .map((marker) =>
        unitFromFile(
          `${displayPath}/${marker.name}`,
          join(hookDir, marker.name),
        ),
      ),
  )

  return units.filter((unit): unit is RawUnit => unit !== undefined)
}

async function hookUnits(
  displayPath: string,
  hooksDir: string,
): Promise<RawUnit[]> {
  const hooks = await listDir(hooksDir)
  const perHook = await Promise.all(
    hooks
      .filter((hook) => hook.isDirectory())
      .map((hook) =>
        oneHookUnits(`${displayPath}/${hook.name}`, join(hooksDir, hook.name)),
      ),
  )

  return perHook.flat()
}

async function onePrSub(
  displayPath: string,
  subDir: string,
  name: string,
): Promise<{ units: RawUnit[]; skipped: PruneSkip[] }> {
  if (name === 'poll') {
    return {
      units: [],
      skipped: [
        { path: displayPath, reason: 'a live poll baseline, never offered' },
      ],
    }
  }

  if (name === 'review' || name === 'review-ui') {
    return { units: await reviewUnits(displayPath, subDir), skipped: [] }
  }

  return { units: [await unitFromFolder(displayPath, subDir)], skipped: [] }
}

async function prUnits(
  displayPath: string,
  prDir: string,
): Promise<{
  units: RawUnit[]
  skipped: PruneSkip[]
}> {
  const subs = await listDir(prDir)
  const results = await Promise.all(
    subs
      .filter((sub) => sub.isDirectory())
      .map((sub) =>
        onePrSub(`${displayPath}/${sub.name}`, join(prDir, sub.name), sub.name),
      ),
  )

  return {
    units: results.flatMap((result) => result.units),
    skipped: results.flatMap((result) => result.skipped),
  }
}

async function reservedUnits(
  name: (typeof RESERVED)[number],
  displayPath: string,
  absPath: string,
): Promise<{ units: RawUnit[]; skipped: PruneSkip[] }> {
  if (name === 'handoff') {
    return {
      units: [],
      skipped: [
        {
          path: displayPath,
          reason:
            'a reader deletes a handoff itself, so it is never offered here',
        },
      ],
    }
  }

  if (name === 'hooks') {
    return { units: await hookUnits(displayPath, absPath), skipped: [] }
  }

  if (name === 'pr') {
    return prUnits(displayPath, absPath)
  }

  // 'runs' and 'render': every direct subfolder is one unit.
  const subs = await listDir(absPath)
  const units = await Promise.all(
    subs
      .filter((sub) => sub.isDirectory())
      .map((sub) =>
        unitFromFolder(`${displayPath}/${sub.name}`, join(absPath, sub.name)),
      ),
  )
  return { units, skipped: [] }
}

async function processEntry(
  scratchDisplay: string,
  scratchDir: string,
  name: string,
): Promise<{ units: RawUnit[]; skipped: PruneSkip[] }> {
  const abs = join(scratchDir, name)
  const displayPath = `${scratchDisplay}/${name}`

  const legacyTarget = LEGACY_MOVES.get(name)
  if (legacyTarget !== undefined) {
    return {
      units: [],
      skipped: [
        {
          path: displayPath,
          reason: `moved to ${scratchDisplay}/${legacyTarget}, move or clear it by hand`,
        },
      ],
    }
  }

  const migrationVerb = MIGRATED_SCRATCH_NAMES.get(name)
  if (migrationVerb !== undefined) {
    return {
      units: [],
      skipped: [
        {
          path: displayPath,
          reason: `moves out under a different migration, run ${migrationVerb} to clear it`,
        },
      ],
    }
  }

  if ((RESERVED as readonly string[]).includes(name)) {
    return reservedUnits(name as (typeof RESERVED)[number], displayPath, abs)
  }

  return { units: [await unitFromFolder(displayPath, abs)], skipped: [] }
}

async function looseFileEntry(
  displayPath: string,
  absPath: string,
): Promise<{ units: RawUnit[]; skipped: PruneSkip[] }> {
  const unit = await unitFromFile(displayPath, absPath)
  return { units: unit === undefined ? [] : [unit], skipped: [] }
}

/**
 * Every top-level entry is independent, per the concurrency standard's rule
 * against running independent async work sequentially, so a scratch folder
 * carrying dozens of slugs is walked concurrently rather than one at a time.
 */
async function collectUnits(
  scratchDisplay: string,
  scratchDir: string,
): Promise<{ units: RawUnit[]; skipped: PruneSkip[] }> {
  const entries = await listDir(scratchDir)
  const results = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() || entry.isFile())
      .map((entry) =>
        entry.isDirectory()
          ? processEntry(scratchDisplay, scratchDir, entry.name)
          : looseFileEntry(
              `${scratchDisplay}/${entry.name}`,
              join(scratchDir, entry.name),
            ),
      ),
  )

  return {
    units: results.flatMap((result) => result.units),
    skipped: results.flatMap((result) => result.skipped),
  }
}

/**
 * The records naming each unit, keyed by its path. A record holds the unit it names a path
 * inside, found by climbing from that path, and one naming only a parent of a unit holds nothing.
 */
async function readCitations(
  root: string,
  scratchDir: string,
  units: readonly RawUnit[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  if (units.length === 0) return new Map()

  const unitAt = new Map<string, string>()
  for (const unit of units) {
    unitAt.set(relative(scratchDir, join(root, unit.path)), unit.path)
    for (const target of unit.targets) {
      unitAt.set(relative(scratchDir, target), unit.path)
    }
  }

  const citedBy = new Map<string, Set<string>>()
  for (const [path, records] of await citedScratch(root)) {
    for (let at = path; at !== '.'; at = dirname(at)) {
      const unit = unitAt.get(at)
      if (unit === undefined) continue
      const naming = citedBy.get(unit) ?? new Set()
      for (const record of records) naming.add(record)
      citedBy.set(unit, naming)
      break
    }
  }

  return new Map(
    Array.from(citedBy, ([unit, records]) => [unit, [...records].sort()]),
  )
}

async function deleteUnits(
  units: readonly RawUnit[],
): Promise<{ deleted: string[]; failed: PruneFailure[] }> {
  const settled = await Promise.allSettled(
    units.map(async (unit) => {
      await Promise.all(
        unit.targets.map((target) =>
          rm(target, { recursive: true, force: true }),
        ),
      )
      return unit.path
    }),
  )

  const deleted: string[] = []
  const failed: PruneFailure[] = []

  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      deleted.push(result.value)
    } else {
      failed.push({
        path: units[index].path,
        message: describeFailure(result.reason),
      })
    }
  })

  return { deleted, failed }
}

interface Selection {
  /** Units a path names outright, which a write takes even when a record names them. */
  readonly named: readonly RawUnit[]
  /** Units inside a folder a path names, which a write leaves when a record names them. */
  readonly inside: readonly RawUnit[]
  readonly unmatched: readonly string[]
}

/**
 * The units `paths` select, and the paths selecting none. A path is compared with the listed units
 * and never opened, so one leaving scratch matches nothing. The scratch folder itself is refused
 * too, since it would select every old entry.
 */
function selectUnits(
  root: string,
  scratchDisplay: string,
  units: readonly RawUnit[],
  paths: readonly string[],
): Selection {
  const at = (path: string): string => relative(root, resolve(root, path))
  const holds = (folder: string, unit: RawUnit): boolean =>
    folder.startsWith(`${scratchDisplay}/`) &&
    unit.path.startsWith(`${folder}/`)

  const wanted = new Set(paths.map(at))
  const folders = [...wanted]

  return {
    named: units.filter((unit) => wanted.has(unit.path)),
    inside: units.filter(
      (unit) =>
        !wanted.has(unit.path) && folders.some((folder) => holds(folder, unit)),
    ),
    unmatched: paths.filter(
      (path) =>
        !units.some((unit) => unit.path === at(path) || holds(at(path), unit)),
    ),
  }
}

/**
 * Reports scratch nobody has touched inside the age window, and deletes it only when asked.
 * `paths` narrows the run to those units or folders of them, and a write takes a cited unit only
 * by its own path. Reads mtime as `sizeRecords` does, so a restored machine offers nothing.
 */
export async function pruneScratch(
  root: string,
  olderThanDays: number,
  write: boolean,
  paths: readonly string[] = [],
  now: number = Date.now(),
): Promise<PruneOutcome> {
  if (!RECORD_ROOTS.some((name) => existsSync(join(root, name)))) {
    return {
      ok: false,
      reason: 'no-folder',
      message: `No ${RECORD_ROOTS.join(' or ')} directory at ${root}, so there is no scratch folder to prune.`,
    }
  }

  const scratchDir = recordDir(root, SCRATCH)
  const scratchDisplay = relative(root, scratchDir)

  const { units, skipped } = await collectUnits(scratchDisplay, scratchDir)

  const thresholdMs = olderThanDays * DAY_MS
  const old = units.filter((unit) => isPrunable(unit, thresholdMs, now))
  const fresh = units.filter((unit) => !isPrunable(unit, thresholdMs, now))

  const { named, inside, unmatched } = selectUnits(
    root,
    scratchDisplay,
    old,
    paths,
  )
  if (unmatched.length > 0) {
    return {
      ok: false,
      reason: 'no-unit',
      message: `Not an entry older than ${olderThanDays} days or a folder holding one, so nothing was deleted: ${unmatched.join(', ')}. Name each path as canon records prune-tmp lists it.`,
    }
  }

  const isNarrowed = paths.length > 0
  const prunable = isNarrowed ? [...named, ...inside] : old
  const citations = await readCitations(root, scratchDir, prunable)
  const candidates = prunable.filter((unit) => !citations.has(unit.path))
  const cited = prunable.flatMap((unit) => {
    const citedBy = citations.get(unit.path)
    return citedBy === undefined ? [] : [{ ...toPublic(unit), citedBy }]
  })

  const takesCited = new Set(named)
  const { deleted, failed } = write
    ? await deleteUnits(
        prunable.filter(
          (unit) => takesCited.has(unit) || !citations.has(unit.path),
        ),
      )
    : { deleted: [], failed: [] }

  return {
    ok: true,
    root,
    olderThan: olderThanDays,
    candidates: candidates.map(toPublic),
    cited,
    kept: isNarrowed ? [] : fresh.map(toPublic),
    skipped: isNarrowed ? [] : skipped,
    deleted,
    failed,
  }
}
