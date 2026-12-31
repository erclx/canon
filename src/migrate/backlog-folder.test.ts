import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyBacklogFolder, planBacklogFolder } from '@/migrate/backlog-folder'
import { listTasks } from '@/tasks/list'
import { validateBoard } from '@/tasks/validate'

const TODAY = '2026-12-31'

let ROOT: string
let TASKS: string

const tasks = (name: string): string => join(TASKS, name)

function seed(name: string, text: string): void {
  mkdirSync(dirname(tasks(name)), { recursive: true })
  writeFileSync(tasks(name), text)
}

function seedTask(stem: string, body = ''): void {
  seed(
    `${stem}.md`,
    `---\ntitle: '${stem}'\ndescription: One line\n---\n\n# ${stem}\n\n${body}## Outcomes\n\n- [ ] it ships\n`,
  )
}

function seedBacklog(...lines: readonly string[]): void {
  seed(
    'backlog.md',
    [
      '---',
      'title: Backlog',
      'description: What nobody schedules',
      '---',
      '',
      '# Backlog',
      '',
      'Unordered. Nothing here is scheduled.',
      '',
      ...lines,
      '',
    ].join('\n'),
  )
}

const migrate = (today = TODAY) => applyBacklogFolder(ROOT, { today })

const parkedText = (stem: string): Promise<string> =>
  readFile(tasks(`backlog/${stem}.md`), 'utf8')

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-backlog-folder-'))
  TASKS = join(ROOT, '.canon', 'tasks')
  mkdirSync(TASKS, { recursive: true })
  seed('index.md', '---\ntitle: Tasks\nsubtitle: The board\n---\n')
  seed(
    'priority.md',
    '---\ntitle: Priority\ndescription: Order\n---\n\n# Priority\n\n## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n',
  )
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('planBacklogFolder', () => {
  it('should have nothing to do on a board with no backlog.md', async () => {
    expect(await planBacklogFolder(ROOT)).toEqual({
      pending: false,
      moves: [],
      refusals: [],
    })
  })

  it('should write nothing', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md)')
    const before = await readdir(TASKS)

    const plan = await planBacklogFolder(ROOT)

    expect(plan.moves).toEqual([{ stem: 'v1.0-one', note: undefined }])
    expect(await readdir(TASKS)).toEqual(before)
  })

  it.each([
    ['a line naming no file', '- [v9.9](v9.9-gone.md)', 'v9.9-gone'],
    ['a line with no link', '- Something to do one day', 'Something to do'],
    ['prose no task owns', 'Ask Sam before starting these.', 'Ask Sam'],
    [
      'words added after the intro',
      'Unordered. Ask Sam before starting these.',
      'Ask Sam',
    ],
    [
      'words added after the whole intro',
      'Unordered. Nothing here is scheduled. Ask Sam first.',
      'Ask Sam',
    ],
    ['a heading of its own', '# Ask Sam before starting these', 'Ask Sam'],
  ])('should refuse %s and name it', async (_, line, named) => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md)', line)

    const { refusals } = await planBacklogFolder(ROOT)

    expect(refusals).toHaveLength(1)
    expect(refusals[0].line).toContain(named)
  })

  it.each([
    'Unordered.',
    'Unordered. Nothing here is scheduled.',
    'Unordered. Nothing here is scheduled, and a task rises to `priority.md` when it becomes near-term.',
  ])('should take the intro canon wrote as its own: %s', async (intro) => {
    seedTask('v1.0-one')
    seed('backlog.md', `# Backlog\n\n${intro}\n\n- [v1.0](v1.0-one.md)\n`)

    expect(await planBacklogFolder(ROOT)).toMatchObject({
      moves: [{ stem: 'v1.0-one', note: undefined }],
      refusals: [],
    })
  })

  it('should refuse a task that also holds a row on the board', async () => {
    seedTask('v1.0-one')
    seed(
      'priority.md',
      '## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n| [v1.0](v1.0-one.md) | The gate |\n',
    )
    seedBacklog('- [v1.0](v1.0-one.md)')

    const { refusals } = await planBacklogFolder(ROOT)

    expect(refusals[0].message).toContain('canon tasks place v1.0-one')
  })
})

