import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { listTaskStems, readOutcomes, tasksDir } from '@/tasks/archive'
import { moveToBacklog } from '@/tasks/board'
import { backlogDir } from '@/tasks/locate'
import { splitTask, type SplitOptions, type SplitSuccess } from '@/tasks/split'
import { validateBoard } from '@/tasks/validate'

const TASK = 'v01.0-sliced'
const ROW_B = 'v01.1-b'
const ROW_C = 'v01.2-c'
const TODAY = '<YYYY-MM-DD>'

let ROOT: string

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-tasks-split-'))
  mkdirSync(tasksDir(ROOT), { recursive: true })
  mkdirSync(recordDir(ROOT, 'plans'), { recursive: true })
  await writeFile(
    join(tasksDir(ROOT), 'index.md'),
    '---\ntitle: Tasks\nsubtitle: One file per task\n---\n\n# Tasks\n\nOne file per task\n',
  )
  await seedPlan('a', ['- A works'])
  await seedPlan('b', ['- B works'])
  await seedPlan('c', ['- C works'])
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

async function seedPlan(
  slug: string,
  outcomes: readonly string[],
  title = `Slice ${slug}`,
): Promise<void> {
  const lines = [
    `# Feature: ${title}`,
    '',
    `Why ${slug} exists.`,
    '',
    '## Outcomes',
    '',
    ...outcomes,
    '',
    '## Files to touch',
    '',
    `- \`src/${slug}/x.ts\`: edited`,
    '',
  ]
  await writeFile(
    recordDir(ROOT, 'plans', `feature-${slug}.md`),
    lines.join('\n'),
  )
}

const link = (slug: string): string =>
  `[feature-${slug}](../plans/feature-${slug}.md)`

interface TaskFixture {
  readonly plans?: readonly string[]
  readonly planLine?: string
  readonly origins?: readonly string[]
  readonly outcomes?: readonly string[]
  readonly findings?: readonly string[]
}

async function seedTask(
  stem: string,
  {
    plans = ['a', 'b'],
    planLine = `Plan: ${plans.map(link).join(', ')}`,
    origins = [],
    outcomes = ['- [ ] Outcome: A works', '- [ ] Outcome: B works'],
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
    ...(planLine === '' ? [] : [planLine]),
    ...origins,
    '',
    `Why ${stem} exists.`,
    '',
    '## Outcomes',
    '',
    ...outcomes,
    ...(findings ? ['', '## Findings', '', ...findings] : []),
    '',
  ]
  await writeFile(join(tasksDir(ROOT), `${stem}.md`), lines.join('\n'))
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
    '',
  ]
  await writeFile(join(tasksDir(ROOT), 'priority.md'), lines.join('\n'))
}

const readTask = (stem: string): Promise<string> =>
  readFile(join(tasksDir(ROOT), `${stem}.md`), 'utf8')

const readOrdering = (): Promise<string> =>
  readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8')

/** The stems the board links, top to bottom. */
const boardOrder = async (): Promise<string[]> =>
  [...(await readOrdering()).matchAll(/^\| \[[^\]]*\]\(([^)]+)\.md\)/gm)].map(
    (match) => match[1],
  )

/** Every file on the board with its text, so a refusal can be shown to write nothing. */
async function boardFiles(): Promise<Record<string, string>> {
  const names = (await readdir(tasksDir(ROOT))).sort()
  const texts = await Promise.all(
    names.map((name) => readFile(join(tasksDir(ROOT), name), 'utf8')),
  )
  return Object.fromEntries(names.map((name, index) => [name, texts[index]]))
}

const split = (options: SplitOptions = {}) =>
  splitTask(ROOT, TASK, { today: TODAY, ...options })

async function splitOk(options: SplitOptions = {}): Promise<SplitSuccess> {
  const outcome = await split(options)
  if (!outcome.ok) throw new Error(`${outcome.reason}: ${outcome.message}`)
  return outcome
}

