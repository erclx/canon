import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listRepositoryFiles } from '@/git/files'
import { bodyLines } from '@/markdown/scan'
import { isVerbChange } from '@/records/callers'
import {
  covers,
  parseBullet,
  readBullets,
  shorten,
  spans,
} from '@/records/counterpart'
import { CREATION_ROOT, isRecordEntry, RECORD_ROOTS } from '@/roots/record'

/** What a plan's coverage checks read off the project beside the plan text. */
export interface CoverageRoot {
  /** Whether the project ships skills, where a command or skill change owes `## Descriptions`. */
  readonly shipsSkills: boolean
  /** Every file in the repository, or nothing where git cannot list them. */
  readonly pages: readonly string[] | undefined
  /** Reads a project-relative file, or nothing where it cannot be read. */
  readonly read: (rel: string) => string | undefined
}

export interface CoverageFinding {
  readonly kind:
    | 'case-unhandled'
    | 'descriptions-missing'
    | 'description-malformed'
    | 'description-unsearched'
    | 'description-unlisted'
  readonly subject: string
  readonly message: string
}

export async function readCoverageRoot(root: string): Promise<CoverageRoot> {
  const texts = new Map<string, string | undefined>()

  return {
    shipsSkills: existsSync(join(root, 'claude', 'skills')),
    pages: await listRepositoryFiles(root),
    read: (rel) => {
      if (!texts.has(rel)) {
        const path = join(root, rel)
        texts.set(
          rel,
          existsSync(path) ? readFileSync(path, 'utf8') : undefined,
        )
      }
      return texts.get(rel)
    },
  }
}

const NONE_IDENTIFIED = /^(?:- )?None identified\.$/
const HEADING = /^#{1,6}\s/

/**
 * Keeps a section's bullets and drops its headings, lead sentences, and
 * `None identified.` lines, which `readBullets` would join onto the bullet
 * above them.
 */
function sectionBullets(lines: readonly string[]): string[] {
  const kept: string[] = []
  let inProse = true
  let afterBlank = false

  for (const line of lines) {
    if (line.trim() === '') {
      afterBlank = true
      continue
    }
    if (NONE_IDENTIFIED.test(line.trim())) continue
    if (line.trim().startsWith('- ')) inProse = false
    else if (HEADING.test(line) || (afterBlank && !/^\s/.test(line))) {
      inProse = true
    }
    if (!inProse) kept.push(line)
    afterBlank = false
  }

  return readBullets(kept)
}

/** The paths ahead of each entry's colon, which are the ones the branch writes. */
function listedPaths(filesToTouch: readonly string[]): string[] {
  return filesToTouch
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .flatMap((line) => parseBullet(line).paths)
}

