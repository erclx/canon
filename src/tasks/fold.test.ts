import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { declinedDir, readOutcomes, tasksDir } from '@/tasks/archive'
import { readIssues } from '@/tasks/closes'
import { moveToBacklog } from '@/tasks/board'
import { foldTask } from '@/tasks/fold'
import { backlogDir } from '@/tasks/locate'
import { validateBoard } from '@/tasks/validate'

const ROW = 'v02.0-row'
const LEAD = 'v01.0-lead'
const TODAY = '<YYYY-MM-DD>'
const PLAN = 'Plan: [feature-both](../plans/feature-both.md)'
const OTHER_PLAN = 'Plan: [feature-other](../plans/feature-other.md)'
const PLANNER = 'planner-a (11111111-1111-4111-8111-111111111111)'
const BUILDER = 'worker-b (22222222-2222-4222-8222-222222222222)'

let ROOT: string

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-tasks-fold-'))
  mkdirSync(tasksDir(ROOT), { recursive: true })
  mkdirSync(recordDir(ROOT, 'plans'), { recursive: true })
  await writeFile(
    join(tasksDir(ROOT), 'index.md'),
    '---\ntitle: Tasks\nsubtitle: One file per task\n---\n\n# Tasks\n\nOne file per task\n',
  )
  for (const [slug, path] of [
    ['both', 'src/both/a.ts'],
    ['other', 'src/other/b.ts'],
  ]) {
    await writeFile(
      recordDir(ROOT, 'plans', `feature-${slug}.md`),
      `# Feature: ${slug}\n\n## Files to touch\n\n- \`${path}\`: edited\n`,
    )
  }
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

interface TaskFixture {
  readonly origins?: readonly string[]
  readonly outcomes?: readonly string[]
  readonly findings?: readonly string[]
}

async function seedTask(
  stem: string,
  {
    origins = [],
    outcomes = [`- [ ] Outcome: ${stem} works`],
    findings,
  }: TaskFixture = {},
): Promise<void> {
  const lines = [
    '---',
    `title: '${stem}'`,
    'description: One line',
    '---',
    '',
    `# ${stem}`,
    '',
    ...(origins.length > 0 ? [...origins, ''] : []),
    `Why ${stem} exists.`,
    '',
    '## Outcomes',
    '',
    ...outcomes,
    ...(findings ? ['', '## Findings', '', ...findings] : []),
  ]
  await writeFile(join(tasksDir(ROOT), `${stem}.md`), `${lines.join('\n')}\n`)
}

interface BoardFixture {
  readonly flight?: readonly string[]
  readonly next?: Readonly<Record<string, string>>
  readonly unplanned?: Readonly<Record<string, string>>
}

async function seedBoard({
  flight = [],
  next = {},
  unplanned = {},
}: BoardFixture): Promise<void> {
  const lines = [
    '---',
    'title: Priority',
    'description: Order',
    '---',
    '',
    '# Priority',
    '',
    '## In flight',
    '',
    '| Task | Touches | Session |',
    '| ---- | ------- | ------- |',
    ...flight.map((stem) => `| [${stem}](${stem}.md) | 1 file | none |`),
    '',
    '## Up next',
    '',
    '| Task | Touches | Launch | Waiting on |',
    '| ---- | ------- | ------ | ---------- |',
    ...Object.entries(next).map(
      ([stem, waiting]) =>
        `| [${stem}](${stem}.md) | stale | worker, opus, high, background | ${waiting} |`,
    ),
    '',
    '## Needs a plan',
    '',
    '| Task | Waiting on |',
    '| ---- | ---------- |',
    ...Object.entries(unplanned).map(
      ([stem, waiting]) => `| [${stem}](${stem}.md) | ${waiting} |`,
    ),
  ]
  await writeFile(join(tasksDir(ROOT), 'priority.md'), `${lines.join('\n')}\n`)
}

const readTask = (stem: string): Promise<string> =>
  readFile(join(tasksDir(ROOT), `${stem}.md`), 'utf8')

const readOrdering = (): Promise<string> =>
  readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8')

const countOf = (text: string, part: string): number =>
  text.split(part).length - 1

const fold = () => foldTask(ROOT, ROW, LEAD, TODAY)