describe('splitTask rows', () => {
  it('should leave one plan and its outcomes on each of two rows', async () => {
    await seedTask(TASK)

    const result = await splitOk()

    expect(result).toMatchObject({
      stem: TASK,
      kept: '.canon/plans/feature-a.md',
      rows: [
        {
          stem: ROW_B,
          action: 'filed',
          plan: '.canon/plans/feature-b.md',
          outcomes: ['Outcome: B works'],
          line: 'Why b exists.',
        },
      ],
      unplaced: [],
    })
    const [kept, filed] = await Promise.all([readTask(TASK), readTask(ROW_B)])
    expect(kept).toContain(`\nPlan: ${link('a')}\n`)
    expect(readOutcomes(kept).open).toEqual(['Outcome: A works'])
    expect(filed).toContain(`\nPlan: ${link('b')}\n`)
    expect(readOutcomes(filed).open).toEqual(['Outcome: B works'])
  })

  it('should file every other plan of three in link order', async () => {
    await seedTask(TASK, {
      plans: ['a', 'b', 'c'],
      outcomes: [
        '- [ ] Outcome: C works',
        '- [ ] Outcome: A works',
        '- [ ] Outcome: B works',
      ],
    })

    const result = await splitOk()

    expect(result.rows.map((row) => row.stem)).toEqual([ROW_B, ROW_C])
    expect(readOutcomes(await readTask(TASK)).open).toEqual([
      'Outcome: A works',
    ])
    expect(readOutcomes(await readTask(ROW_C)).open).toEqual([
      'Outcome: C works',
    ])
  })

  it.each([
    ['a slug', 'b'],
    ['the path the task links', '../plans/feature-b.md'],
  ])('should keep the plan --keep names by %s', async (_, keep) => {
    await seedTask(TASK)

    const result = await splitOk({ keep })

    expect(result.kept).toBe('.canon/plans/feature-b.md')
    expect(result.rows.map((row) => row.stem)).toEqual(['v01.1-a'])
    expect(await readTask(TASK)).toContain(`\nPlan: ${link('b')}\n`)
  })

  it('should take a task linking one plan twice back to one link', async () => {
    await seedTask(TASK, { plans: ['a', 'a'] })

    const result = await splitOk()

    expect(result.rows).toEqual([])
    expect(await readTask(TASK)).toContain(`\nPlan: ${link('a')}\n`)
  })

  it('should name the task each new row came from', async () => {
    await seedTask(TASK)

    await splitOk()

    expect(await readTask(ROW_B)).toContain(
      `\n## Findings\n\n- **Split out, ${TODAY}:** [${TASK}](${TASK}.md) `,
    )
  })

  it('should leave the findings, the origins, and the opening on the task', async () => {
    await seedTask(TASK, {
      origins: ['Intake: [1-x](../intake/1-x/)', 'Issue: #12, #14'],
      findings: ['- **a:** one', '- [ ] Outcome: B works'],
    })

    const result = await splitOk()

    expect(result.issues).toEqual([12, 14])
    const kept = await readTask(TASK)
    expect(kept).toContain('Issue: #12, #14\n')
    expect(kept).toContain(`Why ${TASK} exists.\n`)
    expect(kept).toContain(
      '## Findings\n\n- **a:** one\n- [ ] Outcome: B works\n',
    )
    expect(await readTask(ROW_B)).not.toMatch(/^(Issue|Intake):/m)
  })
})

