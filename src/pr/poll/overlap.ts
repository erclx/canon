import type { Baseline } from '@/pr/poll/baseline'
import { listFiles, type Row } from '@/pr/poll/classify'

export interface Overlap {
  files: string[]
  pair: readonly [string, string]
}

/**
 * Pairwise merge-tree grows with the square of open pull requests, so only a
 * pair sharing a written path is tested. Each pair comes lower number first,
 * which fixes the order its line and its baseline entry are read in.
 */
export const sharedPairs = (rows: Row[]): [Row, Row][] => {
  const readable = rows
    .filter((row) => row.paths !== null && row.paths.length > 0)
    .toSorted((a, b) => Number(a.number) - Number(b.number))
  const pairs: [Row, Row][] = []
  for (const [index, first] of readable.entries()) {
    const written = new Set(first.paths)
    for (const second of readable.slice(index + 1)) {
      if ((second.paths ?? []).some((path) => written.has(path))) {
        pairs.push([first, second])
      }
    }
  }

  return pairs
}

const partnersOf = (entry: Baseline | undefined): string[] =>
  entry === undefined || entry.overlaps === '' || entry.overlaps === 'none'
    ? []
    : entry.overlaps.split(',')

/**
 * A partner this run could not read keeps its place, so a pull request that
 * drops out of one run and returns does not report the same pair twice.
 */
export const overlapPartners = (
  number: string,
  overlaps: Overlap[],
  old: Baseline | undefined,
  carried: Set<string>,
): string => {
  const partners = new Set(
    overlaps.flatMap(({ pair: [first, second] }) =>
      first === number ? [second] : second === number ? [first] : [],
    ),
  )
  for (const partner of partnersOf(old)) {
    if (carried.has(partner)) partners.add(partner)
  }
  const sorted = [...partners].toSorted((a, b) => Number(a) - Number(b))

  return sorted.length === 0 ? 'none' : sorted.join(',')
}

/** A pair reports once, read off the lower-numbered side's baseline entry. */
export const overlapLines = (
  overlaps: Overlap[],
  known: Map<string, Baseline>,
): string[] =>
  overlaps
    .filter(
      ({ pair: [first, second] }) =>
        !partnersOf(known.get(first)).includes(second),
    )
    .map(
      ({ files, pair: [first, second] }) =>
        `OVERLAP   #${first} #${second} conflict on ${listFiles(files)}`,
    )