describe('foldTask outcomes', () => {
  it('should move each open outcome and keep an operator check as one', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, {
      outcomes: ['- [ ] Outcome: moves', '- [ ] Operator check: reads right'],
    })

    const result = await fold()

    expect(result).toMatchObject({
      ok: true,
      outcomes: ['Outcome: moves', 'Operator check: reads right'],
    })
    expect(readOutcomes(await readTask(LEAD))).toMatchObject({
      open: [`Outcome: ${LEAD} works`, 'Outcome: moves'],
      operator: ['Operator check: reads right'],
    })
  })

  it.each([
    ['open', '- [ ] Outcome: shared'],
    ['ticked', '- [x] Outcome: shared'],
  ])('should not add an outcome the lead already holds %s', async (_, held) => {
    await seedTask(LEAD, { outcomes: [held] })
    await seedTask(ROW, { outcomes: ['- [ ] Outcome: shared'] })

    const result = await fold()

    expect(result).toMatchObject({
      ok: true,
      outcomes: [],
      alreadyPresent: ['Outcome: shared'],
    })
    expect(countOf(await readTask(LEAD), 'Outcome: shared')).toBe(1)
  })

  it('should leave a struck outcome on the retired row', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, {
      outcomes: ['- [ ] ~~Outcome: dropped~~ no need', '- [ ] Outcome: moves'],
    })

    await fold()

    expect(await readTask(LEAD)).not.toContain('dropped')
    expect(
      await readFile(join(declinedDir(ROOT), `${ROW}.md`), 'utf8'),
    ).toContain('~~Outcome: dropped~~')
  })

  it('should copy a checkbox under Findings once, with its findings', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { findings: ['- [ ] Outcome: noted here'] })

    await fold()

    expect(countOf(await readTask(LEAD), 'Outcome: noted here')).toBe(1)
  })
})

describe('foldTask origin lines', () => {
  it.each([
    ['on both', ['Issue: #12'], ['Issue: #12'], [12]],
    [
      'on both with more on the row',
      ['Issue: #12'],
      ['Issue: #12, #14'],
      [12, 14],
    ],
    ['on the row alone', [], ['Issue: #12'], [12]],
    ['on the row alone beside a lead plan', [PLAN], ['Issue: #12'], [12]],
  ])('should list an issue %s once', async (_, lead, row, expected) => {
    await seedTask(LEAD, { origins: lead })
    await seedTask(ROW, { origins: row })

    await fold()

    const text = await readTask(LEAD)
    expect(readIssues(text)).toEqual(expected)
    expect(countOf(text, 'Issue:')).toBe(1)
    expect(countOf(text, '#12')).toBe(1)
  })

  it('should carry the plan link and leave the plan live', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [PLAN] })

    const result = await fold()

    expect(result).toMatchObject({ plans: ['../plans/feature-both.md'] })
    expect(await readTask(LEAD)).toContain(PLAN)
    expect(existsSync(recordDir(ROOT, 'plans', 'feature-both.md'))).toBe(true)
  })

  it('should leave a plan both rows link as it is', async () => {
    await seedTask(LEAD, { origins: [PLAN] })
    await seedTask(ROW, { origins: ['Plan: .canon/plans/feature-both.md'] })

    const result = await fold()

    expect(result).toMatchObject({ ok: true, plans: [] })
    expect(countOf(await readTask(LEAD), 'feature-both.md')).toBe(1)
  })

  it('should add recorded sessions and keep the lead builder last', async () => {
    await seedTask(LEAD, { origins: [`Sessions: ${BUILDER}`] })
    await seedTask(ROW, { origins: [`Sessions: ${PLANNER}, ${BUILDER}`] })

    await fold()

    expect(await readTask(LEAD)).toContain(`Sessions: ${PLANNER}, ${BUILDER}\n`)
  })

  it('should give a lead with no sessions the line', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [`Sessions: ${PLANNER}, ${BUILDER}`] })

    await fold()

    expect(await readTask(LEAD)).toContain(`Sessions: ${PLANNER}, ${BUILDER}\n`)
  })
})

