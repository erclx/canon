import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

/** One baseline line, kept as the strings it was written with. */
export interface Baseline {
  /** An `EvidenceState`, or empty on a line written before the field existed. */
  evidence: string
  head: string
  merges: string
  number: string
  /** Open pull requests this one conflicts with, comma-separated, or `none`. */
  overlaps: string
  prior: string
  /** The head READY reported at, or `none`, so a standing reading reports once. */
  ready: string
  resp: string
  stale: string
  state: string
  ui: string
  unmatched: string
}

/** Takes the first twelve fields and ignores the rest, so a short or padded line still reads. */
export const parseBaseline = (line: string): Baseline => {
  const fields = line.split(' ')

  return {
    evidence: fields[10] ?? '',
    head: fields[1] ?? '',
    merges: fields[4] ?? '',
    number: fields[0] ?? '',
    overlaps: fields[9] ?? '',
    prior: fields[2] ?? '',
    ready: fields[11] ?? '',
    resp: fields[3] ?? '',
    stale: fields[8] ?? '',
    state: fields[5] ?? '',
    ui: fields[7] ?? '',
    unmatched: fields[6] ?? '',
  }
}

/**
 * New fields append at the end, so every positional read of an older line still
 * lands. A field an older line never carried stays empty and is not written
 * back as a trailing space.
 */
export const formatBaseline = (entry: Baseline): string =>
  [
    entry.number,
    entry.head,
    entry.prior,
    entry.resp,
    entry.merges,
    entry.state,
    entry.unmatched,
    entry.ui,
    entry.stale,
    entry.overlaps,
    entry.evidence,
    entry.ready,
  ]
    .join(' ')
    .trimEnd()

/**
 * An unread pull request keeps its line, so the GONE sweep does not read the gap
 * as a merge. Its heading is blanked unless it reads `reported` or `closed`, and
 * a kept `closed` stops the close printing again on the next read.
 */
export const carryForward = (old: Baseline): Baseline => ({
  ...old,
  state:
    old.state === 'reported' || old.state === 'closed' ? old.state : 'carried',
})

/**
 * Per-machine mutable state under the main worktree root, kept in gitignored
 * scratch at the path the plugin script wrote, so a switch from one to the
 * other reads the last run's baseline.
 */
export const pollStateDir = (root: string): string =>
  join(root, '.canon', 'tmp', 'pr', 'poll')

const baselinePath = (root: string): string =>
  join(pollStateDir(root), 'baseline.txt')

/**
 * Held lines are movement the baseline already took, so a wait stopped before
 * it printed them would lose them. They sit beside the baseline until a run prints them.
 */
const heldPath = (root: string): string => join(pollStateDir(root), 'held.txt')

const readLines = (path: string): string[] =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
    : []

const writeLines = (path: string, lines: readonly string[]): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, lines.map((line) => `${line}\n`).join(''))
}

export const readBaseline = (root: string): Baseline[] =>
  readLines(baselinePath(root)).map(parseBaseline)

export const writeBaseline = (root: string, lines: readonly string[]): void =>
  writeLines(baselinePath(root), lines)

export const readHeld = (root: string): string[] => readLines(heldPath(root))

export const writeHeld = (root: string, lines: readonly string[]): void =>
  writeLines(heldPath(root), lines)

export const clearHeld = (root: string): void =>
  rmSync(heldPath(root), { force: true })
