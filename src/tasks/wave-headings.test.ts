import { describe, expect, it } from 'vitest'
import {
  drawWaves,
  readWaveSection,
  restoreMarker,
} from '@/tasks/wave-headings'

function row(stem: string, waiting: string) {
  return { stem, waiting }
}

describe('readWaveSection', () => {
  it.each([
    ['### Wave 1', { wave: 1 }],
    ['###  Wave 12  ', { wave: 12 }],
    ['### Not in a wave', { wave: 'none' }],
    ['### Held for the design', { wave: undefined }],
    ['### Wave 1 tonight', { wave: undefined }],
    ['### Wave 0', { wave: undefined }],
  ])('should read %j as the section it opens', (line, section) => {
    expect(readWaveSection(line)).toEqual(section)
  })

  it.each(['## Up next', '#### Wave 1', 'Wave 1', ''])(
    'should read %j as opening no section',
    (line) => {
      expect(readWaveSection(line)).toBeUndefined()
    },
  )
})

describe('restoreMarker', () => {
  it.each([
    ['puts the number back', 2, 'Ready', 'Wave 2. Ready'],
    ['keeps a bare number for an empty cell', 2, '', 'Wave 2.'],
    ['takes the heading over the cell', 2, 'Wave 5. Ready', 'Wave 2. Ready'],
    ['drops a number under no wave', 'none', 'Wave 5. Ready', 'Ready'],
    [
      'keeps the cell under no heading',
      undefined,
      'Wave 5. Ready',
      'Wave 5. Ready',
    ],
    [
      'keeps a wave named past the start',
      2,
      'After Wave 1.',
      'Wave 2. After Wave 1.',
    ],
  ] as const)('%s', (_case, wave, cell, note) => {
    expect(restoreMarker(wave, cell)).toBe(note)
  })
})

describe('drawWaves', () => {
  it('should draw the lowest wave first and rows in none last, each in board order', () => {
    const rows = [
      row('a', 'Ready'),
      row('b', 'Wave 10. Later'),
      row('c', 'Wave 2. First'),
      row('d', 'Wave 10.'),
    ]

    expect(drawWaves(rows)).toEqual([
      { heading: '### Wave 2', rows: [row('c', 'First')] },
      { heading: '### Wave 10', rows: [row('b', 'Later'), row('d', '')] },
      { heading: '### Not in a wave', rows: [row('a', 'Ready')] },
    ])
  })

  it('should draw no heading when no row has a wave', () => {
    const rows = [row('a', 'Ready'), row('b', 'After Wave 2. lands')]

    expect(drawWaves(rows)).toEqual([{ heading: undefined, rows }])
  })

  it('should draw one empty section for no rows', () => {
    expect(drawWaves([])).toEqual([{ heading: undefined, rows: [] }])
  })

  it('should take every number off a note that opens with two', () => {
    expect(drawWaves([row('a', 'Wave 4. Wave 3. Ready')])).toEqual([
      { heading: '### Wave 4', rows: [row('a', 'Ready')] },
    ])
  })
})
