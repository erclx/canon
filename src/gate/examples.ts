import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { plural } from '@/cli/ui'
import { isOverWordCap, measureRequirements } from '@/context/requirements'
import { measureDesignProse } from '@/design/budget'
import type { Measure } from '@/gate/measures'
import {
  checkDump,
  checkPlan,
  checkTrack,
  type Finding,
} from '@/records/validate'

export const EXAMPLES_DIR = 'examples'
export const EXAMPLES_INDEX = join(EXAMPLES_DIR, 'index.md')
const STAMPS_PREFIX = 'stamps/'
export const STAMPS_DIR = join(EXAMPLES_DIR, 'stamps')

/**
 * A stamp is the first eight hex digits of the standard's sha256, so any edit
 * to the standard, a typo fix included, moves it.
 */
export function standardStamp(source: string): string {
  return createHash('sha256').update(source).digest('hex').slice(0, 8)
}

interface Stamp {
  readonly standard: string
  readonly stamp: string
}

interface Entry {
  /** Relative to `examples/`, ending in `/` for a folder record. */
  readonly target: string
  readonly standards: readonly string[]
}

const ENTRY_LINK = /^-[ \t]+\[[^\]]+\]\(([^)\s#]+)\)/
const STANDARDS_LEAD = 'Read against '
const STANDARD_SPAN = /`([^`\s]+\.md)`/g
const STAMP_VALUE = /^[0-9a-f]{8}$/

function readEntries(source: string): Entry[] {
  return source.split('\n').flatMap((line) => {
    const target = ENTRY_LINK.exec(line)?.[1]
    if (target === undefined || /^[a-z]+:/.test(target)) return []
    const cited = line.split(STANDARDS_LEAD).slice(1).join(STANDARDS_LEAD)
    const standards = [...cited.matchAll(STANDARD_SPAN)].map(
      (match) => match[1],
    )
    return [{ target, standards }]
  })
}

/** Where an example's stamps sit, relative to `examples/`. */
function stampFile(target: string): string {
  return `${STAMPS_PREFIX}${target.replace(/(?:\.md|\/)$/, '')}.toml`
}

/**
 * Whether a written path belongs to the example a stamp file covers, both
 * relative to the repository root. The stamp file counts as part of its example.
 */
export function isStampedBy(written: string, stampPath: string): boolean {
  const example = join(
    EXAMPLES_DIR,
    stampPath.slice(`${STAMPS_DIR}/`.length).replace(/\.toml$/, ''),
  )
  return (
    written === stampPath ||
    written === example ||
    written === `${example}.md` ||
    written.startsWith(`${example}/`)
  )
}

/**
 * Undefined for a file holding anything but quoted paths at stamps, so a file
 * nobody can read never passes for one that stamps nothing.
 */
export function parseStamps(source: string): readonly Stamp[] | undefined {
  let table: object
  try {
    table = Bun.TOML.parse(source)
  } catch {
    return undefined
  }
  const stamps: Stamp[] = []
  for (const [standard, stamp] of Object.entries(table)) {
    if (typeof stamp !== 'string' || !STAMP_VALUE.test(stamp)) return undefined
    stamps.push({ standard, stamp })
  }
  return stamps
}

async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(join(dir, prefix), { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? listFiles(dir, `${prefix}${entry.name}/`)
        : Promise.resolve([`${prefix}${entry.name}`]),
    ),
  )
  return nested.flat()
}

function folderFindings(rel: string, findings: readonly Finding[]): string[] {
  return findings.map((found) =>
    `${rel}${found.subject} ${found.message}`.trim(),
  )
}

type Validate = (root: string, rel: string) => Promise<string[]>

/**
 * The record kinds whose shape a validator already reads, keyed by where the
 * example sits. A kind absent here is held by its stamp alone, since its
 * standard has no validator to reuse.
 */
const VALIDATORS: readonly (readonly [RegExp, Validate])[] = [
  [
    /^planning\/feature-[^/]+\.md$/,
    async (root, rel) =>
      checkPlan(basename(rel), await readFile(join(root, rel), 'utf8')).map(
        (found) => `${rel} ${found.subject} ${found.message}`,
      ),
  ],
  [
    /^research\/groundwork\/[^/]+\/$/,
    async (root, rel) =>
      folderFindings(rel, await checkTrack(join(root, rel), basename(rel))),
  ],
  [
    /^research\/(?:intake|drive)\/[^/]+\/$/,
    async (root, rel) =>
      folderFindings(rel, await checkDump(join(root, rel), basename(rel))),
  ],
  [
    /(?:^|\/)DESIGN\.md$/,
    async (root, rel) =>
      measureDesignProse(await readFile(join(root, rel), 'utf8')).map(
        (finding) => `${finding} in ${rel}`,
      ),
  ],
  [
    /(?:^|\/)REQUIREMENTS\.md$/,
    async (root, rel) => {
      const report = await measureRequirements(root, rel)
      return report !== undefined && isOverWordCap(report)
        ? [
            `${rel} holds ${report.words} words against its cap of ${report.wordCap}`,
          ]
        : []
    },
  ],
]

/** The finding for one standard an example follows, or none when it is current. */
async function standardFindings(
  root: string,
  rel: string,
  file: string,
  standard: string,
  stamp: string | undefined,
): Promise<string[]> {
  if (!existsSync(join(root, standard))) {
    return [`${rel} is read against ${standard}, which does not exist.`]
  }
  const current = standardStamp(await readFile(join(root, standard), 'utf8'))
  if (stamp === undefined) {
    return [
      `${rel} has no stamp for ${standard}. Reread ${rel} against it, then write \`"${standard}" = "${current}"\` in ${file}.`,
    ]
  }
  if (current === stamp) return []
  return [
    `${standard} changed since ${rel} was stamped at ${stamp}. Reread ${rel} against it, then set its stamp in ${file} to ${current}.`,
  ]
}

