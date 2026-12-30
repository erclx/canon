import { type BodyLine, bodyLines, wordCount } from '@/markdown/scan'

/** The pre-compaction handoff takes one file per session, so its stems vary. */
export const SESSION_MAP_PREFIX = 'session-'

/**
 * The most words a session map holds, which `session.md` states as `at most 350 words`. It lives
 * here because a consumer project carries no `session.md`, so a test pins the two.
 */
export const SESSION_MAP_WORD_CAP = 350

/**
 * The closing block a role mandates, read by the resuming session rather than
 * written from what this one learned, so it is left out of the count by name.
 */
const RESUME_HEADING = '## Resume'

const TITLE = /^#[ \t]+\S/
const H2 = /^##[ \t]+\S/

/** A record's words against its cap, the one shape every counted kind reports. */
export interface RecordLength {
  /** The record's filename inside its folder. */
  readonly record: string
  readonly words: number
  readonly cap: number
  readonly over: boolean
}

export function isSessionMap(name: string): boolean {
  return name.startsWith(SESSION_MAP_PREFIX) && name.endsWith('.md')
}

/** Counts every word but the title line's, a fenced block included. */
export function wordsBelowTitle(lines: readonly BodyLine[]): number {
  const title = lines.findIndex(
    (line) => !line.fenced && TITLE.test(line.text.trim()),
  )

  return wordCount(
    lines
      .filter((_, index) => index !== title)
      .map((line) => line.text)
      .join('\n'),
  )
}

/**
 * Counts what a resuming reader has to read: the body below the title, with frontmatter and
 * a `## Resume` section left out. A fenced block counts, and a heading inside one opens no section.
 */
export function sessionMapWords(source: string): number {
  let resuming = false

  return wordsBelowTitle(
    bodyLines(source).filter((line) => {
      const text = line.text.trim()
      if (!line.fenced && H2.test(text)) resuming = text === RESUME_HEADING
      return !resuming
    }),
  )
}

export function measureSessionMap(
  record: string,
  source: string,
): RecordLength {
  const words = sessionMapWords(source)

  return {
    record,
    words,
    cap: SESSION_MAP_WORD_CAP,
    over: words > SESSION_MAP_WORD_CAP,
  }
}