describe('applyBacklogFolder', () => {
  it('should leave a board every reader takes as parked and clean', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog('- [v1.0](v1.0-one.md)', '- [v1.1](v1.1-two.md)')

    expect(await migrate()).toMatchObject({ ok: true, moved: 2 })

    expect(existsSync(tasks('backlog.md'))).toBe(false)
    expect(await listTasks(ROOT)).toMatchObject({
      tasks: [
        { stem: 'v1.0-one', readiness: 'backlog' },
        { stem: 'v1.1-two', readiness: 'backlog' },
      ],
    })
    expect(await validateBoard(ROOT)).toMatchObject({
      backlog: 2,
      findings: [],
      unplaced: [],
    })
    const index = await readFile(tasks('backlog/index.md'), 'utf8')
    expect(index).toContain('(v1.0-one.md)')
    expect(index).toContain('(v1.1-two.md)')
  })

  it('should keep the note a line carries under Findings, links fixed', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog(
      '- [v1.0](v1.0-one.md): backlogged 2026-09-13. Rises after [two](v1.1-two.md)',
      '  and before the demo.',
      '- [v1.1](v1.1-two.md)',
    )

    await migrate()

    expect(await readFile(tasks('backlog/v1.0-one.md'), 'utf8')).toMatch(
      /\n## Findings\n\n- \*\*Backlog note, 2026-12-31:\*\* backlogged 2026-09-13\. Rises after \[two\]\(v1\.1-two\.md\) and before the demo\.\n$/,
    )
    expect(await readFile(tasks('backlog/v1.1-two.md'), 'utf8')).not.toContain(
      '## Findings',
    )
  })

  it('should point a note at a task the list parked before it', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog(
      '- [v1.0](v1.0-one.md)',
      '- [v1.1](v1.1-two.md): after [one](v1.0-one.md)',
    )

    await migrate()

    expect(await parkedText('v1.1-two')).toContain('after [one](v1.0-one.md)')
  })

  it('should keep a note whose words the task already uses', async () => {
    seedTask('v1.0-one', 'Of low value today.\n\n')
    seedBacklog('- [v1.0](v1.0-one.md): low value')

    await migrate()

    expect(await readFile(tasks('backlog/v1.0-one.md'), 'utf8')).toContain(
      '- **Backlog note, 2026-12-31:** low value',
    )
  })

  it('should write a note past 200 characters as a paragraph', async () => {
    seedTask('v1.0-one')
    const note = 'a reason to wait '.repeat(15).trim()
    seedBacklog(`- [v1.0](v1.0-one.md): ${note}`)

    await migrate()

    expect(await readFile(tasks('backlog/v1.0-one.md'), 'utf8')).toContain(
      `\n\n**Backlog note, 2026-12-31:** ${note}\n`,
    )
  })

  it('should add the note after the findings a task already holds', async () => {
    seedTask('v1.0-one')
    await writeFile(
      tasks('v1.0-one.md'),
      '# v1.0\n\n## Findings\n\n- An older one.\n\n## Notes\n\nKept.\n',
    )
    seedBacklog('- [v1.0](v1.0-one.md), low value')

    await migrate()

    expect(await readFile(tasks('backlog/v1.0-one.md'), 'utf8')).toBe(
      '# v1.0\n\n## Findings\n\n- An older one.\n- **Backlog note, 2026-12-31:** low value\n\n## Notes\n\nKept.\n',
    )
  })

  it('should repoint a row waiting on a task it parks', async () => {
    seedTask('v1.0-one')
    seedTask('v2.0-row')
    seed(
      'priority.md',
      '## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n| [v2.0](v2.0-row.md) | After [v1.0](v1.0-one.md) |\n',
    )
    seedBacklog('- [v1.0](v1.0-one.md)')

    await migrate()

    const board = await readFile(tasks('priority.md'), 'utf8')
    expect(board).toContain('| [v2.0](v2.0-row.md) |')
    expect(board).toContain('After [v1.0](backlog/v1.0-one.md)')
  })

  it('should move nothing when any line is refused', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md)', '- [v9.9](v9.9-gone.md)')

    expect(await migrate()).toMatchObject({ ok: false })

    expect(existsSync(tasks('v1.0-one.md'))).toBe(true)
    expect(existsSync(tasks('backlog'))).toBe(false)
    expect(existsSync(tasks('backlog.md'))).toBe(true)
  })

  it('should delete an empty list and create no folder', async () => {
    seedBacklog()

    expect(await migrate()).toMatchObject({ ok: true, moved: 0 })

    expect(existsSync(tasks('backlog.md'))).toBe(false)
    expect(existsSync(tasks('backlog'))).toBe(false)
  })

  it('should have nothing left to do on a second run', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md): later')
    await migrate()

    expect(await planBacklogFolder(ROOT)).toMatchObject({ pending: false })
  })
})

