import { bodyLines } from '@/markdown/scan'
import {
  type FindingSpan,
  headingOf,
  NAMED_LINES,
  namedAmong,
  OPEN,
  readFinding,
  RESPONSE,
  type ReviewedLines,
} from '@/pr/post-links'
import { isWaiverLine } from '@/pr/waiver'

/** A changed file at the reviewed commit. A binary or oversized one carries no patch. */
export interface DiffFile {
  readonly path: string
  readonly patch?: string
}

/** A thread a review opens, on a line or on a span ending at `last`. */
export interface NewThread {
  readonly path: string
  readonly first: number
  readonly last: number
  readonly body: string
}

/** One comment under the one that opened a thread. */
export interface ThreadReply {
  readonly id: number
  readonly body: string
  readonly createdAt: string
  /** Whether a review response posted it, rather than a person or the reviewer. */
  readonly isResponse: boolean
}

/** A thread on the pull request, its lines being those it was opened on. */
export interface ReviewThread extends NewThread {
  /** The id of the comment that opened it. */
  readonly id: number
  /** The id of the review that comment came with. */
  readonly review: number
  readonly createdAt: string
  /** Oldest first. */
  readonly replies: readonly ThreadReply[]
}

/** How a record names a finding. A finding with no line of its own carries no `line`. */
export interface FindingName {
  readonly severity?: string
  /** The path, or the block it sits under, such as `PR body`. */
  readonly file: string
  readonly line?: number
}

/** New text for a comment already in a thread. */
export interface ThreadEdit {
  readonly id: number
  readonly body: string
  readonly finding: FindingName
  /** The lines it leaves the comment with, for `without`. */
  readonly item: Item
}

/** The last line of a reply a response posts, so its later edit finds that reply again. */
const REPLY_MARKER = '<!-- review-address: reply -->'

const SEVERITY = /^\*\*(critical|should-fix|minor)\*\*/

