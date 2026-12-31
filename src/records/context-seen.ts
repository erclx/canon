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

/** The input field each tool that can write a file takes its text in. */
const TYPED_FIELD: ReadonlyMap<unknown, string> = new Map([
  ['Bash', 'command'],
  ['Write', 'content'],
  ['Edit', 'new_string'],
])

/** The text one transcript entry's tool calls had the session type. */
function typedTexts(raw: string): string[] {
  const entry = parseEntry(raw)
  if (entry === null) return []

  return blocksOf(entryMessage(entry).content, 'tool_use')
    .map(({ name, input }) => {
      const field = TYPED_FIELD.get(name)
      return field === undefined || typeof input !== 'object' || input === null
        ? undefined
        : (input as Block)[field]
    })
    .filter((text): text is string => typeof text === 'string')
}

/**
 * Drops from each set the openings found in the texts `textsOf` takes from a
 * transcript line, and answers false for a transcript that will not read.
 */
function dropFound(
  sets: readonly Set<string>[],
  transcript: string,
  needle: string,
  textsOf: (raw: string) => string[],
): boolean {
  const read = readTranscriptLines(transcript, [needle], (line) => {
    for (const text of textsOf(line.text)) {
      for (const openings of sets) {
        for (const opening of openings) {
          if (text.includes(opening)) openings.delete(opening)
        }
      }
    }
  })
  return read !== undefined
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

  const sets = tracked.map((page) => page.unseen)
  if (!dropFound(sets, transcript, 'tool_result', resultTexts)) return undefined

  return tracked.map(({ path, unseen, total }) => ({
    path,
    shown: total - unseen.size,
    total,
  }))
}

/**
 * The share of a text, from 0 to 1, that the session typed into its own `Bash`,
 * `Write`, and `Edit` calls. A text with no body shares 0, and a transcript
 * that will not read answers nothing.
 */
export function typedShare(
  text: string,
  transcript: string,
): number | undefined {
  const untyped = pageOpenings(text)
  const total = untyped.size
  if (!dropFound([untyped], transcript, '"tool_use"', typedTexts)) {
    return undefined
  }
  return total === 0 ? 0 : (total - untyped.size) / total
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