describe('foldTask findings', () => {
  it('should add the section to a lead that has none', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { findings: ['- **a:** one', '- **b:** two'] })

    await fold()

    expect(await readTask(LEAD)).toContain(
      [
        '- [ ] Outcome: v02.0-row works',
        '',
        '## Findings',
        '',
        `- **Folded in, ${TODAY}:** [${ROW}](declined/${ROW}.md). Its findings follow.`,
        '- **a:** one',
        '- **b:** two',
        '',
      ].join('\n'),
    )
  })

  it('should keep headings below the line naming the row', async () => {
    await seedTask(LEAD, { findings: ['- **mine:** kept'] })
    await seedTask(ROW, {
      findings: ['### Cost', '', '- one', '', '### Fix', '', '- two'],
    })

    await fold()

    expect(await readTask(LEAD)).toContain(
      [
        '- **mine:** kept',
        `- **Folded in, ${TODAY}:** [${ROW}](declined/${ROW}.md). Its findings follow.`,
        '',
        '### Cost',
        '',
        '- one',
        '',
        '### Fix',
        '',
        '- two',
        '',
      ].join('\n'),
    )
  })
})

describe('foldTask retiring the row', () => {
  it('should decline the row with a reason naming the lead', async () => {
    await seedTask(LEAD)
    await seedTask(ROW)
    await seedBoard({ unplanned: { [LEAD]: 'A plan', [ROW]: 'A plan' } })

    await fold()

    expect(existsSync(join(tasksDir(ROOT), `${ROW}.md`))).toBe(false)
    expect(
      await readFile(join(declinedDir(ROOT), `${ROW}.md`), 'utf8'),
    ).toContain(`Declined: Folded into ${LEAD}, operator on `)
    expect(await readOrdering()).not.toContain(ROW)
  })

  it('should finish a move whose decline failed without copying twice', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, {
      origins: ['Issue: #12', `Sessions: ${PLANNER}`],
      findings: ['- **a:** one'],
    })
    await writeFile(declinedDir(ROOT), 'a file where the folder goes')
    await expect(fold()).rejects.toThrow()
    const halfway = await readTask(LEAD)
    rmSync(declinedDir(ROOT))

    const result = await foldTask(ROOT, ROW, LEAD, 'a later day')

    expect(result).toMatchObject({ ok: true, outcomes: [], findings: false })
    expect(await readTask(LEAD)).toBe(
      halfway.replace(`(${ROW}.md)`, `(declined/${ROW}.md)`),
    )
  })

  it('should add a finding filed on the row between two runs', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { findings: ['- **a:** one'] })
    await writeFile(declinedDir(ROOT), 'a file where the folder goes')
    await expect(fold()).rejects.toThrow()
    rmSync(declinedDir(ROOT))
    await seedTask(ROW, { findings: ['- **a:** one', '- **b:** two'] })

    await fold()

    const text = await readTask(LEAD)
    expect(countOf(text, '- **a:** one')).toBe(1)
    expect(countOf(text, '- **b:** two')).toBe(1)
  })
})

describe('foldTask board', () => {
  it('should refresh the files of a lead that stays under Up next', async () => {
    await seedTask(LEAD, { origins: [PLAN] })
    await seedTask(ROW, { origins: [PLAN] })
    await seedBoard({
      next: { [LEAD]: 'Nothing' },
      unplanned: { [ROW]: 'A plan' },
    })

    const result = await fold()

    expect(result).toMatchObject({ board: { moved: false, from: 'Up next' } })
    expect(await readOrdering()).toContain(
      '[1 file](../plans/feature-both.md) under `src/both/`',
    )
    expect((await validateBoard(ROOT)) as object).toMatchObject({
      ok: true,
      findings: [],
    })
  })

  it('should promote an unplanned lead that gains the plan', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [PLAN] })
    await seedBoard({
      next: { [ROW]: 'Nothing' },
      unplanned: { [LEAD]: 'A plan' },
    })

    const result = await fold()

    expect(result).toMatchObject({
      board: { moved: true, from: 'Needs a plan' },
    })
    const report = await validateBoard(ROOT)
    expect(
      report.ok && report.findings.filter(({ kind }) => kind === 'plan-parked'),
    ).toEqual([])
  })

  it('should name a row waiting on the folded one and keep its words', async () => {
    await seedTask(LEAD, { origins: [PLAN] })
    await seedTask(ROW, { origins: [PLAN] })
    await seedTask('v03.0-later', { origins: [OTHER_PLAN] })
    await seedBoard({
      next: {
        [LEAD]: 'Nothing',
        [ROW]: 'Nothing',
        'v03.0-later': 'After v02.0',
      },
    })

    const result = await fold()

    expect(result).toMatchObject({ waiting: ['v03.0-later'] })
    expect(await readOrdering()).toContain('| After v02.0 |')
  })
})

