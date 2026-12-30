import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchPath, listSavedLines } from '@/dispatch/lines'

let ROOT: string

const HEADING = '## In every prompt'

const writeLaunch = (...lines: string[]): Promise<void> =>
  writeFile(launchPath(ROOT), `${lines.join('\n')}\n`, 'utf8')

const linesFor = async (role: string): Promise<readonly string[]> => {
  const outcome = await listSavedLines(ROOT, role)
  if (!outcome.ok) throw new Error(outcome.message)

  return outcome.lines
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-lines-'))
  mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('listSavedLines', () => {
  const ROLE_LINES = [
    '# Launch',
    '',
    '## Where each role runs',
    '',
    '- **Builders:** by hand',
    '- **Planner:** by hand',
    '',
    HEADING,
    '',
    '- Send a refused command to the controller.',
    '- **Builders:** Do not wait on the macOS tests.',
    '- **Planner:** Ask before a groundwork track.',
    '- **Code reviewer:** Name the file and line.',
    '- **UI reviewer:** Check the narrow width first.',
    '- **Judge:** Open every frame at both widths.',
    '- **Review fixer:** Fix the blocking findings first.',
  ]

  it.each([
    ['worker', 'Do not wait on the macOS tests.'],
    ['planner', 'Ask before a groundwork track.'],
    ['reviewer', 'Name the file and line.'],
    ['ui-reviewer', 'Check the narrow width first.'],
    ['judge', 'Open every frame at both widths.'],
    ['fixer', 'Fix the blocking findings first.'],
  ])(
    'should give a %s the shared line and its own without the role name',
    async (role, own) => {
      await writeLaunch(...ROLE_LINES)

      expect(await linesFor(role)).toEqual([
        'Send a refused command to the controller.',
        own,
      ])
    },
  )

  it.each([
    ['a colon outside the bold', '- **Builders**: Skip billed runs.'],
    ['no bold', '- Builders: Skip billed runs.'],
    ['another case', '- **builders:** Skip billed runs.'],
    ['a star bullet', '* **Builders:** Skip billed runs.'],
    ['a numbered item', '1. **Builders:** Skip billed runs.'],
  ])('should read a role name written with %s', async (_, item) => {
    await writeLaunch(HEADING, '', item)

    expect(await linesFor('worker')).toEqual(['Skip billed runs.'])
    expect(await linesFor('planner')).toEqual([])
  })

  it('should send a name that is no role to every role as written', async () => {
    await writeLaunch(HEADING, '', '- **Note:** text')

    expect(await linesFor('worker')).toEqual(['**Note:** text'])
    expect(await linesFor('ui-reviewer')).toEqual(['**Note:** text'])
  })

  it('should give a line saved twice for one role once', async () => {
    await writeLaunch(HEADING, '', '- Be brief.', '- **Builders:** Be brief.')

    expect(await linesFor('worker')).toEqual(['Be brief.'])
  })

  it('should stop reading at the next heading', async () => {
    await writeLaunch(HEADING, '', '- Be brief.', '', '## Notes', '', 'Prose.')

    expect(await linesFor('worker')).toEqual(['Be brief.'])
  })

  it('should read past a saved wave limit on either side of the list', async () => {
    const limit = ['## Waves', '', 'At most 5 rows per wave.', '']
    await writeLaunch(...limit, HEADING, '', '- Be brief.', '', ...limit)

    expect(await linesFor('worker')).toEqual(['Be brief.'])
  })

  it.each([
    ['a shallower heading level', '# In every prompt'],
    ['a deeper heading level', '### in every prompt'],
    ['a trailing colon', '## In every prompt:'],
    ['closing marks', '## In every prompt ##'],
    ['no space after the marks', '##In every prompt'],
  ])('should find the list under %s', async (_, heading) => {
    await writeLaunch(heading, '', '- Be brief.')

    expect(await linesFor('worker')).toEqual(['Be brief.'])
  })

  it('should read no lines from a missing file', async () => {
    expect(await listSavedLines(ROOT, 'worker')).toEqual({
      ok: true,
      path: '.canon/dispatch/launch.md',
      role: 'worker',
      lines: [],
    })
  })

  it.each([
    ['the older shape', ['# Launch', '', 'Builders: by hand']],
    [
      'a role line naming a model',
      ['- **Builders:** by hand, opus at high on a heavy plan'],
    ],
    ['an empty list', ['# Launch', '', HEADING, '']],
    ['a bare bullet', [HEADING, '', '-']],
  ])('should read no lines from %s', async (_, text) => {
    await writeLaunch(...text)

    expect(await linesFor('worker')).toEqual([])
  })

  it.each([
    ['a paragraph', 'Be brief.'],
    ['a wrapped item', '  and kind.'],
    ['a nested item', '  - Be kind.'],
    ['an item holding a fence', '- Run ```this```'],
    ['a role name with no text', '- **Builders:**'],
    ['a heading inside the list', '### Builders'],
  ])('should refuse %s and name its line', async (_, line) => {
    await writeLaunch(HEADING, '', '- First.', line)

    const outcome = await listSavedLines(ROOT, 'planner')

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
    expect(outcome).toHaveProperty(
      'message',
      expect.stringMatching(/^Line 4 of \.canon\/dispatch\/launch\.md /),
    )
  })

  it.each([
    ['a misspelled heading', ['## In evry prompt', '- Be brief.']],
    ['no heading', ['Launch', '- Be brief.']],
    ['the routes heading', ['## Where each role runs', '- Be brief.']],
    ['a bold label', ['**In every prompt**', '  - Be brief.']],
    ['a role name', ['## In evry prompt', '- **Builders:** Be brief.']],
  ])('should refuse a wish listed under %s', async (_, text) => {
    await writeLaunch(...text)

    const outcome = await listSavedLines(ROOT, 'worker')

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
    expect(outcome).toHaveProperty('message', expect.stringMatching(/^Line 2 /))
  })

  it('should refuse a role canon does not queue', async () => {
    const outcome = await listSavedLines(ROOT, 'builder')

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})
