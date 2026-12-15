import { describe, expect, it } from 'vitest'
import {
  installFailure,
  installWithRetry,
  pendingNote,
  readbackShortfall,
  singleLine,
  upgradedMessage,
} from '@/commands/upgrade'

describe('upgradedMessage', () => {
  it('should report the version move when the reinstall changed it', () => {
    expect(upgradedMessage('4.10.0', '4.11.0')).toBe(
      'CLI upgraded 4.10.0 to 4.11.0.',
    )
  })

  it('should report no change when the reinstall left the version the same', () => {
    expect(upgradedMessage('4.11.0', '4.11.0')).toBe(
      'CLI reinstalled 4.11.0, unchanged.',
    )
  })
})

describe('pendingNote', () => {
  it('should name both versions when the checkout is ahead of what npm serves', () => {
    expect(pendingNote('5.0.0', '5.1.0')).toBe(
      'The checkout is at 5.1.0 and npm serves 5.0.0.',
    )
  })

  it('should report nothing when the checkout equals what npm serves', () => {
    expect(pendingNote('5.1.0', '5.1.0')).toBeUndefined()
  })

  it('should report nothing when the checkout is behind what npm serves', () => {
    expect(pendingNote('5.1.0', '5.0.0')).toBeUndefined()
  })

  it('should report nothing when there is no checkout', () => {
    expect(pendingNote('5.1.0', undefined)).toBeUndefined()
  })

  it('should report nothing when the checkout version does not parse', () => {
    expect(pendingNote('5.1.0', 'next')).toBeUndefined()
  })

  it('should report nothing when npm has served no version', () => {
    expect(pendingNote(undefined, '5.1.0')).toBeUndefined()
  })
})

describe('singleLine', () => {
  it('should swap a double quote for an apostrophe', () => {
    expect(
      singleLine('Unexpected token \'<\', "<html>..." is not valid JSON'),
    ).toBe("Unexpected token '<', '<html>...' is not valid JSON")
  })

  it('should collapse embedded newlines and repeated whitespace to one space', () => {
    expect(singleLine('line one\nline   two')).toBe('line one line two')
  })

  it('should leave ordinary text unchanged', () => {
    expect(singleLine('Installed 4.11.0, which is the newest published.')).toBe(
      'Installed 4.11.0, which is the newest published.',
    )
  })
})

describe('readbackShortfall', () => {
  it('should name before, target, and after when the reinstall left the old version', () => {
    expect(readbackShortfall('5.146.0', '5.147.0', '5.146.0')).toBe(
      'The reinstall exited 0 but left 5.146.0 installed, below the 5.147.0 npm serves, moving from 5.146.0.',
    )
  })

  it('should pass a readback equal to the target', () => {
    expect(readbackShortfall('5.146.0', '5.147.0', '5.147.0')).toBeUndefined()
  })

  it('should pass a readback newer than the target, a release landing mid-run', () => {
    expect(readbackShortfall('5.146.0', '5.147.0', '5.148.0')).toBeUndefined()
  })

  it('should pass when no target was read, since there is nothing to hold the readback to', () => {
    expect(readbackShortfall('5.146.0', undefined, '5.146.0')).toBeUndefined()
  })

  it('should pass an unparseable readback rather than guess at it', () => {
    expect(readbackShortfall('5.146.0', '5.147.0', 'unknown')).toBeUndefined()
  })
})

/** Answers each try with the next exit code, and counts the tries and waits it saw. */
function scriptedInstall(exitCodes: readonly number[]) {
  const seen = { tries: 0, waits: [] as number[] }
  return {
    seen,
    run: () => Promise.resolve(exitCodes[seen.tries++]),
    wait: (ms: number) => {
      seen.waits.push(ms)
      return Promise.resolve()
    },
  }
}

describe('installWithRetry', () => {
  it('should succeed after one wait when the second try exits zero', async () => {
    const { run, wait, seen } = scriptedInstall([1, 0])

    const result = await installWithRetry({ isListed: true, run, wait })

    expect(result).toEqual({ exitCode: 0, tries: 2 })
    expect(seen.waits).toEqual([15_000])
  })

  it('should stop after four tries and ninety seconds of waits when every try fails', async () => {
    const { run, wait, seen } = scriptedInstall([1, 1, 1, 7, 0])

    const result = await installWithRetry({ isListed: true, run, wait })

    expect(result).toEqual({ exitCode: 7, tries: 4 })
    expect(seen.waits).toEqual([15_000, 30_000, 45_000])
  })

  it('should make one try and no wait when the registry listed no target', async () => {
    const { run, wait, seen } = scriptedInstall([1, 0])

    const result = await installWithRetry({ isListed: false, run, wait })

    expect(result).toEqual({ exitCode: 1, tries: 1 })
    expect(seen.waits).toEqual([])
  })

  it('should make no wait when the first try exits zero', async () => {
    const { run, wait, seen } = scriptedInstall([0, 1])

    const result = await installWithRetry({ isListed: true, run, wait })

    expect(result).toEqual({ exitCode: 0, tries: 1 })
    expect(seen.waits).toEqual([])
  })
})

describe('installFailure', () => {
  const move = {
    command: 'bun add -g canon@5.153.0',
    before: '5.152.0',
    target: '5.153.0',
  }

  it('should name the try count after the versions when the install was retried', () => {
    expect(installFailure({ ...move, exitCode: 1, tries: 4 })).toBe(
      '`bun add -g canon@5.153.0` exited 1 moving from 5.152.0 to 5.153.0 after 4 tries. Run it yourself to read what it reported.',
    )
  })

  it('should keep the plain refusal when the install ran once', () => {
    expect(installFailure({ ...move, exitCode: 1, tries: 1 })).toBe(
      '`bun add -g canon@5.153.0` exited 1 moving from 5.152.0 to 5.153.0. Run it yourself to read what it reported.',
    )
  })
})