describe('splitTask outcomes', () => {
  it('should match an outcome on its words, not its case or closing period', async () => {
    await seedPlan('b', ['- the b path works.'])
    await seedTask(TASK, {
      outcomes: ['- [ ] Outcome: A works', '- [ ] Outcome: The B path works'],
    })

    await splitOk()

    expect(readOutcomes(await readTask(TASK)).open).toEqual([
      'Outcome: A works',
    ])
  })

  it('should keep and name an outcome no plan states', async () => {
    await seedTask(TASK, {
      outcomes: [
        '- [ ] Outcome: A works',
        '- [ ] Outcome: B works',
        '- [ ] Outcome: Nobody planned this',
        '- [ ] Operator check: B works',
      ],
    })

    const result = await splitOk()

    expect(result.unplaced).toEqual([
      'Outcome: Nobody planned this',
      'Operator check: B works',
    ])
    expect(readOutcomes(await readTask(TASK))).toMatchObject({
      open: ['Outcome: A works', 'Outcome: Nobody planned this'],
      operator: ['Operator check: B works'],
    })
  })

  it('should keep a struck outcome cut on both rows without naming it', async () => {
    await seedPlan('b', ['- B works', '- B stays'])
    await seedTask(TASK, {
      outcomes: [
        '- [ ] Outcome: A works',
        '- [ ] ~~Outcome: B works~~ no need',
      ],
    })

    const result = await splitOk()

    expect(result.unplaced).toEqual([])
    expect(await readTask(TASK)).toContain('~~Outcome: B works~~ no need')
    expect(readOutcomes(await readTask(ROW_B)).open).toEqual([
      'Outcome: B stays',
    ])
  })

  it.each([
    ['held by the task', ['- [ ] Outcome: Shared']],
    ['missing from the task', ['- [ ] Outcome: A works']],
  ])(
    'should leave an outcome two plans state on the task once, %s',
    async (_, outcomes) => {
      await seedPlan('b', ['- B works', '- Shared'])
      await seedPlan('c', ['- C works', '- Shared'])
      await seedTask(TASK, { plans: ['a', 'b', 'c'], outcomes })

      const result = await splitOk()

      expect(result.unplaced).toEqual(['Outcome: Shared'])
      const texts = await Promise.all([TASK, ROW_B, ROW_C].map(readTask))
      expect(
        texts.map((text) => text.split('Outcome: Shared').length - 1),
      ).toEqual([1, 0, 0])
    },
  )

  it('should give the task the outcomes its own plan states and it lacks', async () => {
    await seedTask(TASK, { outcomes: ['- [ ] Outcome: B works'] })

    const result = await splitOk()

    expect(result.added).toEqual(['Outcome: A works'])
    expect(readOutcomes(await readTask(TASK)).open).toEqual([
      'Outcome: A works',
    ])
  })
})

describe('splitTask run again', () => {
  const stop = async (options: SplitOptions = {}): Promise<void> => {
    await expect(
      split({
        ...options,
        beforeTrim: () => Promise.reject(new Error('stopped')),
      }),
    ).rejects.toThrow('stopped')
  }

  it('should leave the task whole when it stops before the trim', async () => {
    await seedTask(TASK)
    const before = await readTask(TASK)

    await stop()

    expect(await readTask(TASK)).toBe(before)
    expect(await listTaskStems(tasksDir(ROOT))).toEqual([TASK, ROW_B])
  })

  it('should finish after a stop without filing a plan twice', async () => {
    await seedTask(TASK, { plans: ['a', 'b', 'c'] })
    await seedBoard({ next: { [TASK]: 'Planned' } })
    await stop()

    const result = await splitOk()

    expect(result.rows).toMatchObject([
      { stem: ROW_B, action: 'held', board: { placed: true } },
      { stem: ROW_C, action: 'held', board: { placed: true } },
    ])
    expect(await listTaskStems(tasksDir(ROOT))).toEqual([TASK, ROW_B, ROW_C])
    expect(await boardOrder()).toEqual([TASK, ROW_B, ROW_C])
    expect(readOutcomes(await readTask(TASK)).open).toEqual([
      'Outcome: A works',
    ])
  })

  it('should refuse a second run after a finished split', async () => {
    await seedTask(TASK)
    await splitOk()
    const before = await boardFiles()

    const outcome = await split()

    expect(outcome).toMatchObject({ ok: false, reason: 'not-several' })
    expect(await boardFiles()).toEqual(before)
  })

  it('should refuse to keep a plan a stopped run already gave a row', async () => {
    await seedTask(TASK)
    await stop()
    const before = await boardFiles()

    const outcome = await split({ keep: 'b' })

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'plan-held',
      detail: [ROW_B],
    })
    expect(await boardFiles()).toEqual(before)
  })

  it('should keep an outcome that the row already holding its plan lacks', async () => {
    await seedTask(TASK)
    await seedTask('v00.5-other', {
      plans: ['b'],
      outcomes: ['- [ ] Outcome: worded by hand'],
    })

    const result = await splitOk()

    expect(result.rows).toMatchObject([
      { stem: 'v00.5-other', action: 'held', outcomes: [] },
    ])
    expect(result.unplaced).toEqual(['Outcome: B works'])
    expect(readOutcomes(await readTask(TASK)).open).toEqual([
      'Outcome: A works',
      'Outcome: B works',
    ])
  })

  it('should keep an edit that lands on the task before the trim', async () => {
    await seedTask(TASK)
    const edited = `${await readTask(TASK)}\n## Findings\n\n- **new:** late\n`

    const outcome = await split({
      beforeTrim: () => writeFile(join(tasksDir(ROOT), `${TASK}.md`), edited),
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'task-changed' })
    expect(await readTask(TASK)).toBe(edited)
  })
})

