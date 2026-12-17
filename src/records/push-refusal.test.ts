import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearRefusal,
  OVERDUE_MS,
  REFUSAL_MARKER,
  recordRefusal,
  refusalAge,
} from '@/records/push-refusal'

let DIR: string

const START = new Date('2026-12-01T09:00:00.000Z')

function later(ms: number): Date {
  return new Date(START.getTime() + ms)
}

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), 'canon-push-refusal-'))
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

describe('refusalAge', () => {
  it('should read a refusal just under three days old as not overdue', () => {
    expect(refusalAge(START, later(OVERDUE_MS - 1))).toEqual({
      refusedSince: START.toISOString(),
      overdue: false,
    })
  })

  it('should read a refusal three days old as overdue', () => {
    expect(refusalAge(START, later(OVERDUE_MS)).overdue).toBe(true)
  })
})

describe('recordRefusal', () => {
  it('should keep the first refusal time across a later refusal', async () => {
    await recordRefusal(DIR, START)

    const age = await recordRefusal(DIR, later(OVERDUE_MS))

    expect(age).toEqual({ refusedSince: START.toISOString(), overdue: true })
  })

  it('should rewrite a marker that does not parse', async () => {
    writeFileSync(join(DIR, REFUSAL_MARKER), 'not a time\n')

    const age = await recordRefusal(DIR, START)

    expect(age).toEqual({ refusedSince: START.toISOString(), overdue: false })
    expect(readFileSync(join(DIR, REFUSAL_MARKER), 'utf8').trim()).toBe(
      START.toISOString(),
    )
  })

  it('should rewrite a marker holding a time in the future', async () => {
    writeFileSync(join(DIR, REFUSAL_MARKER), `${later(60_000).toISOString()}\n`)

    const age = await recordRefusal(DIR, START)

    expect(age?.refusedSince).toBe(START.toISOString())
  })

  it('should answer no age when the marker cannot be written', async () => {
    const age = await recordRefusal(join(DIR, 'missing'), START)

    expect(age).toBeUndefined()
  })
})

describe('clearRefusal', () => {
  it('should remove the marker so the next refusal starts a new age', async () => {
    await recordRefusal(DIR, START)

    await clearRefusal(DIR)

    expect(existsSync(join(DIR, REFUSAL_MARKER))).toBe(false)
    const age = await recordRefusal(DIR, later(OVERDUE_MS))
    expect(age?.refusedSince).toBe(later(OVERDUE_MS).toISOString())
  })

  it('should settle when no marker exists', async () => {
    await expect(clearRefusal(DIR)).resolves.toBeUndefined()
  })
})
