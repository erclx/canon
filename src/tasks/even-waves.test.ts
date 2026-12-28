import { describe, expect, it } from 'vitest'
import {
  compareBoard,
  evenSplit,
  type EvenSplit,
  type QueuedRow,
  readWaveNumber,
} from '@/tasks/even-waves'

function row(stem: string, fields: Partial<QueuedRow> = {}): QueuedRow {
  return {
    stem,
    waiting: '',
    after: [],
    planned: true,
    files: [`src/${stem}.ts`],
    folders: [],
    ...fields,
  }
}

/** Rows named by letter in board order, `sizes[i]` of them numbered wave `i + 1`. */
function numbered(...sizes: readonly number[]): QueuedRow[] {
  return sizes
    .flatMap((size, index) => Array<number>(size).fill(index + 1))
    .map((wave, index) =>
      row(String.fromCharCode(97 + index), { waiting: `Wave ${wave}. Later` }),
    )
}

function change(
  rows: readonly QueuedRow[],
  stem: string,
  fields: Partial<QueuedRow>,
): QueuedRow[] {
  return rows.map((entry) =>
    entry.stem === stem ? { ...entry, ...fields } : entry,
  )
}

const stems = (split: EvenSplit) =>
  split.waves.map((wave) => wave.rows.map((entry) => entry.stem))

const sizes = (split: EvenSplit) => split.waves.map((wave) => wave.rows.length)

describe('readWaveNumber', () => {
  it.each([
    ['Wave 3. Launch on the word', 3],
    ['Wave 12.', 12],
    ['Launch after the wave 2 release', undefined],
    ['Wave three. Launch on the word', undefined],
    ['Wave 2 is next', undefined],
    ['Wave 2.5 is next', undefined],
    ['Wave 0. Launch on the word', undefined],
    ['', undefined],
  ])('reads %j as %s', (cell, expected) => {
    expect(readWaveNumber(cell)).toBe(expected)
  })
})

