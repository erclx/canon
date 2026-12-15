import { describe, expect, it } from 'vitest'
import { installWithRetry, readRetryNotice } from '@/version/install-retry'

/** Answers each try with the next exit code, and records the tries, waits, and notices it saw. */
function scriptedInstall(exitCodes: readonly (number | undefined)[]) {
  const seen = { tries: 0, waits: [] as number[], notices: [] as string[] }
  return {
    seen,
    run: () => Promise.resolve(exitCodes[seen.tries++]),
    wait: (ms: number) => {
      seen.waits.push(ms)
      return Promise.resolve()
    },
    notify: (line: string) => {
      seen.notices.push(line)
    },
  }
}

describe('installWithRetry', () => {
  it('should succeed after one wait when the second try exits zero', async () => {
    const { seen, ...install } = scriptedInstall([1, 0])

    const result = await installWithRetry({ isListed: true, ...install })

    expect(result).toEqual({ exitCode: 0, tries: 2 })
    expect(seen.waits).toEqual([15_000])
  })

  it('should stop after four tries and ninety seconds of waits when every try fails', async () => {
    const { seen, ...install } = scriptedInstall([1, 1, 1, 7, 0])

    const result = await installWithRetry({ isListed: true, ...install })

    expect(result).toEqual({ exitCode: 7, tries: 4 })
    expect(seen.waits).toEqual([15_000, 30_000, 45_000])
  })

  it('should make one try and no wait when the registry listed no target', async () => {
    const { seen, ...install } = scriptedInstall([1, 0])

    const result = await installWithRetry({ isListed: false, ...install })

    expect(result).toEqual({ exitCode: 1, tries: 1 })
    expect(seen.waits).toEqual([])
  })

  it('should make no wait when the first try exits zero', async () => {
    const { seen, ...install } = scriptedInstall([0, 1])

    const result = await installWithRetry({ isListed: true, ...install })

    expect(result).toEqual({ exitCode: 0, tries: 1 })
    expect(seen.waits).toEqual([])
  })

  it('should stop at once when the manager never exited, since no registry answered it', async () => {
    const { seen, ...install } = scriptedInstall([undefined, 0])

    const result = await installWithRetry({ isListed: true, ...install })

    expect(result).toEqual({ exitCode: undefined, tries: 1 })
    expect(seen.waits).toEqual([])
  })

  it('should announce each wait in a line readRetryNotice finds again', async () => {
    const { seen, ...install } = scriptedInstall([1, 0])

    await installWithRetry({ isListed: true, ...install })

    expect(seen.notices).toHaveLength(1)
    expect(readRetryNotice(`! ${seen.notices[0]}`)).toBe(seen.notices[0])
  })
})

describe('readRetryNotice', () => {
  it('should pass over a line the manager wrote', () => {
    expect(readRetryNotice('error: 404 Not Found')).toBeUndefined()
  })
})
