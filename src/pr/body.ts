import { type BodyLine, bodyLines } from '@/markdown/scan'
import { escapeCell, type EvidenceReel, SHORT_SHA_LENGTH } from '@/pr/evidence'
import { placeUiPassLine, UI_PASS_MARKER } from '@/pr/tick'
import { MEMBER_LINE } from '@/worktrees/members'

/** The body parts the toolkit owns, each written by a verb or read by a hook rather than authored by hand. */
export type MarkerLine = 'ui-pass' | 'fan-in-members' | 'reel'

export type CarryResult =
  | {
      readonly kind: 'composed'
      readonly body: string
      /** The owned parts the file lacked and the live body supplied. */
      readonly carried: readonly MarkerLine[]
    }
  | {
      readonly kind: 'refused'
      readonly reason: 'marker-edited'
      readonly markers: readonly MarkerLine[]
    }

const SECTION_HEADING = /^## /

const REEL_START = '<!-- pr-reel:start -->'
const REEL_END = '<!-- pr-reel:end -->'

/** The most pixels a reel asks for in the description, since one filmed wider is shrunk to fit the column. */
const REEL_MAX_EMBED = 960

interface Found {
  readonly line: string
  readonly index: number
}

function findUiPass(lines: readonly string[]): Found | undefined {
  const index = lines.findIndex((row) => row.includes(UI_PASS_MARKER))
  return index === -1 ? undefined : { line: lines[index] ?? '', index }
}

function findMember(lines: readonly string[]): Found | undefined {
  const index = lines.findIndex((row) => MEMBER_LINE.test(row))
  return index === -1 ? undefined : { line: lines[index] ?? '', index }
}

/** The first and last line of the reel block, by index in the body. */
interface BlockSpan {
  readonly start: number
  readonly end: number
}

/**
 * Where the reel block sits, skipping one a fence quotes. A stray opening marker
 * is passed over for the next, so a replace never takes the text between them.
 */
function findReelBlock(lines: readonly BodyLine[]): BlockSpan | undefined {
  let start: number | undefined
  for (const line of lines) {
    if (line.fenced) continue
    const text = line.text.trim()
    if (text === REEL_START) start = line.number - 1
    if (text === REEL_END && start !== undefined) {
      return { start, end: line.number - 1 }
    }
  }
  return undefined
}

function readReelBlock(body: string): string | undefined {
  const span = findReelBlock(bodyLines(body))
  return span === undefined
    ? undefined
    : body
        .split('\n')
        .slice(span.start, span.end + 1)
        .join('\n')
}

/** How many reel markers a body carries outside a fence, two for one whole block. */
function countReelMarkers(body: string): number {
  return bodyLines(body).filter(
    (line) => !line.fenced && [REEL_START, REEL_END].includes(line.text.trim()),
  ).length
}

function reelImage(reel: EvidenceReel): string {
  const head = reel.head.slice(0, SHORT_SHA_LENGTH)
  const shown = Math.min(reel.width, REEL_MAX_EMBED)
  return `<img src="${escapeCell(reel.link)}" width="${shown}" alt="reel at ${reel.width}, filmed at ${head}">`
}

/**
 * The block that plays the reels, the widest in the open and each other folded
 * under its width, over a link to the Evidence comment they came from. It links
 * no Preview comment, since a close deletes that one.
 */
export function renderReelBlock(
  reels: readonly EvidenceReel[],
  evidenceUrl: string,
): string {
  const [widest, ...others] = reels.toSorted((a, b) => b.width - a.width)
  return [
    REEL_START,
    '',
    ...(widest === undefined ? [] : [reelImage(widest), '']),
    ...others.flatMap((reel) => [
      '<details>',
      `<summary>Reel at ${reel.width}</summary>`,
      '',
      reelImage(reel),
      '',
      '</details>',
      '',
    ]),
    `[Screenshots and checks](${evidenceUrl})`,
    '',
    REEL_END,
  ].join('\n')
}

/**
 * Puts the reel block in a body and touches nothing else. A block already there
 * is replaced where it stands. Otherwise it goes first under `## Outcome`, a
 * section made after `## Summary` when the body has none.
 */