async function stampFindings(
  root: string,
  rel: string,
  entry: Entry,
): Promise<string[]> {
  if (entry.standards.length === 0) {
    return [
      `${rel} names no standard in ${EXAMPLES_INDEX}, so no edit to its standard reaches it.`,
    ]
  }
  const file = join(EXAMPLES_DIR, stampFile(entry.target))
  const path = join(root, file)
  const stamps = existsSync(path)
    ? parseStamps(await readFile(path, 'utf8'))
    : []
  if (stamps === undefined) {
    return [
      `${file} could not be read as one quoted standard path and its stamp per line, so ${rel} was not checked.`,
    ]
  }

  const unnamed = stamps
    .filter(({ standard }) => !entry.standards.includes(standard))
    .map(
      ({ standard }) =>
        `${file} stamps ${standard}, which the entry for ${rel} in ${EXAMPLES_INDEX} does not name.`,
    )
  const perStandard = await Promise.all(
    entry.standards.map((standard) =>
      standardFindings(
        root,
        rel,
        file,
        standard,
        stamps.find((held) => held.standard === standard)?.stamp,
      ),
    ),
  )
  return [...unnamed, ...perStandard.flat()]
}

async function entryFindings(root: string, entry: Entry): Promise<string[]> {
  // `join` keeps a trailing slash, so a folder target stays one here.
  const rel = join(EXAMPLES_DIR, entry.target)
  if (!existsSync(join(root, rel))) {
    return [`${EXAMPLES_INDEX} links ${rel}, which does not exist.`]
  }
  const validate = VALIDATORS.find(([pattern]) => pattern.test(entry.target))
  const [stamps, shape] = await Promise.all([
    stampFindings(root, rel, entry),
    validate === undefined ? Promise.resolve([]) : validate[1](root, rel),
  ])
  return [...stamps, ...shape]
}

function unindexedFindings(
  files: readonly string[],
  entries: readonly Entry[],
): string[] {
  return files
    .filter((file) => file !== 'index.md' && !file.startsWith(STAMPS_PREFIX))
    .filter(
      (file) =>
        !entries.some((entry) =>
          entry.target.endsWith('/')
            ? file.startsWith(entry.target)
            : file === entry.target,
        ),
    )
    .map(
      (file) =>
        `${join(EXAMPLES_DIR, file)} has no entry in ${EXAMPLES_INDEX}, so no standard holds it.`,
    )
}

function orphanFindings(
  files: readonly string[],
  entries: readonly Entry[],
): string[] {
  const expected = new Set(entries.map((entry) => stampFile(entry.target)))
  return files
    .filter((file) => file.startsWith(STAMPS_PREFIX) && !expected.has(file))
    .map(
      (file) =>
        `${join(EXAMPLES_DIR, file)} stamps no example in ${EXAMPLES_INDEX}. Delete it, or move it to its example's path.`,
    )
}

/**
 * Holds every worked record under `examples/` to the standard its index entry
 * names, through the validator that kind already has, and to the stamp of that
 * standard, so a standard edit fails here until someone rereads the example.
 */
export const recordExamples: Measure = async (ctx) => {
  let source: string
  let files: string[]
  try {
    source = await readFile(join(ctx.root, EXAMPLES_INDEX), 'utf8')
    files = await listFiles(join(ctx.root, EXAMPLES_DIR))
  } catch {
    return {
      emissions: [],
      unmeasured: `${EXAMPLES_INDEX} could not be read, so no example was checked.`,
    }
  }

  const entries = readEntries(source)
  const perEntry = await Promise.all(
    entries.map((entry) => entryFindings(ctx.root, entry)),
  )
  const failures = [
    ...unindexedFindings(files, entries),
    ...orphanFindings(files, entries),
    ...perEntry.flat(),
  ]
  const standards = new Set(entries.flatMap((entry) => entry.standards))

  if (failures.length > 0) return { emissions: [], failure: failures.join(' ') }
  return {
    emissions: [
      {
        kind: 'info',
        text: `${plural(entries.length, 'example')} held to ${plural(standards.size, 'standard')}`,
      },
    ],
  }
}