const BLOCK_HEADING = /^\*\*(.+)\*\*\s*$/
const FILE_HEADING = /^`[^`]+`$/

/** The severity a comment opens on, which only a review's own finding does. */
export function severityOf(body: string): string | undefined {
  return SEVERITY.exec(body)?.[1]
}

/** The text of a reply, marked as one a response posted. */
export function markReply(text: string): string {
  return `${text}\n\n${REPLY_MARKER}`
}

export function isMarkedReply(body: string): boolean {
  return body.trimEnd().endsWith(REPLY_MARKER)
}

/** What may follow a bullet at the margin and still be no part of it. */
const NEXT_BLOCK = /^(?:[-*+] |#{1,6} |\*\*.+\*\*\s*$|<)/

/** A bullet with everything indented under it, by line index, `end` exclusive. */
export interface Item {
  readonly start: number
  readonly end: number
  readonly lines: readonly string[]
  /** False when its text runs on at the margin, where a cut would tear it in two. */
  readonly isWhole: boolean
  /** The bold line above it, as the text between the stars. */
  readonly heading?: { readonly text: string; readonly at: number }
}

/** Every bullet outside a fence whose first line passes, with the block it sits in. */
function itemsIn(body: string, opens: (line: string) => boolean): Item[] {
  const lines = bodyLines(body)
  const items: Item[] = []
  let heading: Item['heading']
  for (let at = 0; at < lines.length; at++) {
    const { text, fenced } = lines[at]
    if (fenced) continue
    const bold = BLOCK_HEADING.exec(text)?.[1]
    if (bold !== undefined) heading = { text: bold, at }
    if (!opens(text)) continue

    let end = at + 1
    while (end < lines.length && /^(?:\s|$)/.test(lines[end].text)) end++
    const next = lines[end]
    while (lines[end - 1].text.trim() === '') end--
    const isDirect = next !== undefined && lines[end] === next
    const isWhole =
      next === undefined ||
      (!next.fenced && (!isDirect || NEXT_BLOCK.test(next.text)))
    items.push({
      start: at,
      end,
      lines: lines.slice(at, end).map((line) => line.text),
      isWhole,
      heading,
    })
    at = end - 1
  }
  return items
}

/** An item's own text with `lead` as its first line and its nested bullets moved out to the margin. */
function textOf(item: Item, lead: string): string {
  const nested = item.lines.slice(1)
  if (nested.length === 0) return lead
  const indents = nested
    .filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length)
  const margin = Math.min(...indents)
  return [lead, '', ...nested.map((line) => line.slice(margin))].join('\n')
}

/**
 * The body without the items that moved. A file heading goes too once nothing
 * is left under it but waivers, which name their own file, and a gap an item
 * leaves closes up.
 */
export function without(body: string, moved: readonly Item[]): string {
  if (moved.length === 0) return body
  const lines = body.split('\n')
  const gone = new Set<number>()
  for (const { start, end } of moved) {
    for (let at = start; at < end; at++) gone.add(at)
  }
  for (const { heading } of moved) {
    if (heading === undefined || !FILE_HEADING.test(heading.text)) continue
    if (isEmptied(lines, heading.at, gone)) gone.add(heading.at)
  }

  const out: string[] = []
  let isAfterGap = false
  for (const [at, line] of lines.entries()) {
    if (gone.has(at)) {
      isAfterGap = true
      continue
    }
    const isBlank = line.trim() === ''
    if (isBlank && isAfterGap && out.at(-1)?.trim() === '') continue
    if (!isBlank) isAfterGap = false
    out.push(line)
  }
  return out.join('\n')
}

/** Whether a block holds nothing of its own once the moved lines leave it. */
function isEmptied(
  lines: readonly string[],
  heading: number,
  gone: ReadonlySet<number>,
): boolean {
  for (let at = heading + 1; at < lines.length; at++) {
    const line = lines[at]
    if (gone.has(at) || line.trim() === '' || isWaiverLine(line)) continue
    return BLOCK_HEADING.test(line) || line.startsWith('<')
  }
  return true
}

/** A finding a review's body lists. */
export interface Finding {
  readonly item: Item
  readonly name: FindingName
  /** The lines its address names, whether or not its text is whole. */
  readonly span?: ReviewedLines
  /** The same lines, only on a whole finding under a file's own heading. */
  readonly at?: ReviewedLines
}

/** Every finding under a `## Review` heading. No other post is ever split. */
export function findingsIn(
  body: string,
  repoUrl: string | undefined,
): Finding[] {
  if (headingOf(body) !== OPEN) return []
  const isFinding = (line: string): boolean =>
    line.startsWith('- ') && severityOf(line.slice(2)) !== undefined

  return itemsIn(body, isFinding).map((item) => {
    const block = item.heading?.text ?? ''
    const named =
      repoUrl !== undefined && FILE_HEADING.test(block)
        ? readFinding(item.lines[0], repoUrl)
        : undefined
    return {
      item,
      name: {
        severity: severityOf(item.lines[0].slice(2)),
        file: named?.path ?? block.replace(/^`|`$/g, ''),
        ...(named !== undefined && { line: named.first }),
      },
      ...(named !== undefined && { span: named }),
      ...(named !== undefined && item.isWhole && { at: named }),
    }
  })
}

/** A finding as its thread states it, with no link to the line the thread already sits on. */
function threadText({ item }: Finding): string {
  const lead = item.lines[0].slice(2).trimEnd()
  return textOf(
    item,
    lead.replace(/^(\*\*[^*]+\*\*) \(\[[^\]]*\]\(\S+\)\)/, '$1'),
  )
}

/**
 * Whether one hunk of a patch holds the whole span on its new side, which is
 * where GitHub takes a comment. The new side of a hunk is its added and context
 * lines, so the header alone settles it.
 */
export function inHunk(patch: string, first: number, last: number): boolean {
  if (first > last) return false
  return [...patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)].some(
    ([, start, count = '1']) => {
      const from = Number(start)
      return first >= from && last < from + Number(count)
    },
  )
}

export interface SplitReview {
  /** What the review comment still says. */
  readonly body: string
  readonly threads: readonly NewThread[]
  readonly opened: readonly FindingName[]
  readonly kept: readonly FindingName[]
}

/** Moves each finding whose lines the diff at `commit` holds into a thread of its own. */
export function splitReview(
  body: string,
  findings: readonly Finding[],
  diff: { readonly commit: string; readonly files: readonly DiffFile[] },
): SplitReview {
  const patches = new Map(diff.files.map(({ path, patch }) => [path, patch]))
  const moved: Finding[] = []
  const threads: NewThread[] = []
  const kept: FindingName[] = []
  for (const finding of findings) {
    const { at, name } = finding
    const patch = at === undefined ? undefined : patches.get(at.path)
    if (
      at === undefined ||
      patch === undefined ||
      at.commit !== diff.commit ||
      !inHunk(patch, at.first, at.last)
    ) {
      kept.push(name)
      continue
    }
    const { path, first, last } = at
    moved.push(finding)
    threads.push({ path, first, last, body: threadText(finding) })
  }
  return {
    body: without(
      body,
      moved.map(({ item }) => item),
    ),
    threads,
    opened: moved.map(({ name }) => name),
    kept,
  }
}

