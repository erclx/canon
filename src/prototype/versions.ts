import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

/**
 * Owns `versions.md` and the names of the saved pages beside it. A person edits
 * the list by hand, so a line missing its asker or look still reads, and the
 * next number comes from the highest one in use rather than from a count.
 */

const LIST = 'versions.md'
const SOURCE = 'source'

export interface Version {
  readonly n: number
  readonly date: string
  readonly what: string
  /** Absent on a line written by hand without it. */
  readonly who?: string
  /** `same`, `asked`, or the board frame picked. Absent as `who` is. */
  readonly look?: string
}

const LINE = /^- \*\*(\d+)\*\*.*?(\d{4}-\d\d-\d\d): (.*)$/gm
const ASKED = /^(.*) Asked by (.*?)\.?(?: Look: (.*?)\.?)?$/

/** Newest first. A number listed twice keeps its later line. */
export function parseVersions(text: string): Version[] {
  const byNumber = new Map<number, Version>()
  for (const [, n, date = '', rest = ''] of text.matchAll(LINE)) {
    const [, what = rest.trim(), who, look] = rest.trim().match(ASKED) ?? []
    byNumber.set(Number(n), {
      n: Number(n),
      date,
      what,
      ...(who ? { who } : {}),
      ...(look ? { look } : {}),
    })
  }
  return [...byNumber.values()].sort((a, b) => b.n - a.n)
}

export function readVersions(folder: string): Version[] {
  const path = join(folder, LIST)
  return existsSync(path) ? parseVersions(readFileSync(path, 'utf8')) : []
}

export function appendVersion(
  folder: string,
  version: Required<Version>,
): void {
  const path = join(folder, LIST)
  const text = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const lead = text === '' ? heading(basename(folder)) : ''
  const gap = text === '' || text.endsWith('\n') ? '' : '\n'
  const line = `- **${version.n}**, ${version.date}: ${sentence(version.what)} Asked by ${sentence(version.who)} Look: ${version.look}.\n`
  appendFileSync(path, `${lead}${gap}${line}`)
}

function heading(name: string): string {
  return [
    `# Versions of ${name}`,
    '',
    `Each page as it was written is in \`${SOURCE}/\`. To go back to one, copy it over \`page.html\` and publish it, which gives it a new number.`,
    '',
    '',
  ].join('\n')
}

/** One line ending on a full stop, since the reader splits a line on them. */
function sentence(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ')
  return /[.!?]$/.test(line) ? line : `${line}.`
}

export function versionFile(n: number): string {
  return `v${String(n).padStart(2, '0')}.html`
}

/** The page as its author wrote it, before anything is added to it. */
export function sourcePath(folder: string, n: number): string {
  return join(folder, SOURCE, versionFile(n))
}

/** The page as a reader opens it, with the shared styles in and no bar. */
export function shownPath(folder: string, n: number): string {
  return join(folder, versionFile(n))
}

export function nextNumber(folder: string): number {
  return (
    Math.max(
      0,
      ...savedNumbers(join(folder, SOURCE)),
      ...savedNumbers(folder),
      ...readVersions(folder).map(({ n }) => n),
    ) + 1
  )
}

/** Saved pages with no line, which a publish that stopped halfway leaves behind. */
export function unlistedNumbers(folder: string): number[] {
  const listed = new Set(readVersions(folder).map(({ n }) => n))
  return savedNumbers(join(folder, SOURCE)).filter((n) => !listed.has(n))
}

function savedNumbers(directory: string): number[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .flatMap((name) => name.match(/^v(\d+)\.html$/)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => a - b)
}