/** Reads a phrase and a page alike, whatever the line breaks, code marks, and case. */
function flatten(text: string): string {
  return text.replaceAll('`', '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function quoted(text: string): string[] {
  return [...text.matchAll(/"([^"]+)"/g)]
    .map((match) => match[1])
    .filter((words) => flatten(words) !== '')
}

export const SECTION = /^(?:##[ \t]+(.+?)|\*\*(.+?):\*\*)[ \t]*$/

/**
 * The fenced blocks of `## Verbatim`, read off the raw text since the section
 * split drops every fence. A lead sentence is left out, since a Replace quotes
 * the wording it retires there.
 */
function settledWording(text: string): string {
  const blocks: string[] = []
  let inside = false

  for (const line of bodyLines(text)) {
    if (line.fenced) {
      if (inside) blocks.push(line.text)
      continue
    }
    const marker = SECTION.exec(line.text.trim())
    if (marker) inside = (marker[1] ?? marker[2]) === 'Verbatim'
  }

  return flatten(blocks.join('\n'))
}

const HANDLED_BY = 'handled by'
const NONE_WITH_REASON = /:\s*none,\s*\S/i
const SPAN_OR_QUOTE = /`[^`]*`|"[^"]*"/g

const CASE_FORM =
  'Write it as "- <case>: <what must happen>, handled by `<path under ## Files to touch>`", with "<words from a ## Verbatim block>" in place of the path, or as "- <case>: none, <why nothing changes there>". Settle a case nothing handles with the operator.'

function namesFile(span: string): boolean {
  return /^[^\s/]\S*$/.test(span) && /\/|\.[A-Za-z][A-Za-z0-9]*$/.test(span)
}

/** What is wrong with the handler a case names, or nothing where it holds. */
function handlerGap(
  bullet: string,
  listed: readonly string[],
  settled: string,
): string | undefined {
  // A colon inside a span or a quote belongs to the case, never to its verdict.
  if (NONE_WITH_REASON.test(bullet.replace(SPAN_OR_QUOTE, 'x'))) {
    return undefined
  }

  const at = bullet.toLowerCase().lastIndexOf(HANDLED_BY)
  const handler = at === -1 ? '' : bullet.slice(at + HANDLED_BY.length)
  const words = quoted(handler)
  const isListed = (path: string) => listed.some((one) => covers(one, path))
  const paths = spans(handler.replace(/"[^"]+"/g, '')).filter(
    (span) => namesFile(span) || isListed(span),
  )

  if (words.length === 0 && paths.length === 0) {
    return 'names no file and no settled words that handle it.'
  }

  const unlisted = paths.filter((path) => !isListed(path))
  const unsettled = words.filter((one) => !settled.includes(flatten(one)))
  const gaps = [
    ...unlisted.map((path) => `${path}, which ## Files to touch does not list`),
    ...unsettled.map((one) => `"${one}", which no ## Verbatim block holds`),
  ]
  return gaps.length > 0
    ? `is handled by ${gaps.join(', and by ')}.`
    : undefined
}

function checkCases(
  focus: readonly string[],
  listed: readonly string[],
  settled: string,
): CoverageFinding[] {
  return sectionBullets(focus).flatMap((bullet) => {
    const gap = handlerGap(bullet, listed, settled)
    if (gap === undefined) return []
    return [
      {
        kind: 'case-unhandled' as const,
        subject: shorten(bullet),
        message: `${gap} ${CASE_FORM}`,
      },
    ]
  })
}

const SKILL_FILE = /^(?:\.claude|claude|plugins\/[^/]+)\/skills\//
const SEARCHED = /^-\s*searched:/i
const PAGE_VERDICT = /^(?:here|none),\s*\S/i
const PAGE_LIMIT = 10

const SEARCH_FORM =
  'Write each search as "- Searched: "<phrase telling the old behavior>"", in double quotes.'
const PAGE_FORM =
  'Write it as "- `<page or folder>`: here, <what changes>" or "- `<page or folder>`: none, <why it stays true>".'

/** A markdown page describing the project, which a changelog or a session record never is. */
function isPage(path: string): boolean {
  if (!/\.mdx?$/i.test(path) || /(?:^|\/)CHANGELOG\.md$/i.test(path)) {
    return false
  }
  const [root, entry] = path.split('/')
  if (root === CREATION_ROOT) return false
  return !(RECORD_ROOTS.some((one) => one === root) && isRecordEntry(entry))
}

function searchPages(
  phrases: readonly string[],
  covered: readonly string[],
  pages: readonly string[],
  read: CoverageRoot['read'],
): CoverageFinding[] {
  const open = pages
    .filter(isPage)
    .filter((page) => !covered.some((one) => covers(one, page)))
    .map((page) => ({ page, text: flatten(read(page) ?? '') }))

  return phrases.flatMap((phrase) => {
    const hits = open.filter(({ text }) => text.includes(flatten(phrase)))
    if (hits.length === 0) return []

    const named = hits.slice(0, PAGE_LIMIT).map(({ page }) => page)
    const more = hits.length - named.length
    return [
      {
        kind: 'description-unlisted' as const,
        subject: phrase,
        message: `is still on ${named.join(', ')}${more > 0 ? `, and ${more} more` : ''}, which neither ## Files to touch nor a ## Descriptions bullet covers. ${PAGE_FORM}`,
      },
    ]
  })
}

function checkDescriptions(
  section: readonly string[] | undefined,
  listed: readonly string[],
  context: CoverageRoot,
): CoverageFinding[] {
  if (section === undefined) {
    const changed = listed.find(
      (path) => isVerbChange(path) || SKILL_FILE.test(path),
    )
    if (!context.shipsSkills || changed === undefined) return []
    return [
      {
        kind: 'descriptions-missing',
        subject: '## Descriptions',
        message: `is owed, since the plan changes ${changed} and says nothing about the pages describing the old behavior. ${SEARCH_FORM} Write None identified. when no text describes it.`,
      },
    ]
  }

  const bullets = sectionBullets(section)
  const considered = section.some((line) => NONE_IDENTIFIED.test(line.trim()))
  if (bullets.length === 0 && considered) return []

  const searches = bullets.filter((bullet) => SEARCHED.test(bullet))
  const phrases = searches.flatMap(quoted)
  const pages = bullets
    .filter((bullet) => !SEARCHED.test(bullet))
    .map(parseBullet)
  const readable = pages.filter(
    (one) => one.paths.length > 0 && PAGE_VERDICT.test(one.verdict ?? ''),
  )

  const findings: CoverageFinding[] = pages
    .filter((one) => !readable.includes(one))
    .map((one) => ({
      kind: 'description-malformed',
      subject: shorten(one.text),
      message: `states no backticked path before a colon, or no here or none with a reason after it. ${PAGE_FORM}`,
    }))

  for (const search of searches) {
    if (quoted(search).length > 0) continue
    findings.push({
      kind: 'description-unsearched',
      subject: shorten(search),
      message: `holds no phrase in double quotes, so this search never ran. ${SEARCH_FORM}`,
    })
  }

  if (searches.length === 0) {
    findings.push({
      kind: 'description-unsearched',
      subject: '## Descriptions',
      message: `carries no Searched bullet, so nothing was searched. ${SEARCH_FORM}`,
    })
  } else if (phrases.length > 0 && context.pages === undefined) {
    findings.push({
      kind: 'description-unsearched',
      subject: '## Descriptions',
      message:
        'was not checked, since git could not list the files of this project.',
    })
  } else if (context.pages !== undefined) {
    const covered = [...listed, ...readable.flatMap((one) => one.paths)]
    findings.push(...searchPages(phrases, covered, context.pages, context.read))
  }

  return findings
}

/**
 * Reports each `## Review focus` case naming nothing in the plan that handles
 * it, and each page still telling the behavior `## Descriptions` searched for.
 */
export function checkCoverage(
  text: string,
  sections: ReadonlyMap<string, readonly string[]>,
  context: CoverageRoot,
): CoverageFinding[] {
  const listed = listedPaths(sections.get('Files to touch') ?? [])

  return [
    ...checkCases(
      sections.get('Review focus') ?? [],
      listed,
      settledWording(text),
    ),
    ...checkDescriptions(sections.get('Descriptions'), listed, context),
  ]
}