describe('foldTask what the row waited on', () => {
  it('should return the row cell the lead does not hold', async () => {
    await seedTask(LEAD)
    await seedTask(ROW)
    await seedTask('v03.0-first')
    await seedBoard({
      unplanned: { [LEAD]: 'A plan', [ROW]: 'After v03.0', 'v03.0-first': '-' },
    })

    expect(await fold()).toMatchObject({ waitedOn: 'After v03.0' })
  })

  it.each([
    ['the lead holds too', { [LEAD]: 'A plan', [ROW]: 'A plan' }],
    ['the row never had', { [LEAD]: 'A plan' }],
  ])('should return nothing for a cell %s', async (_, unplanned) => {
    await seedTask(LEAD)
    await seedTask(ROW)
    await seedBoard({ unplanned })

    expect(await fold()).toMatchObject({ ok: true, waitedOn: undefined })
  })

  it('should return a shared cell the lead loses on gaining the plan', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [PLAN] })
    await seedTask('v03.0-first')
    await seedBoard({
      next: { [ROW]: 'After v03.0' },
      unplanned: { [LEAD]: 'After v03.0', 'v03.0-first': 'A plan' },
    })

    expect(await fold()).toMatchObject({
      board: { moved: true },
      waitedOn: 'After v03.0',
    })
  })
})

describe('foldTask placing a lead with no row', () => {
  it.each([
    ['no plan', [], 'needs-a-plan', '. Closes the group'],
    ['a plan', [PLAN], 'up-next', ''],
  ])(
    'should name a place call for a lead with %s',
    async (_, origins, group, rank) => {
      await seedTask(LEAD, { origins })
      await seedTask(ROW, { origins })
      await seedBoard({ unplanned: { [ROW]: "The vendor's key" } })

      const result = await fold()

      expect(result).toMatchObject({
        board: {
          next: `canon tasks place ${LEAD} --group ${group} --waiting 'The vendor'\\''s key${rank}'`,
        },
      })
    },
  )

  it.each([
    [`${'a'.repeat(115)}`, 'Not planned yet. Closes the group'],
    ['After v03.0, second here', 'After v03.0, second here'],
    ['The key.', 'The key. Closes the group'],
  ])(
    'should fit a rank onto the cell "%s" it carries over',
    async (cell, waiting) => {
      await seedTask(LEAD)
      await seedTask(ROW)
      await seedBoard({ unplanned: { [ROW]: cell } })

      expect(await fold()).toMatchObject({
        board: {
          next: `canon tasks place ${LEAD} --group needs-a-plan --waiting '${waiting}'`,
        },
      })
    },
  )

  it('should name a place call the board accepts when the row had no cell', async () => {
    await seedTask(LEAD)
    await seedTask(ROW)

    expect(await fold()).toMatchObject({
      board: {
        next: `canon tasks place ${LEAD} --group needs-a-plan --waiting 'Not planned yet. Closes the group'`,
      },
    })
  })
})

