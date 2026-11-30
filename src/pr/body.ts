import { placeUiPassLine, UI_PASS_MARKER } from '@/pr/tick'
import { MEMBER_LINE } from '@/worktrees/members'

/** The body lines the toolkit owns, each written by a verb or read by a hook rather than authored by hand. */
export type MarkerLine = 'ui-pass' | 'fan-in-members'

export type CarryResult =
  | {
      readonly kind: 'composed'
      readonly body: string
      /** The marker lines the file lacked and the live body supplied. */
      readonly carried: readonly MarkerLine[]
    }
  | {
      readonly kind: 'refused'
      readonly reason: 'marker-edited'
      readonly markers: readonly MarkerLine[]
    }

const SECTION_HEADING = /^## /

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
 * Composes the body a PATCH sends from a file and the live body, carrying each
 * marker line the live body holds and the file dropped. A file that changes a
 * live marker line is refused, as is one adding a UI pass line, since only
 * `canon pr tick` writes that line. The integrator writes its own member line,
 * so a file may add one the live body lacks.
 */
export function carryMarkerLines(live: string, file: string): CarryResult {
  const liveLines = live.split('\n')
  const fileLines = file.split('\n')

  const livePass = findUiPass(liveLines)
  const filePass = findUiPass(fileLines)
  const liveMember = findMember(liveLines)
  const fileMember = findMember(fileLines)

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
  return { kind: 'composed', body, carried }
}