describe('evenSplit', () => {
  it('evens ten rows numbered 4, 5, and 1 to 4, 3, and 3 in board order', () => {
    const split = evenSplit(numbered(4, 5, 1))

    expect(stems(split)).toEqual([
      ['a', 'b', 'c', 'd'],
      ['e', 'f', 'g'],
      ['h', 'i', 'j'],
    ])
    expect(split).toMatchObject({ asked: 3, even: true, stops: [] })
  })

  it('counts the waves a board numbers rather than reading its highest number', () => {
    const rows = [
      row('a', { waiting: 'Wave 4. Later' }),
      row('b', { waiting: 'Wave 4. Later' }),
      row('c', { waiting: 'Wave 7. Later' }),
      row('d', { waiting: 'Wave 7. Later' }),
    ]

    expect(sizes(evenSplit(rows))).toEqual([2, 2])
  })

  it('uses one wave when nothing is numbered, shared, or waited on', () => {
    const split = evenSplit([row('a'), row('b')])

    expect(stems(split)).toEqual([['a', 'b']])
    expect(split.asked).toBeNull()
  })

  it('takes the wave count it is given over the one the board numbers', () => {
    expect(sizes(evenSplit(numbered(3, 3), { waves: 3 }))).toEqual([2, 2, 2])
  })

  it('opens no empty wave when asked for more waves than there are rows', () => {
    const split = evenSplit([row('a'), row('b')], { waves: 5 })

    expect(stems(split)).toEqual([['a'], ['b']])
    expect(split.asked).toBe(5)
  })

  describe('a most-per-wave limit', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => row(`r${index}`))

    it('opens as many waves as twenty rows at five each need', () => {
      const split = evenSplit(twenty, { most: 5 })

      expect(sizes(split)).toEqual([5, 5, 5, 5])
      expect(split.asked).toBeNull()
    })

    it('drops the count the board numbers for the fewest waves that fit', () => {
      expect(sizes(evenSplit(numbered(3, 3, 3), { most: 5 }))).toEqual([5, 4])
    })

    it('gives each row its own wave at a limit of 1', () => {
      const rows = [row('a'), row('b'), row('c')]

      expect(stems(evenSplit(rows, { most: 1 }))).toEqual([['a'], ['b'], ['c']])
    })

    it('opens one wave when the limit is larger than the row count', () => {
      expect(sizes(evenSplit([row('a'), row('b')], { most: 5 }))).toEqual([2])
    })

    it('opens more waves than it was asked for when the limit needs them', () => {
      const split = evenSplit(twenty, { waves: 3, most: 5 })

      expect(sizes(split)).toEqual([5, 5, 5, 5])
      expect(split.asked).toBe(3)
    })

    it('keeps a larger count it was asked for', () => {
      expect(sizes(evenSplit(twenty, { waves: 5, most: 5 }))).toEqual([
        4, 4, 4, 4, 4,
      ])
    })

    it('opens a wave past the limit rather than growing one behind a wait', () => {
      const rows = [
        row('a'),
        ...['b', 'c', 'd', 'e', 'f'].map((stem) => row(stem, { after: ['a'] })),
      ]
      const split = evenSplit(rows, { most: 3 })

      expect(stems(split)[0]).toEqual(['a'])
      expect(sizes(split)).toHaveLength(3)
      expect(Math.max(...sizes(split))).toBe(3)
    })

    it('finds the fewest waves where filling in board order would open more', () => {
      const rows = [row('a'), row('b'), row('c'), row('d', { after: ['c'] })]

      expect(sizes(evenSplit(rows, { most: 2 }))).toEqual([2, 2])
    })
  })

  it('returns no wave for a board with no planned row', () => {
    const split = evenSplit([])

    expect(split).toMatchObject({ waves: [], even: true, stops: [] })
  })

  describe('waits', () => {
    it('places a row after a task it waits on that sits below it', () => {
      const rows = change(numbered(2, 2), 'a', { after: ['d'] })

      expect(stems(evenSplit(rows))).toEqual([
        ['b', 'd'],
        ['a', 'c'],
      ])
    })

    it('adds a wave when the waits need more than the board numbers', () => {
      const rows = [row('a'), row('b', { after: ['a'] })]
      const split = evenSplit(rows, { waves: 1 })

      expect(stems(split)).toEqual([['a'], ['b']])
      expect(split.asked).toBe(1)
    })

    it('carries a wait on a task outside the split without ordering by it', () => {
      const split = evenSplit([row('a', { after: ['in-flight'] })])

      expect(split.waves).toEqual([
        { wave: 1, rows: [{ stem: 'a', after: ['in-flight'] }] },
      ])
    })

    it('leaves out two rows waiting on each other and what waits on them', () => {
      const rows = [
        row('a', { after: ['b'] }),
        row('b', { after: ['a'] }),
        row('c', { after: ['a'] }),
        row('d'),
      ]
      const split = evenSplit(rows)

      expect(stems(split)).toEqual([['d']])
      expect(split.left).toEqual([
        { stem: 'a', reason: 'cyclic' },
        { stem: 'b', reason: 'cyclic' },
        { stem: 'c', reason: 'cyclic' },
      ])
    })
  })

  it('names a row with no plan and leaves it out', () => {
    const split = evenSplit([row('a'), row('b', { planned: false })])

    expect(stems(split)).toEqual([['a']])
    expect(split.left).toEqual([{ stem: 'b', reason: 'unplanned' }])
  })

  describe('shared paths', () => {
    it('keeps two rows naming one file apart', () => {
      const rows = numbered(2, 2).map((entry) =>
        ['a', 'b'].includes(entry.stem)
          ? { ...entry, files: ['src/own.ts', 'src/x.ts'] }
          : entry,
      )

      expect(stems(evenSplit(rows))).toEqual([
        ['a', 'c'],
        ['b', 'd'],
      ])
    })

    it('lists a folder covering another row file and keeps nothing apart', () => {
      const split = evenSplit([
        row('a', { files: [], folders: ['src/tasks'] }),
        row('b', { files: ['src/tasks/x.ts'] }),
      ])

      expect(stems(split)).toEqual([['a', 'b']])
      expect(split.folders).toEqual([{ path: 'src/tasks', stems: ['a', 'b'] }])
    })
  })

  describe('a board that cannot be even', () => {
    it('names the waits that stop it', () => {
      const rows = numbered(1, 5).map((entry) =>
        entry.stem === 'a' ? entry : { ...entry, after: ['a'] },
      )
      const split = evenSplit(rows)

      expect(sizes(split)).toEqual([1, 5])
      expect(split.even).toBe(false)
      expect(split.stops).toEqual([
        { source: 'waiting', stem: 'e', to: 'a' },
        { source: 'waiting', stem: 'f', to: 'a' },
      ])
    })

    it('names the files that stop it, and every file a pair shares', () => {
      const shares = ['src/x.ts', 'src/y.ts']
      const rows = [
        row('a', { files: shares }),
        row('b', { files: shares }),
        row('c', { after: ['b'], files: shares }),
        row('d', { after: ['b'] }),
        row('e', { after: ['b'] }),
        row('f', { after: ['b'] }),
        row('g', { after: ['b'] }),
        row('h', { after: ['b'] }),
        row('i', { after: ['b'] }),
      ]
      const split = evenSplit(rows, { waves: 3 })

      expect(split.even).toBe(false)
      expect(split.stops).toContainEqual({
        source: 'shared',
        stems: ['a', 'b'],
        paths: shares,
      })
    })
  })

  it('names no stop when the search for them runs out of tries', () => {
    const shared: Record<number, string> = {
      1: 's0',
      2: 's1',
      3: 's1',
      5: 's1',
    }
    const rows = Array.from({ length: 14 }, (_, index) =>
      row(`r${index}`, {
        waiting: `Wave ${(index % 4) + 1}. Later`,
        after: index < 12 ? ['r12'] : [],
        files: shared[index] ? [shared[index]] : [],
      }),
    )

    expect(evenSplit(rows)).toMatchObject({
      even: false,
      stops: [],
      stopped: true,
    })
  })

  describe('a long board', () => {
    const chained = Array.from({ length: 20 }, (_, index) =>
      row(`r${index}`, {
        files: [`src/${index % 7}.ts`, `src/s${index % 6}.ts`],
        after: index % 5 === 4 ? [`r${index - 3}`] : [],
      }),
    )
    const waveOf = (split: EvenSplit) =>
      new Map(
        split.waves.flatMap((wave) =>
          wave.rows.map((entry) => [entry.stem, wave.wave] as const),
        ),
      )

    it('says it stopped at its limit and still places every row safely', () => {
      const split = evenSplit(chained, { waves: 4, tries: 5 })
      const placed = waveOf(split)
      const late = chained.filter((entry) =>
        entry.after.some(
          (to) => (placed.get(to) ?? 0) >= (placed.get(entry.stem) ?? 0),
        ),
      )
      const clashes = chained.filter((left, index) =>
        chained
          .slice(index + 1)
          .some(
            (right) =>
              placed.get(left.stem) === placed.get(right.stem) &&
              left.files.some((file) => right.files.includes(file)),
          ),
      )

      expect(split.stopped).toBe(true)
      expect(placed.size).toBe(20)
      expect(late).toEqual([])
      expect(clashes).toEqual([])
    })

    it('keeps to the most-per-wave limit when it runs out of tries', () => {
      const split = evenSplit(chained, { most: 3, tries: 5 })

      expect(split.stopped).toBe(true)
      expect(waveOf(split).size).toBe(20)
      expect(Math.max(...sizes(split))).toBeLessThanOrEqual(3)
    })

    it('evens twenty rows inside its own limit', () => {
      const split = evenSplit(chained, { waves: 4 })

      expect(sizes(split)).toEqual([5, 5, 5, 5])
    })
  })
})

