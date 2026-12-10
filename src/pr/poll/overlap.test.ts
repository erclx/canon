import { describe, expect, it } from 'vitest'
import { parseBaseline } from '@/pr/poll/baseline'
import type { Row } from '@/pr/poll/classify'
import { overlapLines, overlapPartners, sharedPairs } from '@/pr/poll/overlap'

const written = (number: string, paths: null | string[]): Row => ({
  advisory: [],
  age: 0,
  evidence: '',
  head: number.repeat(40).slice(0, 40),
  heading: 'none',
  isRebased: false,
  merges: 'clean',
  number,
  passAt: 0,
  paths,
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
})

describe('sharedPairs', () => {
  it('should pair only pull requests sharing a path, lower number first', () => {
    const rows = [
      written('9', ['a.txt']),
      written('7', ['a.txt', 'b.txt']),
      written('8', ['c.txt']),
      written('5', null),
    ]

    const pairs = sharedPairs(rows).map(([first, second]) => [
      first.number,
      second.number,
    ])

    expect(pairs).toEqual([['7', '9']])
  })
})

describe('overlapLines', () => {
  const overlap = { files: ['a.txt'], pair: ['7', '9'] as const }

  it('should print a new pair with its padding', () => {
    expect(overlapLines([overlap], new Map())).toEqual([
      'OVERLAP   #7 #9 conflict on a.txt',
    ])
  })

  it('should print nothing for a pair the baseline already holds', () => {
    const known = new Map([
      ['7', parseBaseline('7 h p 0 clean none 0 none fresh 9')],
    ])

    expect(overlapLines([overlap], known)).toEqual([])
  })
})

describe('overlapPartners', () => {
  it('should keep a partner this run carried forward unread', () => {
    const old = parseBaseline('7 h p 0 clean none 0 none fresh 9')

    expect(overlapPartners('7', [], old, new Set(['9']))).toBe('9')
  })
})
