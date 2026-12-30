import { readWaveNumber } from '@/tasks/even-waves'

const NO_WAVE = 'Not in a wave'

/** Every wave number a note opens with, so a drawn cell never repeats one its heading holds. */
const OPENING_MARKERS = /^(?:\s*Wave [1-9]\d*\.(?=\s|$))+\s*/

/**
 * The wave rows sit in on disk: a number, `none` under the heading for rows
 * in no wave, or undefined where no heading says and the cell itself decides.
 */
export type SectionWave = number | 'none' | undefined

/** The section an H3 opens. An undefined wave is some other heading, a person's note to keep. */
export interface WaveSection {
  readonly wave: SectionWave
}

export function readWaveSection(line: string): WaveSection | undefined {
  const heading = /^###\s+(.+?)\s*$/.exec(line)?.[1]
  if (heading === undefined) return undefined
  if (heading === NO_WAVE) return { wave: 'none' }

  const number = /^Wave ([1-9]\d*)$/.exec(heading)?.[1]
  return { wave: number === undefined ? undefined : Number(number) }
}

function withoutMarker(note: string): string {
  return note.replace(OPENING_MARKERS, '')
}

/**
 * Turns a drawn cell back into the note both readers hold, which opens with
 * `Wave <n>.`. The heading wins over a number in the cell, since a person sees it.
 */
export function restoreMarker(wave: SectionWave, cell: string): string {
  if (wave === undefined) return cell

  const reason = withoutMarker(cell)
  if (wave === 'none') return reason
  return reason === '' ? `Wave ${wave}.` : `Wave ${wave}. ${reason}`
}

/** One table under Up next, with the H3 above it when the board numbers its waves. */
export interface DrawnWave<T> {
  readonly heading: string | undefined
  readonly rows: readonly T[]
}

/**
 * Splits rows into the tables they are drawn as, lowest wave first and rows in
 * no wave last, each keeping its order. A row under a heading loses the number
 * its note opens with. With no number on any row, it is one table as given.
 */
export function drawWaves<T extends { readonly waiting: string | undefined }>(
  rows: readonly T[],
): readonly DrawnWave<T>[] {
  const waves = new Map<number, T[]>()
  const none: T[] = []

  for (const row of rows) {
    const note = row.waiting ?? ''
    const wave = readWaveNumber(note)
    if (wave === undefined) {
      none.push(row)
      continue
    }
    const drawn = { ...row, waiting: withoutMarker(note) }
    waves.set(wave, [...(waves.get(wave) ?? []), drawn])
  }

  if (waves.size === 0) return [{ heading: undefined, rows }]

  const drawn = [...waves]
    .sort(([left], [right]) => left - right)
    .map(([wave, members]) => ({ heading: `### Wave ${wave}`, rows: members }))
  return none.length === 0
    ? drawn
    : [...drawn, { heading: `### ${NO_WAVE}`, rows: none }]
}
