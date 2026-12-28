import { describe, expect, it } from 'vitest'
import type { Baseline } from '@/pr/poll/baseline'
import {
  classify,
  evidenceFromGate,
  heldLine,
  isActionable,
  type Row,
  standingLine,
  unmatchedState,
} from '@/pr/poll/classify'

const HEAD = '1111111111111111111111111111111111111111'
const PRIOR = '2222222222222222222222222222222222222222'

// The orchestrator matches these lines by their leading token and padding, so
// each case asserts the whole line as a literal.
const row = (fields: Partial<Row> = {}): Row => ({
  advisory: [],
  age: 0,
  evidence: '',
  head: HEAD,
  heading: 'none',
  isRebased: false,
  merges: 'clean',
  number: '7',
  passAt: 0,
  paths: [],
  prior: 'none',
  ready: '',
  replyAt: 0,
  resp: 0,
  stale: 'fresh',
  staleFiles: [],
  ui: '',
  uiHead: '',
  unmatchedCount: 0,
  unmatchedHeading: 'none',
  ...fields,
})

const baseline = (fields: Partial<Baseline> = {}): Baseline => ({
  evidence: 'unread',
  head: HEAD,
  merges: 'clean',
  number: '7',
  overlaps: 'none',
  prior: 'none',
  ready: 'none',
  resp: '0',
  stale: 'fresh',
  state: 'none',
  ui: '',
  unmatched: '0',
  ...fields,
})

const context = { base: 'main', countSince: () => 2 }

describe('classify', () => {
  it('should print OPENED with its padding on a first sighting', () => {
    const result = classify(row(), undefined, context)

    expect(result.lines).toEqual([
      'OPENED    #7 at 1111111, clean against main',
    ])
  })

  it('should print SEEN on a first sighting a pass already covers', () => {
    const result = classify(row({ prior: HEAD }), undefined, context)

    expect(result.lines).toEqual([
      'SEEN      #7 at 1111111, first sighting, already covered by a pass',
    ])
  })

  it('should print MOVED with the commit count since the last pass', () => {
    const result = classify(
      row({ prior: PRIOR }),
      baseline({ head: PRIOR, prior: PRIOR }),
      context,
    )

    expect(result.lines).toEqual([
      'MOVED     #7 -> 1111111, 2 commit(s) since your last pass',
    ])
  })

  it('should print CODE-CLOSED and READY once a close readies the head', () => {
    const result = classify(
      row({ heading: 'closed', prior: HEAD, ready: 'ready' }),
      baseline({ prior: HEAD, state: 'open' }),
      context,
    )

    expect(result.lines).toEqual([
      'CODE-CLOSED #7 at 1111111',
      'READY     #7 at 1111111, waiting only on the merge',
    ])
  })

  it('should print STALE naming at most three files', () => {
    const result = classify(
      row({ stale: 'stale', staleFiles: ['a', 'b', 'c', 'd'] }),
      baseline(),
      context,
    )

    expect(result.lines).toEqual([
      'STALE     #7 main changed 4 file(s) it writes since its base: a, b, c, +1 more',
    ])
  })

  it('should print UI-STALE for a close behind the head', () => {
    const result = classify(
      row({ ui: 'closed-behind-2222222' }),
      baseline(),
      context,
    )

    expect(result.lines).toEqual([
      'UI-STALE  #7 closed at 2222222, behind 1111111',
    ])
  })

  it('should keep the baseline unchanged and print nothing when nothing moved', () => {
    const old = baseline({ prior: HEAD, state: 'open' })

    const result = classify(row({ heading: 'open', prior: HEAD }), old, context)

    expect(result).toEqual({ baseline: old, isChanged: false, lines: [] })
  })
})

describe('standingLine', () => {
  it('should read a reading it could not take as unknown, never clear', () => {
    expect(
      standingLine({
        head: HEAD,
        merges: 'unknown',
        number: '7',
        stale: 'fresh',
      }),
    ).toBe(
      'UNKNOWN   #7 at 1111111, whether it merges or is current could not be read',
    )
  })
})

describe('evidenceFromGate', () => {
  it('should read a deploy wait alone as settled', () => {
    const gate = { hasDrivableBox: false, isSettled: false, owed: ['preview'] }

    expect(evidenceFromGate(gate)).toBe('settled')
  })

  it('should read an uncaptured path over an owed comment', () => {
    const gate = {
      hasDrivableBox: false,
      isSettled: false,
      owed: ['evidence'],
      uncaptured: ['src/a.tsx'],
    }

    expect(evidenceFromGate(gate)).toBe('uncaptured')
  })

  it('should read a refused check as unread', () => {
    expect(evidenceFromGate(undefined)).toBe('')
  })
})

describe('isActionable', () => {
  it('should not read UI-STALE as STALE', () => {
    expect(
      isActionable('UI-STALE  #7 closed at 2222222, behind 1111111', 'plain'),
    ).toBe(false)
  })

  it.each([
    'READY',
    'CONFLICT',
    'STALE',
    'OVERLAP',
    'EVIDENCE',
    'UI-CLOSED',
    'CODE-CLOSED',
    'UNMATCHED',
  ])('should end a plain wait on %s', (token) => {
    expect(isActionable(`${token} #7`, 'plain')).toBe(true)
  })

  it('should hold STALLED in a plain wait', () => {
    expect(isActionable('STALLED   #7', 'plain')).toBe(false)
  })

  it.each(['STALLED', 'CONFLICT', 'OVERLAP', 'UNMATCHED'])(
    'should end a reported wait on %s',
    (token) => {
      expect(isActionable(`${token} #7`, 'reported')).toBe(true)
    },
  )

  it.each([
    'READY',
    'STALE',
    'EVIDENCE',
    'UI-CLOSED',
    'CODE-CLOSED',
    'OPENED',
    'MOVED',
    'GONE',
  ])('should hold %s in a reported wait', (token) => {
    expect(isActionable(`${token} #7`, 'reported')).toBe(false)
  })

  it('should count the held lines an exit carries', () => {
    expect(
      heldLine(
        [
          'RESPONSE  #7 answered with no new commit',
          'CODE-CLOSED #7 at 1111111',
        ],
        'plain',
      ),
    ).toEqual(['HELD      1 line(s) above ended no wait'])
  })

  it('should count a line only a plain wait ends on as held in a reported one', () => {
    expect(
      heldLine(
        ['CODE-CLOSED #7 at 1111111', 'CONFLICT  #7 no longer merges'],
        'reported',
      ),
    ).toEqual(['HELD      1 line(s) above ended no wait'])
  })
})

describe('unmatchedState', () => {
  it('should count the Preview and Evidence comments as known and a new heading as not', () => {
    const comments = ['## Preview', '## Evidence', '## Status'].map(
      (heading) => ({ body: `${heading}\n\nText.` }),
    )

    expect(unmatchedState(comments)).toEqual({ count: 1, heading: '## Status' })
  })
})
