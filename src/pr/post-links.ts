import { findBacktickSpans } from '@/markdown/backticks'
import { bodyLines, linesOutsideFences } from '@/markdown/scan'
import { applyEdits, diffAnchor, findInlineLinks } from '@/pr/links'
import { LINE_SUFFIX } from '@/pr/paths'
import { REVIEW_HEADINGS, type ReviewRow, UI_HEADINGS } from '@/pr/review-scope'
import { isWaiverLine } from '@/pr/waiver'

/** The heading a review with something owed opens on. */
export const OPEN = '## Review'
/** The heading the reply to a review opens on. */
export const RESPONSE = '## Review response'
const CLOSED = '## Review closed'

/** The headings whose posts gain links. Any other opening goes out as written. */
const LINKED_HEADINGS: ReadonlySet<string> = new Set([
  ...REVIEW_HEADINGS,
  ...UI_HEADINGS,
  RESPONSE,
  '## Rebase',
])

const COMMIT = /^[0-9a-f]{7,40}$/

/** The line a response names right after a file, as `review-address` writes it. */
export const NAMED_LINES = /^ lines? (\d+)(?:-(\d+))?\b/

const ADDRESSED = /\bprior findings? addressed\b/g

/** A finding's own line in a review, whose first link is the address it was read at. */
const FINDING = /^\s*- \*\*[^*]+\*\* \(\[[^\]]*\]\((\S+)\)\)/

/** What follows `/blob/` in a reviewed address: a full commit, a path, and its lines. */
const REVIEWED_AT = /^([0-9a-f]{40})\/(.+)#L(\d+)(?:-L(\d+))?$/

/** Something a post names, and the range of the line a link would wrap. */
type Named = { readonly start: number; readonly end: number } & (
  | { readonly kind: 'commit'; readonly sha: string }
  | {
      readonly kind: 'finding'
      readonly file: string
      readonly first: number
      readonly last: number
    }
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'response' }
)

/** What a post names, so its caller reads only what the links need. */
export interface PostNames {
  /** Each hex word in code marks once, which GitHub may know as a commit. */
  readonly commits: readonly string[]
  readonly hasFindings: boolean
  readonly hasFiles: boolean
  readonly hasResponse: boolean
}

/** What was read off GitHub. A read the post did not need is left empty. */
export interface PostFacts {
  /** The repository's web address, with no trailing slash. */
  readonly repoUrl: string
  readonly number: number
  /** Each word GitHub knows as a commit, mapped to the full sha. */
  readonly commits: ReadonlyMap<string, string>
  readonly changed: readonly string[]
  /** The reviews the posting account wrote, oldest first. */
  readonly reviews: readonly ReviewRow[]
  /** The comments the posting account wrote, oldest first. */
  readonly comments: readonly { readonly url?: string; readonly body: string }[]
  /** When an edited response was first posted, so a review after it is not the one it answers. */
  readonly answeredBy?: string
}

export interface LinkedPost {
  readonly body: string
  readonly linked: number
}

/** The first line of a post, which every reader routes on. */
export function headingOf(body: string): string {
  return (body.split('\n')[0] ?? '').trimEnd()
}

/** Everything one line names outside a link, in order. */
function namedIn(line: string, heading: string): Named[] {
  const links = findInlineLinks(line)
  const spans = findBacktickSpans(line)
  const isFree = (start: number, end: number): boolean =>
    !links.some((link) => start < link.end && link.start < end)

  const named: Named[] = []
  for (const { start, end, content } of spans) {
    if (COMMIT.test(content)) {
      named.push({ kind: 'commit', start, end, sha: content })
    } else if (heading === RESPONSE) {
      const lines = NAMED_LINES.exec(line.slice(end))
      if (lines === null) continue
      const first = Number(lines[1])
      named.push({
        kind: 'finding',
        start,
        end: end + lines[0].length,
        file: content,
        first,
        last: Number(lines[2] ?? first),
      })
    } else if (heading === CLOSED) {
      const path = content.replace(LINE_SUFFIX, '')
      named.push({ kind: 'file', start, end, path })
    }
  }

  if (heading === CLOSED) {
    for (const match of line.matchAll(ADDRESSED)) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (spans.some((span) => start < span.end && span.start < end)) continue
      named.push({ kind: 'response', start, end })
    }
  }

  return named
    .filter(({ start, end }) => isFree(start, end))
    .sort((a, b) => a.start - b.start)
}

/**
 * Walks each line a link may enter, skipping the heading, a fenced block, a
 * quote, which can hold a fence of its own, and the waiver and marker lines a
 * command reads as written.
 */
function namedByLine(body: string): Map<number, Named[]> {
  const heading = headingOf(body)
  const out = new Map<number, Named[]>()
  if (!LINKED_HEADINGS.has(heading)) return out

  for (const { number, text, fenced } of bodyLines(body)) {
    const isKept =
      number === 1 ||
      fenced ||
      isWaiverLine(text) ||
      /^\s*(?:<!--|>)/.test(text)
    if (isKept) continue
    const named = namedIn(text, heading)
    if (named.length > 0) out.set(number, named)
  }
  return out
}

/** What a post names, read before anything is asked of GitHub. */
export function namesIn(body: string): PostNames {
  const named = [...namedByLine(body).values()].flat()
  const has = (kind: Named['kind']): boolean =>
    named.some((name) => name.kind === kind)
  return {
    commits: [
      ...new Set(
        named.flatMap((name) => (name.kind === 'commit' ? [name.sha] : [])),
      ),
    ],
    hasFindings: has('finding'),
    hasFiles: has('file'),
    hasResponse: has('response'),
  }
}

