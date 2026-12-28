import { ALLOWED_HEADINGS } from '@/labels/sections'
import { bodyLines } from '@/markdown/scan'

/** The headings a reviewer may read. Every other one is held back, listed or not. */
const SHOWN: ReadonlySet<string> = new Set([
  'Outcome',
  'Key changes',
  'Testing',
  'For the reviewer',
])

const SUMMARY = 'Summary'
const ABOVE_FIRST_HEADING = '(text above the first heading)'
const H2 = /^##\s+/

/** The closed list's own spelling by its lower case, since an older body varies the case. */
const LISTED = new Map(
  ALLOWED_HEADINGS.map((heading) => {
    const name = heading.replace(H2, '')
    return [name.toLowerCase(), name]
  }),
)

export interface BodySection {
  /** The heading without its marks, as the closed list spells it where it lists it. */
  readonly heading: string
  readonly text: string
}

export interface SortedSections {
  /** The sections a reviewer may read, in the body's order. */
  readonly sections: readonly BodySection[]
  /** The name of each part held back, in the body's order, never its text. */
  readonly heldBack: readonly string[]
}

/** Splits on level-two headings outside a fence, keeping the text above the first one. */
function splitSections(body: string): BodySection[] {
  const parts: { heading: string; lines: string[] }[] = [
    { heading: ABOVE_FIRST_HEADING, lines: [] },
  ]
  // The leading newline keeps a body opening on a rule from reading as frontmatter.
  const lines = bodyLines(`\n${body.replaceAll('\r\n', '\n')}`)

  for (const { text, fenced } of lines) {
    const line = text.trim()
    if (!fenced && H2.test(line)) {
      const name = line.replace(H2, '')
      const heading = LISTED.get(name.toLowerCase()) ?? name
      parts.push({ heading, lines: [] })
    } else {
      parts.at(-1)?.lines.push(text)
    }
  }

  return parts
    .map(({ heading, lines }) => ({ heading, text: lines.join('\n').trim() }))
    .filter(({ heading, text }) => heading !== ABOVE_FIRST_HEADING || text)
}

/** Sorts a pull request body into what a reviewer may read and what it may not. */
export function sortSections(body: string): SortedSections {
  const parts = splitSections(body)
  return {
    sections: parts.filter(({ heading }) => SHOWN.has(heading)),
    heldBack: parts
      .filter(({ heading }) => !SHOWN.has(heading))
      .map(({ heading }) => heading),
  }
}

/**
 * The second sentence of the Summary's first paragraph, where a `perf` body
 * states its headline number, or null when the paragraph holds no second one.
 */
export function readClaim(body: string): string | null {
  const summary = splitSections(body).find(({ heading }) => heading === SUMMARY)
  const [paragraph = ''] = summary?.text.split(/\n\s*\n/) ?? []
  // A line break ends a sentence to the segmenter, so a wrapped paragraph joins first.
  const joined = paragraph.replace(/\s+/g, ' ')
  const sentences = new Intl.Segmenter('en', { granularity: 'sentence' })
  const [, second] = sentences.segment(joined)
  return second?.segment.trim() ?? null
}
