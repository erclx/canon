import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'
import { type FileOptions, fileNewTask } from '@/tasks/file'
import { taskFromPlan } from '@/tasks/from-plan'

const BUSY_TIMEOUT_MS = 15_000
const DATE = '2026-12-31'

const DRAFT: FileOptions = {
  title: 'Sort the rows',
  problem: 'The board lists rows in file order. A reader sorts them by hand.',
  outcomes: ['The rows sort by wave'],
  issue: '12',
}

let ROOT: string

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-file-task-'))
  mkdirSync(tasksDir(ROOT), { recursive: true })
  await writeFile(
    join(tasksDir(ROOT), 'index.md'),
    '---\ntitle: Tasks\nsubtitle: One file per task\n---\n',
  )
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

const readBoardFile = (name: string): Promise<string> =>
  readFile(join(tasksDir(ROOT), name), 'utf8')

/** Leaves one row under Needs a plan, so a second has to state its rank. */
async function seedSibling(): Promise<void> {
  await writeFile(
    join(tasksDir(ROOT), 'v01.0-first.md'),
    '---\ntitle: First\ndescription: First\n---\n\n# v01.0: First\n',
  )
  await writeFile(
    join(tasksDir(ROOT), 'priority.md'),
    '---\ntitle: Priority\ndescription: Order\n---\n\n# Priority\n\n## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n| [v01.0: First](v01.0-first.md) | Not planned |\n',
  )
}

/** Sorted, since a folder listing comes back in whatever order the disk keeps. */
const boardFiles = (): string[] => readdirSync(tasksDir(ROOT)).sort()

const claimedLabels = (): string[] => {
  try {
    return readdirSync(recordDir(ROOT, 'ordinal-locks'))
  } catch {
    return []
  }
}