describe('splitTask on the board', () => {
  it('should place each new row under the task with the cell it carries', async () => {
    await seedTask(TASK, { plans: ['a', 'b', 'c'] })
    await seedPlan('z', ['- Z works'])
    await seedTask('v00.1-first', { plans: ['z'] })
    await seedTask('v00.2-last', { plans: ['z'] })
    await seedBoard({
      next: {
        'v00.1-first': 'Planned',
        [TASK]: 'After v00.1',
        'v00.2-last': 'Planned',
      },
    })

    const result = await splitOk()

    expect(await boardOrder()).toEqual([
      'v00.1-first',
      TASK,
      ROW_B,
      ROW_C,
      'v00.2-last',
    ])
    const ordering = await readOrdering()
    expect(ordering.split('After v00.1').length - 1).toBe(3)
    expect(ordering).not.toContain('stale')
    expect(result.rows.map((row) => row.board)).toMatchObject([
      { placed: true },
      { placed: true },
    ])
  })

  it('should lift a task parked under Needs a plan and place the rows beside it', async () => {
    await seedTask(TASK)
    await seedBoard({ unplanned: { [TASK]: 'A plan' } })

    const result = await splitOk()

    expect(result.board).toMatchObject({ moved: true, from: 'Needs a plan' })
    expect(await boardOrder()).toEqual([TASK, ROW_B])
    expect(await validateBoard(ROOT)).toMatchObject({
      findings: [
        { subject: TASK, kind: 'launch-unstated' },
        { subject: ROW_B, kind: 'launch-unstated' },
      ],
    })
  })

  it('should still split a task that has no row and name each placing command', async () => {
    await seedTask(TASK)

    const result = await splitOk()

    expect(result.rows[0].board).toMatchObject({
      placed: false,
      next: expect.stringContaining(
        `canon tasks place ${ROW_B} --group up-next --waiting`,
      ),
    })
    expect(await readTask(TASK)).toContain(`\nPlan: ${link('a')}\n`)
  })

  it('should park the row it files beside a parked task', async () => {
    await seedTask(TASK)
    await moveToBacklog(ROOT, TASK)

    const result = await splitOk()

    const parked = (stem: string) => join(backlogDir(ROOT), `${stem}.md`)
    expect(result.path).toBe(parked(TASK))
    expect(result.rows[0]).toMatchObject({
      path: parked(ROW_B),
      board: { placed: true, note: 'parked beside it' },
    })
    expect(await readFile(parked(TASK), 'utf8')).toContain(
      `\nPlan: ${link('a').replace('../', '../../')}\n`,
    )
    const filed = await readFile(parked(ROW_B), 'utf8')
    expect(filed).toContain(link('b').replace('../', '../../'))
    expect(filed).toContain(`[${TASK}](${TASK}.md)`)
  })

  it('should park the row beside a task an old board lists in backlog.md', async () => {
    await seedTask(TASK)
    await writeFile(
      join(tasksDir(ROOT), 'backlog.md'),
      `- [${TASK}](${TASK}.md)\n`,
    )

    const result = await splitOk()

    expect(result.rows[0].path).toBe(join(backlogDir(ROOT), `${ROW_B}.md`))
    expect(await readTask(TASK)).toContain(`\nPlan: ${link('a')}\n`)
  })

  it('should leave a new row unplaced when the cell it would copy is too long', async () => {
    await seedTask(TASK)
    await seedBoard({ next: { [TASK]: `After v00.1. ${'x'.repeat(200)}` } })

    const result = await splitOk()

    expect(await boardOrder()).toEqual([TASK])
    expect(result.rows[0].board).toEqual({
      placed: false,
      note: expect.stringContaining('past the 120'),
      next: `canon tasks place ${ROW_B} --group up-next --after ${TASK} --waiting "<what it waits on>"`,
    })
  })

  it('should name each row that waits on the task', async () => {
    await seedTask(TASK)
    await seedTask('v00.1-later', { plans: ['c'] })
    await seedBoard({
      next: { [TASK]: 'Planned', 'v00.1-later': 'After v01.0' },
    })

    const result = await splitOk()

    expect(result.waiting).toEqual(['v00.1-later'])
  })
})