export function placeReelBlock(body: string, block: string): string {
  const scanned = bodyLines(body)
  const lines = body.split('\n')
  const span = findReelBlock(scanned)
  if (span !== undefined) {
    lines.splice(span.start, span.end - span.start + 1, block)
    return lines.join('\n')
  }

  const headings = scanned.filter(
    (line) => !line.fenced && SECTION_HEADING.test(line.text),
  )
  const indexOf = (title: RegExp): number =>
    headings.findIndex((line) => title.test(line.text))
  const outcome = headings[indexOf(/^## Outcome\s*$/)]
  if (outcome !== undefined) {
    const isGapBelow = lines[outcome.number]?.trim() === ''
    lines.splice(outcome.number, isGapBelow ? 1 : 0, '', block, '')
    return lines.join('\n')
  }
  const following = headings[indexOf(/^## Summary\s*$/) + 1]
  if (following === undefined) {
    return `${body.trimEnd()}\n\n## Outcome\n\n${block}\n`
  }
  lines.splice(following.number - 1, 0, '## Outcome', '', block, '')
  return lines.join('\n')
}

const same = (a: string, b: string): boolean => a.trimEnd() === b.trimEnd()

/**
 * Puts the member line at the end of the section that holds it in the live
 * body, matched by heading, else at the end of the body.
 */
function placeMemberLine(
  body: string,
  line: string,
  heading: string | undefined,
): string {
  const lines = body.split('\n')
  const at = heading === undefined ? -1 : lines.indexOf(heading)
  if (at === -1) return `${body.trimEnd()}\n\n${line}\n`

  const next = lines.findIndex(
    (row, index) => index > at && SECTION_HEADING.test(row),
  )
  let last = next === -1 ? lines.length - 1 : next - 1
  while (last > at && lines[last]?.trim() === '') last -= 1

  if (last > at) {
    lines.splice(last + 1, 0, line)
  } else {
    lines.splice(at + 1, 0, '', line)
  }
  return lines.join('\n')
}

/** The nearest section heading above a line, absent when none precedes it. */
function headingAbove(
  lines: readonly string[],
  index: number,
): string | undefined {
  for (let row = index - 1; row >= 0; row -= 1) {
    const text = lines[row] ?? ''
    if (SECTION_HEADING.test(text)) return text
  }
  return undefined
}

/**
 * Carries each owned part the file dropped, and refuses a file changing one, or
 * adding a UI pass line or a reel block, which only a verb writes. A file may add
 * a member line, since the integrator writes its own.
 */
export function carryMarkerLines(live: string, file: string): CarryResult {
  const liveLines = live.split('\n')
  const fileLines = file.split('\n')

  const livePass = findUiPass(liveLines)
  const filePass = findUiPass(fileLines)
  const liveMember = findMember(liveLines)
  const fileMember = findMember(fileLines)

  const liveReel = readReelBlock(live)
  const fileReel = readReelBlock(file)
  const fileMarkers = countReelMarkers(file)

  const edited: MarkerLine[] = []
  if (
    filePass !== undefined &&
    (livePass === undefined || !same(livePass.line, filePass.line))
  ) {
    edited.push('ui-pass')
  }
  if (
    liveMember !== undefined &&
    fileMember !== undefined &&
    !same(liveMember.line, fileMember.line)
  ) {
    edited.push('fan-in-members')
  }
  const isReelCopied =
    fileReel !== undefined &&
    fileReel === liveReel &&
    fileMarkers <= countReelMarkers(live)
  if (fileMarkers > 0 && !isReelCopied) edited.push('reel')
  if (edited.length > 0) {
    return { kind: 'refused', reason: 'marker-edited', markers: edited }
  }

  let body = file
  const carried: MarkerLine[] = []
  if (livePass !== undefined && filePass === undefined) {
    body = placeUiPassLine(body, livePass.line)
    carried.push('ui-pass')
  }
  if (liveMember !== undefined && fileMember === undefined) {
    body = placeMemberLine(
      body,
      liveMember.line,
      headingAbove(liveLines, liveMember.index),
    )
    carried.push('fan-in-members')
  }
  if (liveReel !== undefined && fileMarkers === 0) {
    body = placeReelBlock(body, liveReel)
    carried.push('reel')
  }
  return { kind: 'composed', body, carried }
}
