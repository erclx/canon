import { describe, expect, it } from 'vitest'
import {
  type HeldPull,
  type HoldApi,
  hasHoldLabel,
  hold,
  release,
} from '@/pr/hold'

const OPEN: HeldPull = { state: 'open', isHeld: false }
const HELD: HeldPull = { state: 'open', isHeld: true }

/** Answers each read with the next one given, and records the writes between them. */
function fake(...reads: (HeldPull | 'absent' | undefined)[]) {
  const writes: string[] = []
  const queue = [...reads]
  const api: HoldApi = {
    readPull: async () => queue.shift(),
    addLabel: async () => {
      writes.push('add')
    },
    removeLabel: async () => {
      writes.push('remove')
    },
  }
  return { api, writes }
}

describe('hasHoldLabel', () => {
  it.each([
    ['the label among others', [{ name: 'risk: low' }, { name: 'hold' }], true],
    ['another case of it', [{ name: 'Hold' }], true],
    ['a label that only contains the word', [{ name: 'on hold' }], false],
    ['no labels', [], false],
    ['a row with no labels field', undefined, false],
  ])('should read %s', (_, labels, expected) => {
    expect(hasHoldLabel(labels)).toBe(expected)
  })
})

describe('hold', () => {
  it('should hold an open pull request and say it changed', async () => {
    const { api, writes } = fake(OPEN, HELD)

    expect(await hold(api, 7)).toEqual({
      reason: 'held',
      isOk: true,
      number: 7,
      isChanged: true,
    })
    expect(writes).toEqual(['add'])
  })

  it('should succeed with no write when the pull request is held already', async () => {
    const { api, writes } = fake(HELD)

    expect(await hold(api, 7)).toMatchObject({
      reason: 'held',
      isChanged: false,
    })
    expect(writes).toEqual([])
  })

  it.each([
    ['merged', 'already-merged'],
    ['closed', 'pull-closed'],
  ] as const)(
    'should refuse a %s pull request and write nothing',
    async (state, reason) => {
      const { api, writes } = fake({ state, isHeld: false })

      expect(await hold(api, 7)).toEqual({ reason, isOk: false, number: 7 })
      expect(writes).toEqual([])
    },
  )

  it('should refuse already-merged when the merge landed before the label did', async () => {
    const { api } = fake(OPEN, { state: 'merged', isHeld: true })

    expect(await hold(api, 7)).toMatchObject({
      reason: 'already-merged',
      isOk: false,
    })
  })

  it('should refuse when the label is still off after the write', async () => {
    const { api } = fake(OPEN, OPEN)

    expect(await hold(api, 7)).toMatchObject({
      reason: 'label-failed',
      isOk: false,
    })
  })

  it('should refuse rather than claim a hold it could not read back', async () => {
    const { api } = fake(OPEN, undefined)

    expect(await hold(api, 7)).toMatchObject({
      reason: 'gh-failed',
      isOk: false,
    })
  })

  it.each([
    ['absent', 'no-pull'],
    [undefined, 'gh-failed'],
  ] as const)(
    'should refuse a first read answering %s as %s',
    async (read, reason) => {
      const { api, writes } = fake(read)

      expect(await hold(api, 7)).toMatchObject({ reason, isOk: false })
      expect(writes).toEqual([])
    },
  )
})

describe('release', () => {
  it('should take the hold off and say it changed', async () => {
    const { api, writes } = fake(HELD, OPEN)

    expect(await release(api, 7)).toEqual({
      reason: 'released',
      isOk: true,
      number: 7,
      isChanged: true,
    })
    expect(writes).toEqual(['remove'])
  })

  it('should succeed with no write when nothing was held', async () => {
    const { api, writes } = fake(OPEN)

    expect(await release(api, 7)).toMatchObject({
      reason: 'released',
      isChanged: false,
    })
    expect(writes).toEqual([])
  })

  it('should refuse when the label is still on after the write', async () => {
    const { api } = fake(HELD, HELD)

    expect(await release(api, 7)).toMatchObject({
      reason: 'label-failed',
      isOk: false,
    })
  })

  it.each([
    ['absent', 'no-pull'],
    [undefined, 'gh-failed'],
  ] as const)(
    'should refuse a first read answering %s as %s',
    async (read, reason) => {
      const { api } = fake(read)

      expect(await release(api, 7)).toMatchObject({ reason, isOk: false })
    },
  )
})
