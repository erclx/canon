import { bodyLines, linesOutsideFences, maskCodeSpans } from '@/markdown/scan'
import { readTranscriptLines } from '@/sessions/lines'
import { entryMessage, parseEntry } from '@/sessions/tail'

/** A page a plan lists as read, with the text it holds now. */
export interface ListedPage {
  readonly path: string
  readonly text: string
}

/** How many of a page's compared lines the session was shown. */
export interface PageSeen {
  readonly path: string
  readonly shown: number
  readonly total: number
}

/** A line this long is prose a search for one word would not print by chance. */
const LONG_LINE = 60

/** Compared by its opening, so output shortened by `cut` still counts. */
const OPENING = 70

/**
 * The openings a page is recognized by. A page with no long line falls back to
 * the longer half of what it has, so it is still compared.
 */
function pageOpenings(text: string): Set<string> {
  const lines = bodyLines(text)
    .map((line) => line.text.trimEnd())
    .filter((line) => line !== '')
  const longest = lines.reduce((most, line) => Math.max(most, line.length), 0)
  const floor = longest >= LONG_LINE ? LONG_LINE : longest / 2

  return new Set(
    lines
      .filter((line) => line.length >= floor)
      .map((line) => line.slice(0, OPENING)),
  )
}

type Block = Record<string, unknown>

function blocksOf(content: unknown, type: string): Block[] {
  if (!Array.isArray(content)) return []
  return content.filter(
    (block: unknown): block is Block =>
      typeof block === 'object' &&
      block !== null &&
      'type' in block &&
      block.type === type,
  )
}

/** The text one transcript entry's tool results showed the session. */
function resultTexts(raw: string): string[] {
  const entry = parseEntry(raw)
  if (entry === null) return []

  return blocksOf(entryMessage(entry).content, 'tool_result')
    .flatMap(({ content }) =>
      typeof content === 'string'
        ? [content]
        : blocksOf(content, 'text').map((block) => block.text),
    )
    .filter((text): text is string => typeof text === 'string')
}

/**
 * Counts how much of each page the session's tools returned, whichever tool
 * printed it. A page with no body is left out, and a transcript that will not
 * read answers nothing.
 */
export function readPagesSeen(
  pages: readonly ListedPage[],
  transcript: string,
): PageSeen[] | undefined {
  const tracked = pages
    .map(({ path, text }) => {
      const unseen = pageOpenings(text)
      return { path, unseen, total: unseen.size }
    })
    .filter((page) => page.total > 0)

  const read = readTranscriptLines(transcript, ['tool_result'], (line) => {
    for (const shown of resultTexts(line.text)) {
      for (const { unseen } of tracked) {
        for (const opening of unseen) {
          if (shown.includes(opening)) unseen.delete(opening)
        }
      }
    }
  })
  if (read === undefined) return undefined

  return tracked.map(({ path, unseen, total }) => ({
    path,
    shown: total - unseen.size,
    total,
  }))
}

const IMPORT = /(?<!\S)@(?:\.\/)?(\S+)/g

/**
 * The files a `CLAUDE.md` loads at launch, named by `@path` anywhere outside a
 * code span or fence. No tool result holds them, so they would read as unseen.
 */
export function importedPages(claude: string): string[] {
  return linesOutsideFences(claude).flatMap((line) =>
    [...maskCodeSpans(line).matchAll(IMPORT)].map((match) => match[1]),
  )
}
