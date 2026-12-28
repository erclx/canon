import { type BodyLine, bodyLines } from '@/markdown/scan'
import type { CarriedAcross, UiCarry } from '@/pr/carry'
import {
  type ChecklistBox,
  CHECKLIST_END,
  CHECKLIST_START,
  foldChecks,
  parseBoxLine,
  readChecklistBoxes,
  SHORT_SHA_LENGTH,
  writeBoxLine,
} from '@/pr/evidence'
import { coversHead, type UiScope } from '@/pr/review-scope'

export const UI_PASS_MARKER = '<!-- pr-ui-pass -->'
const TESTING_HEADING = /^## Testing\s*$/
const SECTION_HEADING = /^## /
const REVIEWER_HEADING = /^## For the reviewer\s*$/
const KEY_CHANGES_HEADING = /^## Key changes\s*$/
const FOLD_START = /^<details[\s>]/
const UI_PASS_HEAD = /at `([0-9a-f]+)`/

/** What the UI pass line reports, either a pass or a reset to a head nobody has driven. */
export type UiPassSummary =
  | {
      readonly kind: 'passed'
      /** Driven boxes ticked, taste boxes excluded. */
      readonly passed: number
      /** Boxes a driver can run, taste boxes excluded. */
      readonly total: number
      readonly taste: number
      readonly head: string
    }
  | { readonly kind: 'reset'; readonly head: string }

/**
 * The one `## Testing` line a UI pass owns. It is ticked only when every box
 * a driver can run passed, so a failed box never reads as done, and taste
 * boxes are counted apart so a full pass never reads as one box failed.
 */
export function uiPassLine(summary: UiPassSummary): string {
  const at = `\`${summary.head.slice(0, SHORT_SHA_LENGTH)}\``
  if (summary.kind === 'reset') {
    return `- [ ] UI pass, not run at ${at} ${UI_PASS_MARKER}`
  }
  const taste =
    summary.taste === 0
      ? ''
      : `${summary.taste} taste ${summary.taste === 1 ? 'box' : 'boxes'} left to the operator`
  if (summary.total === 0) {
    return `- [ ] UI pass, no box a driver can run, ${taste} at ${at} ${UI_PASS_MARKER}`
  }
  const box = summary.passed === summary.total ? 'x' : ' '
  const tail = taste === '' ? '' : `, ${taste}`
  return `- [${box}] UI pass, ${summary.passed} of ${summary.total} boxes passed at ${at}${tail} ${UI_PASS_MARKER}`
}

/**
 * The driven boxes ticked at the head. A tick counts only when stamped at the
 * head, since an unstamped one is the author's claim and an older stamp names
 * another head. Taste boxes stay out, as the body line leaves them out.
 */
export function countTicksAtHead(
  boxes: readonly ChecklistBox[],
  head: string,
): number {
  return boxes.filter(
    (box) =>
      !box.isTaste &&
      box.isTicked &&
      box.stamp !== undefined &&
      head.startsWith(box.stamp),
  ).length
}

/**
 * Whether the newest UI verdict's own marker names the head. A fallback stamp
 * is GitHub's submission commit, which moves onto a commit pushed mid-drive,
 * so it never names what a pass drove. A short sha on either side matches.
 */
export function verdictNamesHead(scope: UiScope, head: string): boolean {
  const { commit } = scope
  return (
    scope.source === 'marker' &&
    commit !== undefined &&
    (coversHead(commit, head) || coversHead(head, commit))
  )
}

/** The short sha the marked line names, absent when the body carries no such line. */
export function readUiPassHead(body: string): string | undefined {
  const line = body.split('\n').find((row) => row.includes(UI_PASS_MARKER))
  return line === undefined ? undefined : UI_PASS_HEAD.exec(line)?.[1]
}

/** The lines a reader sees as the page itself, leaving out what a fence quotes. */
function unfencedLines(body: string): BodyLine[] {
  return bodyLines(body).filter((line) => !line.fenced)
}

