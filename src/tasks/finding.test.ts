import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'
import { addFinding } from '@/tasks/finding'

const NOTE = { source: 'worker-app-sort', date: '2026-12-31' }
const LINE = '- **worker-app-sort, 2026-12-31:** The import is slow.'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-finding-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

async function seedTask(
  lines: readonly string[] = [],
  folder = '',
  stem = 'v3.1-sort-rows',
): Promise<string> {
  const path = join(recordDir(ROOT, 'tasks', folder), `${stem}.md`)
  mkdirSync(dirname(path), { recursive: true })
  mkdirSync(tasksDir(ROOT), { recursive: true })
  const text = ['# v3.1: Sort', '', '## Outcomes', '', '- [ ] It sorts', '']
  await writeFile(path, [...text, ...lines].join('\n'))
  return path
}

describe('addFinding', () => {
  it('should add the labeled line after the findings already there', async () => {
    const path = await seedTask([
      '## Findings',
      '',
      '- **planner, x:** One',
      '',
    ])

    const outcome = await addFinding(
      ROOT,
      'v3.1-sort-rows',
      'The import is slow.\n',
      NOTE,
    )

    expect(outcome).toEqual({
      ok: true,
      action: 'added',
      stem: 'v3.1-sort-rows',
      path,
      line: LINE,
    })
    expect(await readFile(path, 'utf8')).toContain(
      `## Findings\n\n- **planner, x:** One\n${LINE}\n`,
    )
  })

  it('should make the section at the end of a task with none', async () => {
    const path = await seedTask()

    await addFinding(ROOT, 'v3.1-sort-rows', 'The import is slow.', NOTE)

    expect(await readFile(path, 'utf8')).toMatch(
      new RegExp(`- \\[ \\] It sorts\\n\\n## Findings\\n\\n.*slow\\.\\n$`),
    )
  })

  it('should write nothing when the line is already there', async () => {
    const path = await seedTask()
    await addFinding(ROOT, 'v3.1-sort-rows', 'The import is slow.', NOTE)
    const before = await readFile(path, 'utf8')

    const again = await addFinding(
      ROOT,
      'v3.1-sort-rows',
      'The import is slow.',
      NOTE,
    )

    expect(again).toMatchObject({ ok: true, action: 'unchanged' })
    expect(await readFile(path, 'utf8')).toBe(before)
  })

  it.each(['backlog', 'archive', 'declined'])(
    'should reach a task in the %s folder',
    async (folder) => {
      const path = await seedTask([], folder)

      const outcome = await addFinding(
        ROOT,
        'v3.1-sort-rows',
        'The import is slow.',
        NOTE,
      )

      expect(outcome).toMatchObject({ ok: true, path })
      expect(await readFile(path, 'utf8')).toContain(LINE)
    },
  )

  it.each([
    ['text over several lines', 'One\nTwo', NOTE.source, 'bad-input'],
    ['blank text', ' \n', NOTE.source, 'bad-input'],
    ['a source holding the bold mark', 'One', 'a** b', 'bad-input'],
    ['no source', 'One', undefined, 'no-source'],
  ])('should refuse %s and write nothing', async (_, text, source, reason) => {
    const path = await seedTask()
    const before = await readFile(path, 'utf8')

    const outcome = await addFinding(ROOT, 'v3.1-sort-rows', text, {
      ...NOTE,
      source,
    })

    expect(outcome).toMatchObject({ ok: false, reason })
    expect(await readFile(path, 'utf8')).toBe(before)
  })

  it('should name the flag when no source is known', async () => {
    await seedTask()

    const outcome = await addFinding(ROOT, 'v3.1-sort-rows', 'One', {
      ...NOTE,
      source: undefined,
    })

    expect(outcome).toMatchObject({
      message: expect.stringContaining('--from') as string,
    })
  })

  it('should name the archived task a short name starts', async () => {
    await seedTask([], 'archive')

    const outcome = await addFinding(ROOT, 'v3.1', 'One', NOTE)

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'no-match',
      detail: ['v3.1-sort-rows'],
    })
  })

  it('should refuse a project with no board', async () => {
    const outcome = await addFinding(ROOT, 'v3.1-sort-rows', 'One', NOTE)

    expect(outcome).toMatchObject({ ok: false, reason: 'no-board' })
  })
})
