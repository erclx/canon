import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'
import { type FromPlanFiled, taskFromPlan } from '@/tasks/from-plan'

let ROOT: string

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-from-plan-'))
  mkdirSync(tasksDir(ROOT), { recursive: true })
  mkdirSync(recordDir(ROOT, 'plans'), { recursive: true })
  await writeFile(
    join(tasksDir(ROOT), 'index.md'),
    '---\ntitle: Tasks\nsubtitle: One file per task\n---\n\n# Tasks\n\nOne file per task\n',
  )
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

const OUTCOMES = [
  '## Outcomes',
  '',
  "- The board's rows sort by wave,",
  '  oldest first',
  '- Operator check: the board reads right after a merge',
]

async function seedPlan(
  slug: string,
  outcomes: readonly string[] = OUTCOMES,
): Promise<void> {
  const text = [
    "# Feature: Sort the board's rows",
    '',
    'The board lists rows in file order. A reader has to sort them by hand.',
    '',
    'Approved: operator, 2026-12-27, in planner (abc)',
    '',
    '## Summary',
    '',
    '- Goal: sort',
    '',
    ...outcomes,
    '',
    '## Risks',
    '',
    '- Not an outcome',
    '',
  ].join('\n')
  await writeFile(recordDir(ROOT, 'plans', `feature-${slug}.md`), text)
}

async function seedTask(
  stem: string,
  plan: string,
  outcomes: readonly string[],
): Promise<void> {
  const text = [
    '---',
    "title: 'v03.1: Sort the board'",
    'description: Sort it',
    '---',
    '',
    '# v03.1: Sort the board',
    '',
    `Plan: [feature-${plan}](../plans/feature-${plan}.md)`,
    '',
    '## Outcomes',
    '',
    ...outcomes,
    '',
  ].join('\n')
  await writeFile(join(tasksDir(ROOT), `${stem}.md`), text)
}

const readTask = (stem: string): Promise<string> =>
  readFile(join(tasksDir(ROOT), `${stem}.md`), 'utf8')

async function filed(
  slug: string,
  options: Parameters<typeof taskFromPlan>[2] = {},
): Promise<FromPlanFiled> {
  const outcome = await taskFromPlan(ROOT, slug, options)
  if (!outcome.ok) throw new Error(`${outcome.reason}: ${outcome.message}`)
  return outcome
}

describe('taskFromPlan filing a new task', () => {
  it('should replace a stand-in title that sits beside operator checks', async () => {
    await seedPlan('sort')
    await seedTask('v03.1-sort', 'sort', [
      '- [ ] Outcome: Sort the board',
      '- [ ] Operator check: taste it reads well',
    ])

    const outcome = await taskFromPlan(ROOT, 'sort')

    expect(outcome).toMatchObject({ ok: true, action: 'filled' })
    expect(outcome).not.toHaveProperty('line')
    const text = await readTask('v03.1-sort')
    expect(text).not.toContain('Outcome: Sort the board')
    expect(text).toContain(
      "- [ ] Outcome: The board's rows sort by wave, oldest first\n- [ ] Operator check: taste it reads well\n",
    )
  })

  it('should write the whole task file from the plan', async () => {
    await seedPlan('board-sort')
    mkdirSync(recordDir(ROOT, 'intake', '310-triage'), { recursive: true })
    mkdirSync(recordDir(ROOT, 'groundwork', '12-board'), { recursive: true })

    const outcome = await filed('board-sort', {
      groundwork: '12-board',
      intake: '310-triage',
      issue: '12, #14',
    })

    expect(outcome).toMatchObject({
      action: 'filed',
      stem: 'v01.0-board-sort',
      line: 'The board lists rows in file order.',
      outcomes: [
        "Outcome: The board's rows sort by wave, oldest first",
        'Operator check: the board reads right after a merge',
      ],
    })
    expect(await readTask('v01.0-board-sort')).toBe(
      [
        '---',
        "title: 'v01.0: Sort the board''s rows'",
        "description: 'The board lists rows in file order.'",
        '---',
        '',
        "# v01.0: Sort the board's rows",
        '',
        'Plan: [feature-board-sort](../plans/feature-board-sort.md)',
        'Groundwork: [12-board](../groundwork/12-board/)',
        'Intake: [310-triage](../intake/310-triage/)',
        'Issue: #12, #14',
        '',
        'The board lists rows in file order. A reader has to sort them by hand.',
        '',
        '## Outcomes',
        '',
        "- [ ] Outcome: The board's rows sort by wave, oldest first",
        '- [ ] Operator check: the board reads right after a merge',
        '',
      ].join('\n'),
    )
  })

  it('should list the new task in the board index', async () => {
    await seedPlan('board-sort')

    await filed('board-sort')

    const index = await readFile(join(tasksDir(ROOT), 'index.md'), 'utf8')
    expect(index).toContain('v01.0-board-sort.md')
  })

  it('should carry only the plan as an origin when none is passed', async () => {
    await seedPlan('board-sort')

    await filed('board-sort')

    expect(await readTask('v01.0-board-sort')).not.toMatch(
      /^(Issue|Intake|Groundwork):/m,
    )
  })

  it('should take the title a caller passes over the one in the plan', async () => {
    await seedPlan('board-sort')

    await filed('board-sort', { title: 'Rows arrive sorted' })

    expect(await readTask('v01.0-board-sort')).toContain(
      '# v01.0: Rows arrive sorted\n',
    )
  })

  it('should read outcomes grouped under H3s', async () => {
    await seedPlan('board-sort', [
      '## Outcomes',
      '',
      '### Reading',
      '',
      'What a reader gets.',
      '',
      '- One',
      '',
      '### Writing',
      '',
      'What a writer gets.',
      '',
      '- Outcome: Two',
    ])

    const { outcomes } = await filed('board-sort')

    expect(outcomes).toEqual(['Outcome: One', 'Outcome: Two'])
  })

  it('should give two plans filed at once two labels', async () => {
    await seedPlan('board-sort')
    await seedPlan('board-print')

    const both = await Promise.all([filed('board-sort'), filed('board-print')])

    expect(both.map((one) => one.stem.split('-')[0]).sort()).toEqual([
      'v01.0',
      'v01.1',
    ])
  })
})