/** The lines a finding was read at, taken from its address. */
export interface ReviewedLines extends FindingSpan {
  readonly commit: string
}

/** The path as the file is named, or as the address spells it when it does not decode. */
function decodePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** The path as an address spells it, with the parentheses that would end a markdown link escaped. */
function encodePath(path: string): string {
  return path
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
}

/** The lines a review's finding links to, when its address is one this repository's review could write. */
export function readFinding(
  line: string,
  repoUrl: string,
): ReviewedLines | undefined {
  const address = FINDING.exec(line)?.[1]
  const blob = `${repoUrl}/blob/`
  if (address === undefined || !address.startsWith(blob)) return undefined
  const parts = REVIEWED_AT.exec(address.slice(blob.length))
  if (parts === null) return undefined
  const [, commit, spelled, start, end = start] = parts
  return {
    commit,
    path: decodePath(spelled),
    first: Number(start),
    last: Number(end),
  }
}

/** The open review a response answers, being the newest posted before `answeredBy`. */
export function answeredReview(
  reviews: readonly ReviewRow[],
  answeredBy: string | undefined,
): ReviewRow | undefined {
  return reviews.findLast(
    ({ body, submittedAt }) =>
      headingOf(body ?? '') === OPEN &&
      (answeredBy === undefined ||
        typeof submittedAt !== 'string' ||
        submittedAt <= answeredBy),
  )
}

/**
 * The lines the newest open review's findings link to. Only a commit, a changed
 * path, and line numbers are kept, so no text from the review reaches the post.
 */
function reviewedLines(facts: PostFacts): ReviewedLines[] {
  const { answeredBy, repoUrl, reviews } = facts
  const review = answeredReview(reviews, answeredBy)

  const changed = new Set(facts.changed)
  return linesOutsideFences(review?.body ?? '').flatMap((line) => {
    const lines = readFinding(line, repoUrl)
    return lines !== undefined && changed.has(lines.path) ? [lines] : []
  })
}

/** The lines a finding covers in one file. */
export interface FindingSpan {
  readonly path: string
  readonly first: number
  readonly last: number
}

/**
 * The spans a response's file and line name. A response may shorten the path
 * and give any line of a span, so one starting on the line comes first, and a
 * span holding it counts only when none does.
 */
export function namedAmong<T extends FindingSpan>(
  { file, first: line }: { readonly file: string; readonly first: number },
  spans: readonly T[],
): T[] {
  const inFile = spans.filter(
    ({ path }) => path === file || path.endsWith(`/${file}`),
  )
  const starting = inFile.filter(({ first }) => first === line)
  if (starting.length > 0) return starting
  return inFile.filter(({ first, last }) => first < line && line <= last)
}

/** The reviewed address a response's file and line name, or none when two files, or two spans around the line, answer to the name. */
function findReviewed(
  name: Extract<Named, { kind: 'finding' }>,
  reviewed: readonly ReviewedLines[],
  repoUrl: string,
): string | undefined {
  const matches = namedAmong(name, reviewed)
  if (new Set(matches.map(({ path }) => path)).size !== 1) return undefined
  const around = matches.filter(({ first }) => first !== name.first)
  const spans = new Set(around.map(({ first, last }) => `${first}-${last}`))
  if (spans.size > 1) return undefined
  const found = matches.find(({ last }) => last === name.last) ?? matches[0]
  if (found === undefined) return undefined
  const { commit, path, first, last } = found
  const lines = last === first ? `L${first}` : `L${first}-L${last}`
  return `${repoUrl}/blob/${commit}/${encodePath(path)}#${lines}`
}

/**
 * Links each commit, reviewed line, and changed file a review post names, and a
 * close's count to the response it closes. A name the facts do not settle stays
 * plain, and one already linked is left alone, so a second run adds nothing.
 */
export function linkPost(body: string, facts: PostFacts): LinkedPost {
  const byLine = namedByLine(body)
  if (byLine.size === 0) return { body, linked: 0 }

  const { repoUrl, number, commits, comments } = facts
  const reviewed = reviewedLines(facts)
  const changed = new Set(facts.changed)
  const responseUrl = comments.findLast(
    (comment) => headingOf(comment.body) === RESPONSE,
  )?.url

  const urlOf = (name: Named): string | undefined => {
    switch (name.kind) {
      case 'commit': {
        const sha = commits.get(name.sha)
        return sha === undefined ? undefined : `${repoUrl}/commit/${sha}`
      }
      case 'finding':
        return findReviewed(name, reviewed, repoUrl)
      case 'file':
        return changed.has(name.path)
          ? `${repoUrl}/pull/${number}/files#${diffAnchor(name.path)}`
          : undefined
      case 'response':
        return responseUrl
    }
  }

  let linked = 0
  const lines = body.split('\n').map((line, index) => {
    const edits = (byLine.get(index + 1) ?? []).flatMap((name) => {
      const url = urlOf(name)
      if (url === undefined) return []
      const { start, end } = name
      return [{ start, end, text: `[${line.slice(start, end)}](${url})` }]
    })
    linked += edits.length
    return applyEdits(line, edits)
  })
  return { body: lines.join('\n'), linked }
}