describe('compareBoard', () => {
  it('reports 5 and 1 when 3 and 3 fits', () => {
    expect(compareBoard(numbered(5, 1), false)).toMatchObject({
      reason: 'fairer-split',
      sizes: [5, 1],
      fairer: [3, 3],
    })
  })

  it('is silent when the waits allow nothing fairer', () => {
    const rows = numbered(1, 5).map((entry) =>
      entry.stem === 'a' ? entry : { ...entry, after: ['a'] },
    )

    expect(compareBoard(rows, false)).toBeUndefined()
  })

  it('is silent when the waves differ by one', () => {
    expect(compareBoard(numbered(3, 2), false)).toBeUndefined()
  })

  it('is silent on a board with no wave number', () => {
    expect(compareBoard([row('a'), row('b')], false)).toBeUndefined()
  })

  it('says it did not run when only some planned rows carry a number', () => {
    const rows = change(numbered(5, 1), 'c', { waiting: 'Later' })

    expect(compareBoard(rows, false)).toMatchObject({
      reason: 'partly-numbered',
    })
  })

  it('reads a row with no plan out of the partly numbered test', () => {
    const rows = [...numbered(2, 2), row('z', { planned: false })]

    expect(compareBoard(rows, false)).toBeUndefined()
  })

  it('leaves out the lowest wave while a row is in flight', () => {
    expect(compareBoard(numbered(1, 4), true)).toBeUndefined()
  })

  it('reports a lowest wave still the largest while a row is in flight', () => {
    expect(compareBoard(numbered(5, 1), true)).toMatchObject({
      reason: 'fairer-split',
      sizes: [5, 1],
      fairer: [3, 3],
    })
  })

  it('still compares the later waves while a row is in flight', () => {
    expect(compareBoard(numbered(1, 5, 1), true)).toMatchObject({
      reason: 'fairer-split',
      sizes: [5, 1],
      fairer: [3, 3],
    })
  })

  it('says the search stopped rather than reading an unsettled board as fair', () => {
    const rows = numbered(1, 5).map((entry) =>
      entry.stem === 'a' ? entry : { ...entry, after: ['a'] },
    )

    expect(compareBoard(rows, false, { tries: 0 })).toMatchObject({
      reason: 'search-stopped',
    })
  })
})