/**
 * The index a new Testing section goes ahead of, being the reviewer requests or
 * a Key changes that ends the body, or -1. A Key changes above other sections
 * is the order bodies took before it moved last, where Testing went at the end.
 */
function sectionAfterTesting(lines: readonly BodyLine[]): number {
  const reviewer = lines.find((line) => REVIEWER_HEADING.test(line.text))
  if (reviewer !== undefined) return reviewer.number - 1
  const last = lines.findLast((line) => SECTION_HEADING.test(line.text))
  return last !== undefined && KEY_CHANGES_HEADING.test(last.text)
    ? last.number - 1
    : -1
}

/** Where `## Testing` and its first fold open, by index in the body. */
interface FoldedTesting {
  readonly heading: number
  readonly fold: number
  /** The last box above the fold, absent when the fold holds every one. */
  readonly box?: number
}

/** Reads a Testing section that folds its passed checks, skipping what a fence quotes. */
function findFoldedTesting(body: string): FoldedTesting | undefined {
  const lines = unfencedLines(body)
  const heading = lines.findIndex((line) => TESTING_HEADING.test(line.text))
  if (heading === -1) return undefined
  const below = lines.slice(heading + 1)
  const stop = below.findIndex(
    (line) => SECTION_HEADING.test(line.text) || FOLD_START.test(line.text),
  )
  const fold = below[stop]
  if (fold === undefined || !FOLD_START.test(fold.text)) return undefined
  const box = below
    .slice(0, stop)
    .findLast((line) => parseBoxLine(line.text.trimEnd()) !== undefined)
  return {
    heading: (lines[heading]?.number ?? 0) - 1,
    fold: fold.number - 1,
    ...(box !== undefined && { box: box.number - 1 }),
  }
}

/** Takes one line out, and one of the two blank lines it stood between. */
function removeLine(lines: string[], at: number): void {
  const isAlone =
    lines[at - 1]?.trim() === '' && (lines[at + 1] ?? '').trim() === ''
  lines.splice(at, isAlone ? 2 : 1)
}

/**
 * Puts the line under the last box above the fold and its text, or first in the section when
 * none is there. Its blank line below is what lets GitHub render the fold.
 */
function insertAboveFold(
  lines: string[],
  { heading, fold, box }: FoldedTesting,
  line: string,
): void {
  if (box === undefined) {
    const first = lines.findIndex(
      (row, index) => index > heading && row.trim() !== '',
    )
    lines.splice(heading + 1, first - heading - 1, '', line, '')
    return
  }
  let at = box + 1
  for (let row = at; row < fold; row += 1) {
    const text = lines[row] ?? ''
    if (text.trim() === '') continue
    if (row !== at && !/^\s/.test(text)) break
    at = row + 1
  }
  lines.splice(at, 0, line, ...(at === fold ? [''] : []))
}

/**
 * Puts the UI pass line in a pull request body and touches nothing else, in the
 * place `placeUiPassLine` states.
 */
export function writeUiPassLine(body: string, summary: UiPassSummary): string {
  return placeUiPassLine(body, uiPassLine(summary))
}

/**
 * Puts a UI pass line above the first fold in `## Testing`, moved from elsewhere if
 * need be, since a push can open its box again. With no fold it replaces the marked line, or
 * ends Testing, which is created where `sectionAfterTesting` says when absent.
 */
