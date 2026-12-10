import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  carryForward,
  formatBaseline,
  parseBaseline,
  readBaseline,
  writeBaseline,
} from '@/pr/poll/baseline'

const HEAD = '1111111111111111111111111111111111111111'

describe('baseline lines', () => {
  it('should write back a twelve-field line the plugin script wrote unchanged', () => {
    const line = `7 ${HEAD} ${HEAD} 1 clean closed 0 closed-head-1111111 fresh 9 settled ${HEAD}`

    expect(formatBaseline(parseBaseline(line))).toBe(line)
  })

  it('should read an eight-field line without a trailing space on write', () => {
    const line = `7 ${HEAD} ${HEAD} 0 unknown closed 0 none`

    const entry = parseBaseline(line)

    expect(entry.evidence).toBe('')
    expect(formatBaseline(entry)).toBe(line)
  })

  it('should keep a closed heading on a carried line and blank an open one', () => {
    const closed = parseBaseline(`7 ${HEAD} none 0 unknown closed 2 none`)
    const open = parseBaseline(`7 ${HEAD} none 0 unknown open 2 none`)

    expect(carryForward(closed).state).toBe('closed')
    expect(carryForward(open).state).toBe('carried')
  })
})

describe('baseline file', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'poll-baseline-'))
  })

  afterEach(() => {
    rmSync(root, { force: true, recursive: true })
  })

  it('should read the baseline the plugin script left at its path', () => {
    const dir = join(root, '.canon', 'tmp', 'pr', 'poll')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'baseline.txt'),
      `7 ${HEAD} none 0 clean open 0 none\n`,
    )

    expect(readBaseline(root).map((entry) => entry.number)).toEqual(['7'])
  })

  it('should write one line per entry with a closing newline', () => {
    writeBaseline(root, ['7 a', '9 b'])

    expect(
      readFileSync(
        join(root, '.canon', 'tmp', 'pr', 'poll', 'baseline.txt'),
        'utf8',
      ),
    ).toBe('7 a\n9 b\n')
  })
})
