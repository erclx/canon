import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  appendVersion,
  nextNumber,
  parseVersions,
  readVersions,
  unlistedNumbers,
} from '@/prototype/versions'

let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'canon-prototype-'))
})

afterEach(() => {
  rmSync(folder, { recursive: true, force: true })
})

/** Saves a version's page as publish does, with no line for it. */
function save(...names: string[]): void {
  mkdirSync(join(folder, 'source'), { recursive: true })
  for (const name of names) writeFileSync(join(folder, 'source', name), '')
}

describe('parseVersions', () => {
  it('should read each part of a line', () => {
    const line =
      '- **3**, 2026-01-02: The header is fixed. Asked by the operator. Look: hero-section/arm-2-1280.'

    expect(parseVersions(line)).toEqual([
      {
        n: 3,
        date: '2026-01-02',
        what: 'The header is fixed.',
        who: 'the operator',
        look: 'hero-section/arm-2-1280',
      },
    ])
  })

  it('should put the newest first whatever order the lines are in', () => {
    const text = [
      '- **2**, 2026-01-02: Two. Asked by the judge. Look: same.',
      '- **10**, 2026-01-03: Ten. Asked by the judge. Look: same.',
      '- **1**, 2026-01-01: One. Asked by the judge. Look: same.',
    ].join('\n')

    expect(parseVersions(text).map(({ n }) => n)).toEqual([10, 2, 1])
  })

  it('should read a line written by hand that names no asker or look', () => {
    expect(parseVersions('- **1**, 2026-01-01: First page')).toEqual([
      { n: 1, date: '2026-01-01', what: 'First page' },
    ])
  })

  it('should keep the words a change shares with the line format', () => {
    const [version] = parseVersions(
      '- **1**, 2026-01-01: Adds Asked by to each row. Asked by the judge. Look: same.',
    )

    expect(version).toMatchObject({
      what: 'Adds Asked by to each row.',
      who: 'the judge',
    })
  })
})

describe('appendVersion', () => {
  it('should start the file with how to go back, then list the version', () => {
    appendVersion(folder, {
      n: 1,
      date: '2026-01-01',
      what: 'First whole page',
      who: 'the operator',
      look: 'asked',
    })

    expect(readVersions(folder)).toEqual([
      {
        n: 1,
        date: '2026-01-01',
        what: 'First whole page.',
        who: 'the operator',
        look: 'asked',
      },
    ])
  })

  it('should put a change typed over several lines on one', () => {
    appendVersion(folder, {
      n: 1,
      date: '2026-01-01',
      what: 'Two\n\n  parts.',
      who: 'the operator.',
      look: 'same',
    })

    expect(readVersions(folder)).toMatchObject([
      { what: 'Two parts.', who: 'the operator' },
    ])
  })

  it('should start a line of its own after an edit that dropped the last newline', () => {
    writeFileSync(
      join(folder, 'versions.md'),
      '- **1**, 2026-01-01: One. Asked by the judge. Look: same.',
    )

    appendVersion(folder, {
      n: 2,
      date: '2026-01-02',
      what: 'Two.',
      who: 'the judge',
      look: 'same',
    })

    expect(readVersions(folder).map(({ n }) => n)).toEqual([2, 1])
  })
})

describe('nextNumber', () => {
  it('should start at one', () => {
    expect(nextNumber(folder)).toBe(1)
  })

  it('should follow the highest line when a number is missing', () => {
    writeFileSync(
      join(folder, 'versions.md'),
      '- **1**, 2026-01-01: One\n- **7**, 2026-01-02: Seven\n',
    )

    expect(nextNumber(folder)).toBe(8)
  })

  it('should follow a saved page that has no line', () => {
    save('v04.html')
    writeFileSync(join(folder, 'versions.md'), '- **2**, 2026-01-01: Two\n')

    expect(nextNumber(folder)).toBe(5)
  })
})

describe('unlistedNumbers', () => {
  it('should name each saved page the list has no line for', () => {
    save('v01.html', 'v02.html', 'v03.html')
    writeFileSync(join(folder, 'versions.md'), '- **2**, 2026-01-01: Two\n')

    expect(unlistedNumbers(folder)).toEqual([1, 3])
  })
})
