import { mkdtempSync, rmSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let forceLockContention = false
let holdLeaf: Promise<void> | undefined

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()

  return {
    ...actual,
    mkdir: async (
      path: Parameters<typeof fs.mkdir>[0],
      options?: Parameters<typeof fs.mkdir>[1],
    ) => {
      const recursive =
        typeof options === 'object' &&
        options !== null &&
        'recursive' in options
          ? options.recursive
          : false

      if (
        forceLockContention &&
        !recursive &&
        String(path).includes('ordinal-locks')
      ) {
        const error = new Error('exists') as NodeJS.ErrnoException
        error.code = 'EEXIST'
        throw error
      }

      if (holdLeaf && /[/\\](intake|groundwork)[/\\]\d+-/.test(String(path))) {
        const gate = holdLeaf
        holdLeaf = undefined
        await gate
      }

      return actual.mkdir(path, options)
    },
  }
})

const { claimOrdinal } = await import('@/records/ordinal')

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-ordinal-contention-'))
  forceLockContention = false
  holdLeaf = undefined
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
  forceLockContention = false
})

describe('claimOrdinal under sustained contention', () => {
  it('should refuse as ordinal-contended when every reservation attempt loses, stale-recovery included', async () => {
    forceLockContention = true

    const outcome = await claimOrdinal(ROOT, 'intake', 'contended-topic')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'ordinal-contended',
      lastOrdinal: '05',
    })
  })
})

describe('claimOrdinal while the winner is still creating its folder', () => {
  it('should land a claim that loses the reservation on the next ordinal while the winner is still creating its folder', async () => {
    // The winner's leaf create waits until the loser settles, the window a loaded machine opens.
    let release: () => void = () => {}
    holdLeaf = new Promise<void>((resolve) => {
      release = resolve
    })

    const claims = [
      claimOrdinal(ROOT, 'intake', 'one'),
      claimOrdinal(ROOT, 'groundwork', 'two'),
    ]
    await Promise.race(claims)
    release()
    const [first, second] = await Promise.all(claims)

    expect([first, second]).toMatchObject([{ ok: true }, { ok: true }])
    expect(
      [first, second].map((outcome) => (outcome.ok ? outcome.ordinal : '')),
    ).toEqual(expect.arrayContaining(['01', '02']))
  })
})