describe('splitTask refusals', () => {
  const refused = async (
    reason: string,
    options: SplitOptions = {},
  ): Promise<void> => {
    const before = await boardFiles()

    const outcome = await split(options)

    expect(outcome).toMatchObject({ ok: false, reason })
    expect(await boardFiles()).toEqual(before)
  }

  it.each([
    ['one plan', { plans: ['a'] }],
    ['no plan', { planLine: '' }],
  ])('should refuse a task linking %s', async (_, fixture) => {
    await seedTask(TASK, fixture)

    await refused('not-several')
  })

  it.each([
    ['a pull request', { origins: ['Pull request: #9'] }],
    ['a pending branch', { origins: ['Pending branch: feat/a'] }],
    ['a ticked outcome', { outcomes: ['- [x] Outcome: A works'] }],
  ])('should refuse a task holding %s', async (_, fixture) => {
    await seedTask(TASK, fixture)

    await refused('started')
  })

  it('should refuse a task in flight', async () => {
    await seedTask(TASK)
    await seedBoard({ flight: [TASK] })

    await refused('started')
  })

  it.each([
    ['a plan that is not there', ['a', 'gone'], 'no-plan'],
    ['a plan in the archive', ['a', 'b', 'old'], 'archived'],
  ])('should refuse a task linking %s', async (_, plans, reason) => {
    mkdirSync(recordDir(ROOT, 'plans', 'archive'), { recursive: true })
    await writeFile(
      recordDir(ROOT, 'plans', 'archive', 'feature-old.md'),
      '# Feature: Old\n',
    )
    const planLine = `Plan: ${plans.map(link).join(', ')}`.replace(
      'plans/feature-old',
      'plans/archive/feature-old',
    )
    await seedTask(TASK, { planLine })

    await refused(reason)
  })

  it.each([
    ['no outcome', []],
    ['operator checks alone', ['- Operator check: look']],
    ['only what another plan states', ['- A works']],
    ['only what the task has cut', ['- Dropped']],
  ])('should refuse a plan to file stating %s', async (_, outcomes) => {
    await seedPlan('b', outcomes)
    await seedTask(TASK, {
      outcomes: [
        '- [ ] Outcome: A works',
        '- [ ] ~~Outcome: Dropped~~ no need',
      ],
    })

    await refused('no-outcomes')
  })

  it.each([
    ['fans the others in', 'Fans in `feature-b`'],
    ['is a member of a set', 'Fan-in member of `feature-b`'],
  ])('should refuse a task whose plan %s', async (_, constraint) => {
    await seedPlan('a', [
      '- A works',
      '',
      '## Constraints',
      '',
      `- ${constraint}`,
    ])
    await seedTask(TASK)

    await refused('fan-in')
  })

  it('should refuse a plan to file with no title', async () => {
    await seedPlan('b', ['- B works'], '')
    await seedTask(TASK)

    await refused('bad-input')
  })

  it('should refuse a plan to keep that the task does not link', async () => {
    await seedTask(TASK)

    await refused('bad-input', { keep: 'c' })
  })

  it.each([
    [
      'an outcome over two lines',
      { outcomes: ['- [ ] Outcome: B works', '  and more'] },
    ],
    [
      'text beside the plan links',
      { planLine: `Plan: ${link('a')}, ${link('b')}, b waits on a` },
    ],
    ['an issue it cannot read', { origins: ['Issue: #12 and more'] }],
  ])('should refuse a task holding %s', async (_, fixture) => {
    await seedTask(TASK, fixture)

    await refused('unreadable-line')
  })

  it('should refuse a name that only starts a task', async () => {
    await seedTask(TASK)

    const outcome = await splitTask(ROOT, 'v01.0')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'no-match',
      detail: [TASK],
    })
  })

  it('should refuse a board it cannot read, since the task may be in flight', async () => {
    await seedTask(TASK)
    await seedBoard({})
    await writeFile(
      join(tasksDir(ROOT), 'priority.md'),
      `${await readOrdering()}| no task here | A plan |\n`,
    )

    await refused('unreadable-row')
  })

  it('should refuse a project with no board', async () => {
    rmSync(tasksDir(ROOT), { recursive: true })

    expect(await split()).toMatchObject({ ok: false, reason: 'no-board' })
  })
})
