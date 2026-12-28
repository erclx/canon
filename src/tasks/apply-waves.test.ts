import { describe, expect, it } from 'vitest'
import { cutSettled, type NoteRow, splitNotes } from '@/tasks/apply-waves'
import { evenSplit, type QueuedRow } from '@/tasks/even-waves'

function note(
  stem: string,
  waiting: string,
  rest: Partial<NoteRow> = {},
): NoteRow {
  const settled = rest.settled ?? []
  return {
    stem,
    waiting,
    settled,
    unconfirmed: [],
    cut: cutSettled(waiting, settled),
    ...rest,
  }
}

/** Splits rows in the given waves, one list of stems per wave. */
function split(...waves: readonly (readonly string[])[]) {
  return {
    ...evenSplit([]),
    waves: waves.map((stems, index) => ({
      wave: index + 1,
      rows: stems.map((stem) => ({ stem, after: [] })),
    })),
  }
}

/** The new note of one row whose wait on v240.4 has merged, which stays in wave 3. */
function cleared(reason: string, settled = ['v240.4-a']): string | undefined {
  const rows = [note('row', `Wave 3. ${reason}`, { settled })]
  return splitNotes(rows, split(['row'])).changed[0]?.new
}

describe('splitNotes', () => {
  it('changes only the number while the task a note waits on is open', () => {
    const waiting = "Wave 3. Launch on the operator's word, after v240.4"
    const rows = [note('a', 'Wave 2. Ready'), note('b', waiting)]

    expect(splitNotes(rows, split(['a'], [], ['b'])).changed).toEqual([
      {
        stem: 'b',
        old: waiting,
        new: "Wave 4. Launch on the operator's word, after v240.4",
      },
    ])
  })

  it('starts the split at the lowest number the board uses', () => {
    const rows = [note('a', 'Wave 5. Ready'), note('b', 'Wave 3. Ready')]

    const applied = splitNotes(rows, split(['a'], ['b']))

    expect(applied.start).toBe(3)
    expect(applied.changed.map((change) => change.new)).toEqual([
      'Wave 3. Ready',
      'Wave 4. Ready',
    ])
  })

  it('starts the split at a chosen number over the lowest on the board', () => {
    const rows = [note('a', 'Wave 10. Ready'), note('b', 'Wave 10. Ready')]

    const applied = splitNotes(rows, split(['a'], ['b']), 11)

    expect(applied.start).toBe(11)
    expect(applied.changed.map((change) => change.new)).toEqual([
      'Wave 11. Ready',
      'Wave 12. Ready',
    ])
  })

  it('opens a note carrying no number with one, from 1 on a board with none', () => {
    const rows = [note('a', 'Planned, not dispatched yet')]

    expect(splitNotes(rows, split(['a'])).changed[0].new).toBe(
      'Wave 1. Planned, not dispatched yet',
    )
  })

  it.each([
    [
      "Launch on the operator's word, after v240.4",
      "Launch on the operator's word",
    ],
    [
      "Launch on the operator's word after v240.4",
      "Launch on the operator's word",
    ],
    [
      "Launch on the operator's word, launch after v240.4",
      "Launch on the operator's word",
    ],
    [
      "Launch on the operator's word, after v240.4. Rebases on v240.5",
      "Launch on the operator's word. Rebases on v240.5",
    ],
    ['After v240.4, rebases on v240.5', 'Rebases on v240.5'],
    ['Ready. After v240.4', 'Ready'],
    ['Waits on [v240.4: A row](v240.4-a.md), rebases last', 'Rebases last'],
    ['Ready, once v240.4 merges', 'Ready'],
  ])('drops the merged wait from %j', (reason, left) => {
    expect(cleared(reason)).toBe(`Wave 3. ${left}`)
  })

  it.each([
    ['Ready, after v240.4 and v240.5', 'Ready, after v240.5'],
    ['Ready, after v240.5, v240.4', 'Ready, after v240.5'],
    [
      'Ready, after v240.3, v240.4, v240.5, and v240.6',
      'Ready, after v240.3, v240.5, and v240.6',
    ],
  ])('drops only the merged task from %j', (reason, left) => {
    expect(cleared(reason)).toBe(`Wave 3. ${left}`)
  })

  it.each(['After v240.4', 'After v240.4.', 'v240.4', '[a](v240.4-a.md)'])(
    'leaves a reason behind when %j was the whole of it',
    (reason) => {
      expect(cleared(reason)).toBe('Wave 3. Planned, not dispatched yet')
    },
  )

  it.each([
    'After v240.4; v240.5',
    'After v240.4. v240.5',
    'After v240.4, v240.5 rebases',
  ])('keeps the label of the open task following the cut in %j', (reason) => {
    expect(cleared(reason)).toMatch(/^Wave 3\. v240\.5/)
  })

  it.each([
    'Rebases after v240.4',
    'Needs v240.4, and a design pick',
    'Needs v240.4 or a design pick',
    'Ready, after v240.4, which it rebases over',
    'After v240.4, then a design pick',
  ])('keeps the merged wait in %j and names it', (reason) => {
    const rows = [note('a', `Wave 3. ${reason}`, { settled: ['v240.4-a'] })]

    const applied = splitNotes(rows, split(['a']))

    expect(applied.changed).toEqual([])
    expect(applied.kept).toEqual([
      { stem: 'a', task: 'v240.4-a', reason: 'wording' },
    ])
  })

  it('keeps a wait nothing confirms, and names it', () => {
    const rows = [
      note('a', 'Wave 3. Ready, after v240.4', { unconfirmed: ['v240.4-a'] }),
    ]

    const applied = splitNotes(rows, split(['a']))

    expect(applied.changed).toEqual([])
    expect(applied.kept).toEqual([
      { stem: 'a', task: 'v240.4-a', reason: 'unconfirmed' },
    ])
  })

  it('keeps the whole note of a row the split left out, and names it', () => {
    const rows = [
      note('a', 'Wave 3. Ready'),
      note('b', 'Wave 9. After v240.4', { settled: ['v240.4-a'] }),
    ]
    const applied = splitNotes(rows, {
      ...split(['a']),
      left: [{ stem: 'b', reason: 'cyclic' }],
    })

    expect(applied.changed).toEqual([])
    expect(applied.left).toEqual([{ stem: 'b', reason: 'cyclic' }])
  })

  it('keeps every note when the search was cut short, and names each row', () => {
    const queued: QueuedRow[] = ['a', 'b', 'c'].map((stem) => ({
      stem,
      waiting: 'Wave 2. Ready',
      after: [],
      planned: true,
      files: [],
      folders: [],
    }))

    const applied = splitNotes(
      queued.map(({ stem, waiting }) => note(stem, waiting)),
      evenSplit(queued, { waves: 2, tries: 1 }),
    )

    expect(applied.changed).toEqual([])
    expect(applied.left).toEqual([
      { stem: 'a', reason: 'search-stopped' },
      { stem: 'b', reason: 'search-stopped' },
      { stem: 'c', reason: 'search-stopped' },
    ])
  })
})