export function placeUiPassLine(body: string, line: string): string {
  const lines = body.split('\n')

  const marked = lines.findIndex((row) => row.includes(UI_PASS_MARKER))
  const folded = findFoldedTesting(body)
  const isInPlace =
    folded === undefined || (marked > folded.heading && marked < folded.fold)
  if (marked !== -1 && isInPlace) {
    lines[marked] = line
    return lines.join('\n')
  }
  if (folded !== undefined) {
    if (marked !== -1) {
      removeLine(lines, marked)
      return placeUiPassLine(lines.join('\n'), line)
    }
    insertAboveFold(lines, folded, line)
    return lines.join('\n')
  }

  const unfenced = unfencedLines(body)
  const testing = unfenced.find((row) => TESTING_HEADING.test(row.text))
  if (testing === undefined) {
    const following = sectionAfterTesting(unfenced)
    if (following === -1) {
      return `${body.trimEnd()}\n\n## Testing\n\n${line}\n`
    }
    lines.splice(following, 0, '## Testing', '', line, '')
    return lines.join('\n')
  }

  const heading = testing.number - 1
  const next = unfenced.find(
    (row) => row.number > testing.number && SECTION_HEADING.test(row.text),
  )
  let last = next === undefined ? lines.length - 1 : next.number - 2
  while (last > heading && lines[last]?.trim() === '') last -= 1

  if (last > heading) {
    lines.splice(last + 1, 0, line)
  } else if (lines[heading + 1] === '') {
    lines.splice(heading + 2, 0, line)
  } else {
    lines.splice(heading + 1, 0, '', line)
  }
  return lines.join('\n')
}

/** Whether a pass driven at one head may tick at the tip, read off the carry the UI gate reads. */
export type TickCarry =
  | {
      readonly kind: 'ticks'
      readonly carriedFrom?: string
      readonly carriedAcross?: CarriedAcross
    }
  | {
      readonly kind: 'refused'
      readonly reason: 'redrive-owed'
      readonly drivenPaths: readonly string[]
    }
  | { readonly kind: 'refused'; readonly reason: 'stale-head' }

/**
 * A gap that could not be read refuses as a rewrite does, so the tick never
 * stamps a tip the lift would refuse.
 */
export function tickCarryOf(carry: UiCarry): TickCarry {
  if (carry.kind === 'covered') return { kind: 'ticks' }
  if (carry.kind === 'carried') {
    const { carriedFrom, carriedAcross } = carry
    return { kind: 'ticks', carriedFrom, carriedAcross }
  }
  if (carry.kind === 'moved') {
    const { drivenPaths } = carry
    return { kind: 'refused', reason: 'redrive-owed', drivenPaths }
  }
  return { kind: 'refused', reason: 'stale-head' }
}

export type TickRefusal = 'no-checklist' | 'no-box' | 'taste-box'

export type TickResult =
  | { readonly kind: 'ticked'; readonly body: string }
  | { readonly kind: 'refused'; readonly reason: TickRefusal }

/**
 * Ticks and stamps the named boxes of a marked body's checklist, folding it once
 * none is open. A refusal writes nothing, so one taste box leaves every box as it
 * was, and a restamp makes a repeat at one head a no-op.
 */
export function tickBoxes(
  body: string,
  numbers: readonly number[],
  head: string,
): TickResult {
  const start = body.indexOf(CHECKLIST_START)
  const end = body.indexOf(CHECKLIST_END, start)
  if (start === -1 || end === -1) {
    return { kind: 'refused', reason: 'no-checklist' }
  }

  const from = start + CHECKLIST_START.length
  const region = body.slice(from, end)
  const boxes = readChecklistBoxes(region)

  const named = numbers.map((number) =>
    boxes.find((box) => box.number === number),
  )
  if (named.some((box) => box === undefined)) {
    return { kind: 'refused', reason: 'no-box' }
  }
  if (named.some((box) => box?.isTaste === true)) {
    return { kind: 'refused', reason: 'taste-box' }
  }

  const lines = region.split('\n')
  for (const box of named) {
    if (box === undefined) continue
    const parsed = parseBoxLine(lines[box.line] ?? '')
    if (parsed !== undefined) lines[box.line] = writeBoxLine(parsed, head)
  }
  return {
    kind: 'ticked',
    body: foldChecks(
      `${body.slice(0, from)}${lines.join('\n')}${body.slice(end)}`,
      head,
    ),
  }
}