describe('fileNewTask', () => {
  it('should write the task, place it last, and list it in the index', async () => {
    await seedSibling()

    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, group: 'needs-a-plan', waiting: 'Follows v01.0' },
      DATE,
    )

    expect(outcome).toEqual({
      ok: true,
      stem: 'v01.1-sort-the-rows',
      path: join(tasksDir(ROOT), 'v01.1-sort-the-rows.md'),
      outcomes: ['Outcome: The rows sort by wave'],
      group: 'Needs a plan',
      position: 2,
      indexed: true,
      line: 'The board lists rows in file order.',
    })
    expect(await readBoardFile('v01.1-sort-the-rows.md')).toBe(
      [
        '---',
        "title: 'v01.1: Sort the rows'",
        "description: 'The board lists rows in file order.'",
        '---',
        '',
        '# v01.1: Sort the rows',
        '',
        'Issue: #12',
        '',
        DRAFT.problem,
        '',
        '## Outcomes',
        '',
        '- [ ] Outcome: The rows sort by wave',
        '',
      ].join('\n'),
    )
    expect(await readBoardFile('priority.md')).toContain(
      '| [v01.1: Sort the rows](v01.1-sort-the-rows.md) | Follows v01.0 |',
    )
    expect(await readBoardFile('index.md')).toContain('v01.1-sort-the-rows.md')
  })

  it('should park a backlog task in the backlog folder', async () => {
    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, group: 'backlog' },
      DATE,
    )

    expect(outcome).toMatchObject({
      ok: true,
      path: join(tasksDir(ROOT), 'backlog', 'v01.0-sort-the-rows.md'),
      group: 'backlog',
      position: null,
      indexed: true,
    })
    expect(await readBoardFile('backlog/index.md')).toContain(
      'v01.0-sort-the-rows.md',
    )
  })

  it('should file with no row and name the placing command without a group', async () => {
    const outcome = await fileNewTask(ROOT, DRAFT, DATE)

    expect(outcome).toMatchObject({
      group: null,
      position: null,
      next: "canon tasks place v01.0-sort-the-rows --group needs-a-plan --waiting 'Not planned yet. Closes the group'",
    })
    expect(boardFiles()).not.toContain('priority.md')
  })

  it('should return the faults in the line it files', async () => {
    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, problem: 'The a.ts and b.ts files disagree. More.' },
      DATE,
    )

    expect(outcome).toMatchObject({
      line: 'The a.ts and b.ts files disagree.',
      lineFaults: ['file-names'],
    })
  })

  it("should record the operator's words as a finding", async () => {
    await fileNewTask(
      ROOT,
      { ...DRAFT, issue: undefined, origin: 'sort these for me' },
      DATE,
    )

    expect(await readBoardFile('v01.0-sort-the-rows.md')).toMatch(
      /# v01\.0: Sort the rows\n\nThe board[^\n]*\n\n## Outcomes\n[\s\S]*\n## Findings\n\n- \*\*operator, 2026-12-31:\*\* sort these for me\n$/,
    )
  })

  it('should let a later plan replace the title standing in as the outcome', async () => {
    const filed = await fileNewTask(ROOT, { ...DRAFT, outcomes: [] }, DATE)
    expect(filed).toMatchObject({ outcomes: ['Outcome: Sort the rows'] })
    mkdirSync(recordDir(ROOT, 'plans'))
    await writeFile(
      recordDir(ROOT, 'plans', 'feature-sort.md'),
      '# Feature: Sort\n\n## Outcomes\n\n- Rows sort\n',
    )
    const path = join(tasksDir(ROOT), 'v01.0-sort-the-rows.md')
    await writeFile(
      path,
      (await readFile(path, 'utf8')).replace(
        'Issue: #12',
        'Plan: [feature-sort](../plans/feature-sort.md)',
      ),
    )

    expect(await taskFromPlan(ROOT, 'sort')).toMatchObject({ action: 'filled' })
    expect(await readFile(path, 'utf8')).not.toContain('Outcome: Sort the rows')
  })

  it('should write checks after outcomes under their own prefix', async () => {
    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, checks: ['taste the page reads right'] },
      DATE,
    )

    expect(outcome).toMatchObject({
      outcomes: [
        'Outcome: The rows sort by wave',
        'Operator check: taste the page reads right',
      ],
    })
  })

  it('should keep the frontmatter readable with an apostrophe and a colon', async () => {
    await fileNewTask(
      ROOT,
      {
        ...DRAFT,
        slug: 'sort',
        title: "Sort: the board's rows",
        problem: "It's one thing: order. More.",
      },
      DATE,
    )

    const [, frontmatter] = (await readBoardFile('v01.0-sort.md')).split('---')
    expect(Bun.YAML.parse(frontmatter)).toEqual({
      title: "v01.0: Sort: the board's rows",
      description: "It's one thing: order.",
    })
  })

  it.each<[string, Partial<FileOptions>, string]>([
    ['no origin', { issue: undefined }, 'no-origin'],
    ['an unknown intake', { intake: '9-gone' }, 'no-origin'],
    ['a blank title', { title: ' ' }, 'bad-input'],
    ['a title breaking a table cell', { title: 'a | b' }, 'bad-input'],
    ['a problem over two lines', { problem: 'a\nb' }, 'bad-input'],
    ['a problem the board reads', { problem: 'Issue: #4' }, 'bad-input'],
    ['an outcome over two lines', { outcomes: ['a\nb'] }, 'bad-input'],
    ['a slug with a path in it', { slug: '../x' }, 'bad-input'],
    ['a group needing a plan', { group: 'up-next' }, 'bad-input'],
    ['a row with no Waiting on', { group: 'needs-a-plan' }, 'bad-input'],
    [
      'a Waiting on for the backlog',
      { group: 'backlog', waiting: 'x' },
      'bad-input',
    ],
    ['a Waiting on with no group', { waiting: 'x' }, 'bad-input'],
    [
      'a row with no rank words',
      { group: 'needs-a-plan', waiting: 'the gate' },
      'unranked',
    ],
  ])('should refuse %s before claiming a label', async (_, change, reason) => {
    await seedSibling()
    const before = boardFiles()

    const outcome = await fileNewTask(ROOT, { ...DRAFT, ...change }, DATE)

    expect(outcome).toMatchObject({ ok: false, reason })
    expect(boardFiles()).toEqual(before)
    expect(claimedLabels()).toEqual([])
  })

  it(
    'should take the file back out when the board stays busy',
    async () => {
      await seedSibling()
      await writeFile(join(tasksDir(ROOT), 'priority.md.lock'), '')

      const outcome = await fileNewTask(
        ROOT,
        { ...DRAFT, group: 'needs-a-plan', waiting: 'Follows v01.0' },
        DATE,
      )

      expect(outcome).toMatchObject({ ok: false, reason: 'board-busy' })
      expect(boardFiles()).not.toContain('v01.1-sort-the-rows.md')
      const index = await readBoardFile('index.md')
      expect(index).toContain('v01.0-first.md')
      expect(index).not.toContain('v01.1')
    },
    BUSY_TIMEOUT_MS,
  )

  it('should take the file back out when the backlog cannot be written', async () => {
    const backlog = join(tasksDir(ROOT), 'backlog')
    mkdirSync(backlog)
    chmodSync(backlog, 0o500)

    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, group: 'backlog' },
      DATE,
    )
    chmodSync(backlog, 0o700)

    expect(outcome).toMatchObject({ ok: false, reason: 'write-failed' })
    expect(boardFiles()).toEqual(['backlog', 'index.md'])
    expect(readdirSync(backlog)).toEqual([])
  })

  it('should leave no file or row when the write fails after the row lands', async () => {
    await seedSibling()
    // A folder at the old backlog list's path fails the last step of a placement.
    mkdirSync(join(tasksDir(ROOT), 'backlog.md'))
    const before = boardFiles()

    const outcome = await fileNewTask(
      ROOT,
      { ...DRAFT, group: 'needs-a-plan', waiting: 'Follows v01.0' },
      DATE,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'write-failed' })
    expect(boardFiles()).toEqual(before)
    expect(await readBoardFile('priority.md')).not.toContain('sort-the-rows')
  })

  it('should leave no file when the task list cannot be written', async () => {
    const index = join(tasksDir(ROOT), 'index.md')
    chmodSync(index, 0o400)

    const outcome = await fileNewTask(ROOT, DRAFT, DATE)
    chmodSync(index, 0o600)

    expect(outcome).toMatchObject({ ok: false, reason: 'write-failed' })
    expect(boardFiles()).toEqual(['index.md'])
  })

  it('should refuse a project with no board', async () => {
    rmSync(tasksDir(ROOT), { recursive: true })

    expect(await fileNewTask(ROOT, DRAFT, DATE)).toMatchObject({
      ok: false,
      reason: 'no-board',
    })
  })
})