describe('taskFromPlan on a plan a task already links', () => {
  it('should put the outcomes in place of the one the row was filed with', async () => {
    await seedPlan('board-sort')
    await seedTask('v03.1-board', 'board-sort', [
      '- [ ] Outcome: Sort the board',
    ])

    const outcome = await filed('board-sort')

    expect(outcome).toMatchObject({ action: 'filled', stem: 'v03.1-board' })
    expect(await readTask('v03.1-board')).toContain(
      [
        "- [ ] Outcome: The board's rows sort by wave, oldest first",
        '- [ ] Operator check: the board reads right after a merge',
        '',
      ].join('\n'),
    )
    expect(await readTask('v03.1-board')).not.toContain('Sort the board\n- [')
  })

  it('should add the outcomes to a task holding none', async () => {
    await seedPlan('board-sort')
    await seedTask('v03.1-board', 'board-sort', [])

    const outcome = await filed('board-sort')

    expect(outcome).toMatchObject({ action: 'filled', stem: 'v03.1-board' })
    expect(await readTask('v03.1-board')).toContain(
      "- [ ] Outcome: The board's rows sort by wave, oldest first\n- [ ] Operator check: ",
    )
  })

  it('should leave the task unchanged on a second run', async () => {
    await seedPlan('board-sort')
    const first = await filed('board-sort')
    const before = await readTask(first.stem)

    const second = await filed('board-sort')

    expect(second).toMatchObject({ action: 'unchanged', stem: first.stem })
    expect(await readTask(first.stem)).toBe(before)
  })

  it.each([
    ['several outcomes', ['- [ ] Outcome: A', '- [ ] Outcome: B']],
    ['a ticked outcome', ['- [x] Outcome: Sort the board']],
    ['one open outcome worded by hand', ['- [ ] Outcome: Rows never jump']],
    ['an operator check alone', ['- [ ] Operator check: Look at it']],
  ])('should refuse a task holding %s of its own', async (_, outcomes) => {
    await seedPlan('board-sort')
    await seedTask('v03.1-board', 'board-sort', outcomes)
    const before = await readTask('v03.1-board')

    const outcome = await taskFromPlan(ROOT, 'board-sort')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'already-filed',
      detail: ['v03.1-board'],
    })
    expect(await readTask('v03.1-board')).toBe(before)
  })
})

describe('taskFromPlan refusals', () => {
  it.each([
    ['no section', []],
    ['an empty section', ['## Outcomes', '', 'None identified.']],
    [
      'operator checks alone',
      ['## Outcomes', '', '- Operator check: Look at it'],
    ],
  ])('should refuse a plan carrying %s', async (_, outcomes) => {
    await seedPlan('board-sort', outcomes)

    const outcome = await taskFromPlan(ROOT, 'board-sort')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-outcomes' })
  })

  it.each([
    ['a missing intake folder', { intake: '99-none' }, 'no-origin'],
    ['a missing groundwork folder', { groundwork: '99-none' }, 'no-origin'],
    ['an issue that is no number', { issue: 'abc' }, 'bad-input'],
    ['a title over two lines', { title: 'a\nb' }, 'bad-input'],
  ])('should refuse %s before claiming a label', async (_, options, reason) => {
    await seedPlan('board-sort')

    const refused = await taskFromPlan(ROOT, 'board-sort', options)
    const next = await filed('board-sort')

    expect(refused).toMatchObject({ ok: false, reason })
    expect(next.stem).toBe('v01.0-board-sort')
  })

  it('should refuse a plan that is not there', async () => {
    const outcome = await taskFromPlan(ROOT, 'nothing')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
  })

  it('should refuse a project with no board', async () => {
    await seedPlan('board-sort')
    rmSync(tasksDir(ROOT), { recursive: true })

    const outcome = await taskFromPlan(ROOT, 'board-sort')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-board' })
  })
})