describe('foldTask with a parked task', () => {
  const parked = (stem: string): string => join(backlogDir(ROOT), `${stem}.md`)

  it('should carry a parked row into a loose lead with its links fixed', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, {
      origins: [PLAN],
      findings: ['- See [both](../plans/feature-both.md).'],
    })
    await moveToBacklog(ROOT, ROW)

    const result = await fold()

    expect(result).toMatchObject({ ok: true, declined: { from: parked(ROW) } })
    const lead = await readTask(LEAD)
    expect(lead).toContain(PLAN)
    expect(lead).toContain('- See [both](../plans/feature-both.md).')
    expect(lead).toContain(`[${ROW}](declined/${ROW}.md)`)
    expect(existsSync(parked(ROW))).toBe(false)
  })

  it('should carry a loose row into a parked lead with its links fixed', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [PLAN] })
    await moveToBacklog(ROOT, LEAD)

    const result = await fold()

    expect(result).toMatchObject({ ok: true, path: parked(LEAD) })
    const lead = await readFile(parked(LEAD), 'utf8')
    expect(lead).toContain('(../../plans/feature-both.md)')
  })

  it('should read one plan linked from both folders as the same plan', async () => {
    await seedTask(LEAD, { origins: [PLAN] })
    await seedTask(ROW, { origins: [PLAN] })
    await moveToBacklog(ROOT, ROW)

    expect(await fold()).toMatchObject({ ok: true, plans: [] })
  })
})

describe('foldTask refusals', () => {
  async function refusedUntouched(reason: string, into = LEAD): Promise<void> {
    const stems = [LEAD, ROW]
    const before = await Promise.all(stems.map(readTask))

    const result = await foldTask(ROOT, ROW, into, TODAY)

    expect(result).toMatchObject({ ok: false, reason })
    expect(await Promise.all(stems.map(readTask))).toEqual(before)
    expect(existsSync(join(tasksDir(ROOT), 'priority.md.lock'))).toBe(false)
  }

  it.each<[string, TaskFixture]>([
    ['a pull request', { origins: ['Pull request: #9'] }],
    ['an unreadable pull request', { origins: ['Pull request: open'] }],
    ['a pending branch', { origins: ['Pending branch: feat/row'] }],
    [
      'a ticked outcome',
      { outcomes: ['- [x] Outcome: a', '- [ ] Outcome: b'] },
    ],
  ])('should refuse a row with %s', async (_, row) => {
    await seedTask(LEAD)
    await seedTask(ROW, row)

    await refusedUntouched('started')
  })

  it('should refuse a row in flight', async () => {
    await seedTask(LEAD)
    await seedTask(ROW, { origins: [PLAN] })
    await seedBoard({ flight: [ROW], unplanned: { [LEAD]: 'A plan' } })

    await refusedUntouched('started')
  })

  it('should refuse different plans and name both', async () => {
    await seedTask(LEAD, { origins: [PLAN] })
    await seedTask(ROW, { origins: [OTHER_PLAN] })

    await refusedUntouched('plans-differ')
    expect(await fold()).toMatchObject({
      detail: ['../plans/feature-other.md', '../plans/feature-both.md'],
    })
  })

  it.each<[string, TaskFixture]>([
    ['an issue', { origins: ['Issue: #12 (partly)'] }],
    ['a sessions', { origins: ['Sessions: planner-a'] }],
    ['a wrapped outcome', { outcomes: ['- [ ] Outcome: one', '  and more'] }],
  ])('should refuse %s line that would not carry whole', async (_, row) => {
    await seedTask(LEAD)
    await seedTask(ROW, row)

    await refusedUntouched('unreadable-line')
  })

  it('should refuse a lead with no Outcomes section to add to', async () => {
    await seedTask(ROW)
    await writeFile(join(tasksDir(ROOT), `${LEAD}.md`), `# ${LEAD}\n`)

    await refusedUntouched('no-outcomes')
  })

  it.each([
    ['the row itself', ROW, 'bad-input'],
    ['a declined or unknown task', 'v09.0-gone', 'no-match'],
  ])('should refuse a lead that is %s', async (_, into, reason) => {
    await seedTask(LEAD)
    await seedTask(ROW)

    await refusedUntouched(reason, into)
  })

  it('should refuse a row that is not a live task', async () => {
    await seedTask(LEAD)

    expect(await fold()).toMatchObject({ ok: false, reason: 'no-match' })
  })

  it('should refuse a board with a row no parse can place', async () => {
    await seedTask(LEAD)
    await seedTask(ROW)
    await writeFile(
      join(tasksDir(ROOT), 'priority.md'),
      '# Priority\n\n## Up next\n\n| Task | Waiting on |\n| --- | --- |\n| no link | x |\n',
    )

    await refusedUntouched('unreadable-row')
  })
})