export interface SplitEdit {
  readonly body: string
  readonly edits: readonly ThreadEdit[]
  readonly kept: readonly FindingName[]
}

/**
 * Pairs a posted review's findings with the threads it opened, so none goes
 * back into the comment. A thread the new text no longer lists is left alone.
 */
export function splitReviewEdit(
  body: string,
  findings: readonly Finding[],
  threads: readonly ReviewThread[],
): SplitEdit {
  const free = [...threads]
  const moved: Item[] = []
  const edits: ThreadEdit[] = []
  const kept: FindingName[] = []
  for (const finding of findings) {
    const { at, item, name } = finding
    const match = free.findIndex(
      ({ path, first, last }) =>
        path === at?.path && first === at.first && last === at.last,
    )
    if (match === -1) {
      kept.push(name)
      continue
    }
    const [{ id }] = free.splice(match, 1)
    moved.push(item)
    edits.push({ id, body: threadText(finding), finding: name, item })
  }
  return { body: without(body, moved), edits, kept }
}

/** One finding a response answers, with the text a reply would carry. */
interface Answer {
  readonly item: Item
  readonly name: FindingName
  readonly text?: string
}

const ANSWER = /^- (?:\*\*([^*]+)\*\*, )?`([^`]+)`/

/** Whether a bullet names a severity, or a file and a line, which any other bullet of a response does not. */
function isAnswer(line: string): boolean {
  const match = ANSWER.exec(line)
  if (match === null) return false
  return match[1] !== undefined || NAMED_LINES.test(line.slice(match[0].length))
}

/** Every answer under a `## Review response` heading, being one bullet per finding. */
function answersIn(body: string): Answer[] {
  if (headingOf(body) !== RESPONSE) return []
  return itemsIn(body, isAnswer).map((item) => {
    const [line] = item.lines
    const [opening, severity, file] = ANSWER.exec(line) ?? ['', undefined, '']
    const named = NAMED_LINES.exec(line.slice(opening.length))
    const rest = line.slice(opening.length + (named?.[0].length ?? 0))
    const outcome = /^:\s+(\S.*)$/.exec(rest.trimEnd())?.[1]
    return {
      item,
      name: {
        ...(severity !== undefined && { severity }),
        file,
        ...(named !== null && { line: Number(named[1]) }),
      },
      ...(outcome !== undefined &&
        item.isWhole && {
          text: textOf(
            item,
            outcome.charAt(0).toUpperCase() + outcome.slice(1),
          ),
        }),
    }
  })
}

/** Whether a response answers any finding by its line, so its threads are worth reading. */
export function answersLines(body: string): boolean {
  return answersIn(body).some(({ name }) => name.line !== undefined)
}

/** Where a finding stands, with no thread for one the review still lists in its comment. */
interface Place extends FindingSpan {
  readonly thread?: ReviewThread
}

/**
 * Every place an answer's severity allows. A UI box and another severity's
 * finding each name a line too, and a thread there is not theirs.
 */
function placesFor(
  { severity }: FindingName,
  threads: readonly ReviewThread[],
  listed: readonly Finding[],
): Place[] {
  const isBox =
    severity !== undefined && severityOf(`**${severity}**`) === undefined
  if (isBox) return []
  const isSame = (other: string | undefined): boolean =>
    severity === undefined || other === undefined || other === severity
  return [
    ...threads
      .filter(({ body }) => isSame(severityOf(body)))
      .map((thread) => ({ ...thread, thread })),
    // A finding still in the comment stands beside the threads, so an answer to it reaches none.
    ...listed.flatMap(({ name, span }) =>
      span !== undefined && isSame(name.severity) ? [span] : [],
    ),
  ]
}

/**
 * The threads `count` answers sharing one address name, in order, or none when
 * the places there are not that many. A thread ending on the line counts only
 * once those starting on it are too few, since an answer may give either end.
 */