describe('a list that changes under the move', () => {
  const lock = () => tasks('priority.md.lock')

  /** Starts a run that waits on a held lock, given long enough to read the list too early. */
  async function startWaiting() {
    writeFileSync(lock(), '')
    const run = migrate()
    await new Promise((settle) => setTimeout(settle, 60))
    return { run }
  }

  it('should park what the list holds once the lock is free', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog('- [v1.0](v1.0-one.md)')
    const { run } = await startWaiting()

    seedBacklog('- [v1.1](v1.1-two.md): the new note')
    rmSync(lock())

    expect(await run).toMatchObject({ ok: true, moved: 1 })
    expect(existsSync(tasks('v1.0-one.md'))).toBe(true)
    expect(await parkedText('v1.1-two')).toContain('the new note')
  })

  it('should refuse a line added while it waited and move nothing', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md)')
    const { run } = await startWaiting()

    seedBacklog('- [v1.0](v1.0-one.md)', 'Ask Sam first.')
    rmSync(lock())

    expect(await run).toMatchObject({
      ok: false,
      plan: { refusals: [{ line: 'Ask Sam first.' }] },
    })
    expect(existsSync(tasks('v1.0-one.md'))).toBe(true)
    expect(await readFile(tasks('backlog.md'), 'utf8')).toContain('Ask Sam')
  })

  it('should keep a list edited by hand while its tasks moved', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog('- [v1.0](v1.0-one.md)')
    const beforeDelete = async () =>
      seedBacklog(
        '- [v1.0](v1.0-one.md)',
        '- [v1.1](v1.1-two.md): the new note',
      )

    expect(
      await applyBacklogFolder(ROOT, { today: TODAY, beforeDelete }),
    ).toMatchObject({ ok: false })
    expect(await migrate()).toMatchObject({ ok: true, moved: 1 })

    expect(await parkedText('v1.1-two')).toContain('the new note')
  })
})

describe('a run that stopped partway', () => {
  const LINES = [
    '- [v1.0](v1.0-one.md): after [two](v1.1-two.md)',
    '- [v1.1](v1.1-two.md): the second note',
  ]

  const notesIn = async (stem: string): Promise<number> =>
    (await readFile(tasks(`backlog/${stem}.md`), 'utf8')).split('Backlog note')
      .length - 1

  it('should finish with one note each when the list outlived the files', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog(...LINES)
    const list = await readFile(tasks('backlog.md'), 'utf8')
    await migrate()
    await writeFile(tasks('backlog.md'), list)

    expect(await migrate('2027-01-02')).toMatchObject({ ok: true, moved: 0 })

    expect(await notesIn('v1.0-one')).toBe(1)
    expect(await notesIn('v1.1-two')).toBe(1)
    expect(existsSync(tasks('backlog.md'))).toBe(false)
  })

  it('should finish a later day when one task was left in both folders', async () => {
    seedTask('v1.0-one')
    seedTask('v1.1-two')
    seedBacklog(...LINES)
    const list = await readFile(tasks('backlog.md'), 'utf8')
    const loose = await readFile(tasks('v1.1-two.md'), 'utf8')
    await migrate()
    await writeFile(tasks('backlog.md'), list)
    await writeFile(tasks('v1.1-two.md'), loose)

    expect(await migrate('2027-01-02')).toMatchObject({ ok: true })

    expect(existsSync(tasks('v1.1-two.md'))).toBe(false)
    expect(await notesIn('v1.1-two')).toBe(1)
  })

  it('should write the note of a task whose file was moved without it', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md): the note')
    mkdirSync(tasks('backlog'))
    await rename(tasks('v1.0-one.md'), tasks('backlog/v1.0-one.md'))

    await migrate()

    expect(await notesIn('v1.0-one')).toBe(1)
  })

  it('should list the task when the stop came before the indexes', async () => {
    seedTask('v1.0-one')
    seedBacklog('- [v1.0](v1.0-one.md)')
    mkdirSync(tasks('backlog'))
    await rename(tasks('v1.0-one.md'), tasks('backlog/v1.0-one.md'))

    await migrate()

    expect(await readFile(tasks('backlog/index.md'), 'utf8')).toContain(
      '(v1.0-one.md)',
    )
    expect(await readFile(tasks('index.md'), 'utf8')).toContain(
      '(backlog/index.md)',
    )
  })

  it('should drop a deleted list from the board index', async () => {
    seedBacklog()
    seed(
      'index.md',
      '---\ntitle: Tasks\nsubtitle: The board\n---\n\n- [Backlog](backlog.md): What nobody schedules\n',
    )
    rmSync(tasks('backlog.md'))

    await migrate()

    expect(await readFile(tasks('index.md'), 'utf8')).not.toContain(
      'backlog.md',
    )
  })
})
