import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchPath } from '@/dispatch/lines'
import { readWaveLimit } from '@/dispatch/wave-limit'

let ROOT: string

const HEADING = '## Waves'

const writeLaunch = (...lines: string[]): Promise<void> =>
  writeFile(launchPath(ROOT), `${lines.join('\n')}\n`, 'utf8')

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'wave-limit-'))
  mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('readWaveLimit', () => {
  it('should read the limit between the two lists', async () => {
    await writeLaunch(
      '# Launch',
      '',
      '## Where each role runs',
      '',
      '- **Builders:** by hand',
      '',
      HEADING,
      '',
      'At most 5 rows per wave.',
      '',
      '## In every prompt',
      '',
      '- Be brief.',
    )

    expect(await readWaveLimit(ROOT)).toEqual({ ok: true, most: 5 })
  })

  it('should read a limit of one row', async () => {
    await writeLaunch(HEADING, '', 'At most 1 row per wave.')

    expect(await readWaveLimit(ROOT)).toEqual({ ok: true, most: 1 })
  })

  it('should read no limit from a missing file', async () => {
    expect(await readWaveLimit(ROOT)).toEqual({ ok: true, most: null })
  })

  it.each([
    ['no section', ['# Launch', '', '## In every prompt', '', '- Be brief.']],
    ['an empty section', [HEADING, '', '## In every prompt']],
  ])('should read no limit from %s', async (_, text) => {
    await writeLaunch(...text)

    expect(await readWaveLimit(ROOT)).toEqual({ ok: true, most: null })
  })

  it.each([
    ['a list item', '- At most 5 rows per wave.'],
    ['a limit of zero', 'At most 0 rows per wave.'],
    ['a number in words', 'At most five rows per wave.'],
    ['other prose', 'Waves of five, please.'],
    ['a heading inside the section', '### Size'],
  ])('should refuse %s and name its line', async (_, line) => {
    await writeLaunch(HEADING, '', line)

    const outcome = await readWaveLimit(ROOT)

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
    expect(outcome).toHaveProperty(
      'message',
      expect.stringMatching(/^Line 3 of \.canon\/dispatch\/launch\.md /),
    )
  })

  it.each([
    ['a misspelled heading', '## Wave'],
    ['another section', '## Where each role runs'],
    ['no heading', 'Launch'],
  ])('should refuse a limit under %s and name its line', async (_, above) => {
    await writeLaunch(above, '', 'At most 2 rows per wave.')

    const outcome = await readWaveLimit(ROOT)

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
    expect(outcome).toHaveProperty('message', expect.stringMatching(/^Line 3 /))
  })

  it('should refuse a second limit rather than pick one', async () => {
    await writeLaunch(
      HEADING,
      '',
      'At most 5 rows per wave.',
      'At most 7 rows per wave.',
    )

    const outcome = await readWaveLimit(ROOT)

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
    expect(outcome).toHaveProperty('message', expect.stringMatching(/^Line 4 /))
  })
})