function threadsAt(
  { file, line }: FindingName,
  count: number,
  places: readonly Place[],
): readonly ReviewThread[] {
  if (line === undefined) return []
  const name = { file, first: line }
  const nearest = namedAmong(name, places)
  const around = namedAmong(
    name,
    places.filter(({ first }) => first !== line),
  )
  const every = places.filter(
    (place) => nearest.includes(place) || around.includes(place),
  )
  const matches = [nearest, every].find(({ length }) => length === count) ?? []
  if (new Set(matches.map(({ path }) => path)).size > 1) return []
  const threads = matches.flatMap(({ thread }) => thread ?? [])
  return threads.length === count ? threads : []
}

/**
 * The thread each answer goes to. Answers sharing an address take the threads
 * there in the order both are listed. When two addresses reach one thread,
 * every answer at either goes to none, since one of them means another finding.
 */
function pairThreads(
  answers: readonly Answer[],
  threads: readonly ReviewThread[],
  listed: readonly Finding[],
): ReadonlyMap<Answer, ReviewThread> {
  const groups = Map.groupBy(answers, ({ name }) =>
    JSON.stringify([name.severity, name.file, name.line]),
  )
  const claims = [...groups.values()].map((group) => {
    const [{ name }] = group
    const places = placesFor(name, threads, listed)
    return { group, claimed: threadsAt(name, group.length, places) }
  })
  const isContested = ({ id }: ReviewThread): boolean =>
    claims.filter(({ claimed }) => claimed.some((other) => other.id === id))
      .length > 1
  return new Map(
    claims
      .filter(({ claimed }) => !claimed.some(isContested))
      .flatMap(({ group, claimed }) =>
        claimed.map((thread, at) => [group[at], thread] as const),
      ),
  )
}

export interface SplitResponse {
  readonly body: string
  readonly replies: readonly {
    readonly thread: ReviewThread
    readonly text: string
    readonly finding: FindingName
    /** The lines it leaves the comment with, for `without`. */
    readonly item: Item
  }[]
  readonly kept: readonly FindingName[]
}

/**
 * Moves each answer into the thread it is paired with, keeping one that has
 * none. `listed` is what the answered review still holds in its comment.
 */
export function splitResponse(
  body: string,
  threads: readonly ReviewThread[],
  listed: readonly Finding[] = [],
): SplitResponse {
  const moved: Item[] = []
  const replies: SplitResponse['replies'][number][] = []
  const kept: FindingName[] = []
  const answers = answersIn(body)
  const paired = pairThreads(answers, threads, listed)
  for (const answer of answers) {
    const thread = paired.get(answer)
    if (thread === undefined || answer.text === undefined) {
      kept.push(answer.name)
      continue
    }
    moved.push(answer.item)
    const { item, name, text } = answer
    replies.push({ thread, text, finding: name, item })
  }
  return { body: without(body, moved), replies, kept }
}

/** When a posted response and the review it answers went up, each absent when unread. */
export interface ResponseWindow {
  readonly postedAt?: string
  readonly reviewedAt?: string
}

/**
 * Pairs a posted response's answers with the replies it sent, which went out
 * between the review it answers and the response itself. An answer with no such
 * reply stayed in the comment, so it stays there.
 */
export function splitStandingResponse(
  body: string,
  threads: readonly ReviewThread[],
  { postedAt, reviewedAt }: ResponseWindow,
  listed: readonly Finding[] = [],
): SplitEdit {
  const isBefore = ({ createdAt }: { readonly createdAt: string }): boolean =>
    postedAt === undefined || createdAt <= postedAt

  const standing = threads.filter(isBefore)
  const moved: Item[] = []
  const edits: ThreadEdit[] = []
  const kept: FindingName[] = []
  const answers = answersIn(body)
  const paired = pairThreads(answers, standing, listed)
  for (const answer of answers) {
    const reply = paired
      .get(answer)
      ?.replies.findLast(
        (candidate) =>
          candidate.isResponse &&
          isBefore(candidate) &&
          (reviewedAt === undefined || candidate.createdAt >= reviewedAt),
      )
    if (reply === undefined || answer.text === undefined) {
      kept.push(answer.name)
      continue
    }
    moved.push(answer.item)
    const { item, name, text } = answer
    edits.push({ id: reply.id, body: text, finding: name, item })
  }
  return { body: without(body, moved), edits, kept }
}
