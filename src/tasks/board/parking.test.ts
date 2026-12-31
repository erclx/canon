import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyBacklogFolder } from '@/migrate/backlog-folder'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'
import { type Board, moveToBacklog, parseBoard, placeTask } from '@/tasks/board'
import { backlogDir } from '@/tasks/locate'
import { backlogPath, orderingPath, validateBoard } from '@/tasks/validate'

let ROOT: string

const FRONTMATTER = [
  '---',
  'title: Priority',
  'description: Execution order by readiness',
  '---',
  '',
  '# Priority',
]

function board(...sections: readonly string[]): string {
  return [...FRONTMATTER, '', ...sections].join('\n')
}

interface TaskFixture {
  readonly title?: string
  readonly plans?: readonly string[]
}

async function seedTask(
  stem: string,
  fixture: TaskFixture = {},
): Promise<void> {
  mkdirSync(tasksDir(ROOT), { recursive: true })
  const { title = `${stem}: A task`, plans = [] } = fixture
  const cites =
    plans.length > 0
      ? `Plan: ${plans.map((plan) => `[feature-${plan}](../plans/feature-${plan}.md)`).join(', ')}\n\n`
      : ''
  await writeFile(
    join(tasksDir(ROOT), `${stem}.md`),
    `---\ntitle: '${title}'\n---\n\n# ${title}\n\n${cites}## Outcomes\n\n- [ ] it ships\n`,
  )
}

const loosePath = (stem: string): string => join(tasksDir(ROOT), `${stem}.md`)
const parkedPath = (stem: string): string =>
  join(backlogDir(ROOT), `${stem}.md`)

/** A task whose frontmatter an index can list. */
async function seedListed(stem: string, title: string): Promise<void> {
  mkdirSync(tasksDir(ROOT), { recursive: true })
  await writeFile(
    loosePath(stem),
    `---\ntitle: ${title}\ndescription: About ${title}\n---\n\n# ${title}\n`,
  )
}

async function seedPlan(slug: string, files: readonly string[]): Promise<void> {
  const dir = recordDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  const listed = files.map((file) => `- \`${file}\`: why`).join('\n')
  await writeFile(
    join(dir, `feature-${slug}.md`),
    `# Feature: ${slug}\n\n**Files to touch:**\n\n${listed}\n\n**Verification:**\n\n- it works\n`,
  )
}

function parsed(text: string): Board {
  const outcome = parseBoard(text)
  if (!outcome.ok) throw new Error(`unparsed: ${outcome.line}`)
  return outcome.board
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-board-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

async function seedBoard(...sections: readonly string[]): Promise<void> {
  mkdirSync(tasksDir(ROOT), { recursive: true })
  await writeFile(orderingPath(ROOT), board(...sections))
}

type GroupName = 'In flight' | 'Up next' | 'Needs a plan'

async function stemsUnder(group: GroupName): Promise<string[]> {
  const outcome = parseBoard(await readFile(orderingPath(ROOT), 'utf8'))
  return outcome.ok ? outcome.board.groups[group].map((row) => row.stem) : []
}

const NEEDS_A_PLAN = [
  '## Needs a plan',
  '',
  '| Task | Waiting on |',
  '| ---- | ---------- |',
]

const IN_FLIGHT = [
  '## In flight',
  '',
  '| Task | Touches | Session |',
  '| ---- | ------- | ------- |',
]

describe('moveToBacklog', () => {
  const ROW = '| [v1.0: One](v1.0-one.md) | Not planned yet |'

  it('should move a row to a file in the backlog folder', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      ROW,
      '| [v1.1: Two](v1.1-two.md) | Not planned yet |',
    )

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({
      ok: true,
      from: 'Needs a plan',
      path: parkedPath('v1.0-one'),
    })
    expect(await stemsUnder('Needs a plan')).toEqual(['v1.1-two'])
    expect(existsSync(parkedPath('v1.0-one'))).toBe(true)
    expect(existsSync(loosePath('v1.0-one'))).toBe(false)
  })

  it('should leave the task on one surface, as the board checker reads it', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN, ROW)

    await moveToBacklog(ROOT, 'v1.0-one')

    expect(await validateBoard(ROOT)).toMatchObject({
      ok: true,
      rows: 0,
      backlog: 1,
      findings: [],
    })
  })

  it('should park a task holding no row and leave the board unwritten', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)
    const before = await readFile(orderingPath(ROOT), 'utf8')

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({ ok: true, from: undefined })
    expect(existsSync(parkedPath('v1.0-one'))).toBe(true)
    expect(await readFile(orderingPath(ROOT), 'utf8')).toBe(before)
  })

  it('should list every parked task in a generated index the board index names', async () => {
    await seedListed('v1.1-two', 'Second')
    await seedListed('v1.0-one', 'First')
    await seedBoard(...NEEDS_A_PLAN)
    await writeFile(
      join(tasksDir(ROOT), 'index.md'),
      '---\ntitle: Tasks\nsubtitle: The board\n---\n',
    )

    await moveToBacklog(ROOT, 'v1.1-two')
    await moveToBacklog(ROOT, 'v1.0-one')

    const parked = await readFile(join(backlogDir(ROOT), 'index.md'), 'utf8')
    expect(parked.split('\n').filter((line) => line.startsWith('- '))).toEqual([
      '- [First](v1.0-one.md): About First',
      '- [Second](v1.1-two.md): About Second',
    ])
    const board = await readFile(join(tasksDir(ROOT), 'index.md'), 'utf8')
    expect(board).toContain('(backlog/index.md)')
    expect(board).not.toContain('v1.0-one')
  })

  it('should create an ordering file of three empty groups for a board carrying none', async () => {
    await seedTask('v1.0-one')

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    const { groups } = parsed(await readFile(orderingPath(ROOT), 'utf8'))
    expect(outcome).toMatchObject({ ok: true, from: undefined })
    expect(groups).toEqual({
      'In flight': [],
      'Up next': [],
      'Needs a plan': [],
    })
  })

  it('should refuse a task whose file is already parked', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)
    await moveToBacklog(ROOT, 'v1.0-one')

    expect(await moveToBacklog(ROOT, 'v1.0-one')).toMatchObject({
      ok: false,
      reason: 'in-backlog',
    })
  })

  it('should refuse a task an old board lists in backlog.md', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)
    await writeFile(backlogPath(ROOT), '- [v1.0: One](v1.0-one.md)\n')

    expect(await moveToBacklog(ROOT, 'v1.0-one')).toMatchObject({
      ok: false,
      reason: 'in-backlog',
    })
    expect(existsSync(loosePath('v1.0-one'))).toBe(true)
  })

  it('should refuse a parked task and still list it when its first move stopped', async () => {
    await seedListed('v1.0-one', 'First')
    await seedBoard(...NEEDS_A_PLAN)
    mkdirSync(backlogDir(ROOT))
    await rename(loosePath('v1.0-one'), parkedPath('v1.0-one'))

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({ ok: false, reason: 'in-backlog' })
    expect(
      await readFile(join(backlogDir(ROOT), 'index.md'), 'utf8'),
    ).toContain('(v1.0-one.md)')
  })

  it('should refuse a row under In flight and move nothing', async () => {
    await seedTask('v1.0-one')
    await seedBoard(
      ...IN_FLIGHT,
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | worker-one |',
    )

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({ ok: false, reason: 'in-flight' })
    expect(await stemsUnder('In flight')).toEqual(['v1.0-one'])
    expect(existsSync(backlogDir(ROOT))).toBe(false)
  })

  it('should refuse a task with no file and create no folder', async () => {
    await seedBoard(...NEEDS_A_PLAN)

    const outcome = await moveToBacklog(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-match' })
    expect(existsSync(backlogDir(ROOT))).toBe(false)
  })

  it.each([
    ['a blocker', { waiting: 'the gate' }],
    ['the top position', { position: { at: 'top' } }],
    ['the bottom position', { position: { at: 'bottom' } }],
    ['a sibling below', { position: { before: 'v1.1-two' } }],
    ['a sibling above', { position: { after: 'v1.1-two' } }],
  ] as const)(
    'should refuse %s, which the backlog has no place for',
    async (_, options) => {
      await seedTask('v1.0-one')
      await seedBoard(...NEEDS_A_PLAN)

      const outcome = await moveToBacklog(ROOT, 'v1.0-one', options)

      expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
      expect(existsSync(backlogDir(ROOT))).toBe(false)
    },
  )

  it('should lose neither file when a move down races a move up', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(...NEEDS_A_PLAN)
    await moveToBacklog(ROOT, 'v1.0-one')

    await Promise.all([
      placeTask(ROOT, 'v1.0-one', 'Needs a plan', { waiting: 'Not planned' }),
      moveToBacklog(ROOT, 'v1.1-two'),
    ])

    expect(existsSync(loosePath('v1.0-one'))).toBe(true)
    expect(existsSync(parkedPath('v1.1-two'))).toBe(true)
    expect(await validateBoard(ROOT)).toMatchObject({ findings: [] })
  })
})

describe('a noted line on an old board', () => {
  const TASK = 'v1.0-one'
  const NOTED =
    /\n## Findings\n\n- \*\*Backlog note, \d{4}-\d{2}-\d{2}:\*\* rises after \[two\]\(([^)]+)\) and before the demo\n$/
  const LIST = [
    '# Backlog',
    '',
    `- [v1.0: One](${TASK}.md): rises after [two](v1.1-two.md)`,
    '  and before the demo',
    '- [v1.1: Two](v1.1-two.md): its own note',
    '',
  ]

  const list = (): Promise<string> => readFile(backlogPath(ROOT), 'utf8')
  const noteLink = async (path: string): Promise<string | undefined> =>
    NOTED.exec(await readFile(path, 'utf8'))?.[1]

  beforeEach(async () => {
    await seedTask(TASK)
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      `| [v1.0: One](${TASK}.md) | Not planned yet |`,
    )
    await writeFile(backlogPath(ROOT), LIST.join('\n'))
  })

  it('should leave its note in the task when the task is parked', async () => {
    await moveToBacklog(ROOT, TASK)

    expect(await noteLink(parkedPath(TASK))).toBe('../v1.1-two.md')
    expect(await list()).toBe(
      '# Backlog\n\n- [v1.1: Two](v1.1-two.md): its own note\n',
    )
  })

  it('should leave its note in the task when the task is placed', async () => {
    const outcome = await placeTask(ROOT, TASK, 'Needs a plan')

    expect(outcome).toMatchObject({ ok: true, backlog: true })
    expect(await noteLink(loosePath(TASK))).toBe('v1.1-two.md')
    expect(await list()).toBe(
      '# Backlog\n\n- [v1.1: Two](v1.1-two.md): its own note\n',
    )
  })

  it('should add the note once when a stopped move left the line behind', async () => {
    await moveToBacklog(ROOT, TASK)
    await writeFile(backlogPath(ROOT), LIST.join('\n'))

    expect(await moveToBacklog(ROOT, TASK)).toMatchObject({ ok: true })

    expect(await noteLink(parkedPath(TASK))).toBe('../v1.1-two.md')
    expect(await list()).not.toContain(TASK)
  })
})

describe('a migration that stopped with a task in both folders', () => {
  const TASK = 'v1.0-one'

  /** Leaves the parked copy, its note written, beside the loose file and the list. */
  async function stopMigration(line: string): Promise<void> {
    await seedTask(TASK)
    await seedBoard(...NEEDS_A_PLAN)
    await writeFile(backlogPath(ROOT), line)
    const loose = await readFile(loosePath(TASK), 'utf8')
    await applyBacklogFolder(ROOT, { today: '2026-12-30' })
    await writeFile(loosePath(TASK), loose)
    await writeFile(backlogPath(ROOT), line)
  }

  it.each([
    ['no note', `- [v1.0](${TASK}.md)\n`, 0],
    ['a note', `- [v1.0](${TASK}.md): the note\n`, 1],
  ])('should be finished by parking a line with %s', async (_, line, notes) => {
    await stopMigration(line)

    expect(await moveToBacklog(ROOT, TASK)).toMatchObject({ ok: true })

    expect(existsSync(loosePath(TASK))).toBe(false)
    const text = await readFile(parkedPath(TASK), 'utf8')
    expect(text.split('the note')).toHaveLength(notes + 1)
    expect(await readFile(backlogPath(ROOT), 'utf8')).not.toContain(TASK)
  })

  it('should be finished by placing the task, its note kept once', async () => {
    await stopMigration(`- [v1.0](${TASK}.md): the note\n`)

    expect(
      await placeTask(ROOT, TASK, 'Needs a plan', { waiting: 'Not planned' }),
    ).toMatchObject({ ok: true, backlog: true })

    expect(existsSync(parkedPath(TASK))).toBe(false)
    const text = await readFile(loosePath(TASK), 'utf8')
    expect(text.split('the note')).toHaveLength(2)
    expect(await readFile(backlogPath(ROOT), 'utf8')).not.toContain(TASK)
  })
})

describe('the links around a moved task', () => {
  const TASK = 'v1.0-one'
  const SIBLING = 'v1.1-two'
  const ORIGINS = [
    'Plan: [feature-one](../plans/feature-one.md)',
    'Intake: [07-notes](../intake/07-notes/)',
    '',
    `After [the other](${SIBLING}.md) and [itself](${TASK}.md#why), see [ref].`,
    '',
    '[ref]: ../plans/feature-one.md',
  ]

  const readLinks = async (path: string): Promise<string[]> =>
    [...(await readFile(path, 'utf8')).matchAll(/(?:\]\(|\]: )([^)\s]+)/g)].map(
      (match) => match[1],
    )

  const opens = async (path: string): Promise<boolean[]> =>
    (await readLinks(path)).map((link) =>
      existsSync(join(dirname(path), link.split('#')[0])),
    )

  beforeEach(async () => {
    await seedPlan('one', ['src/a.ts'])
    mkdirSync(recordDir(ROOT, 'intake', '07-notes'), { recursive: true })
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(loosePath(TASK), `# v1.0: One\n\n${ORIGINS.join('\n')}\n`)
    await writeFile(
      loosePath(SIBLING),
      `# v1.1: Two\n\nFollows [one](${TASK}.md).\n`,
    )
    await seedBoard(
      ...NEEDS_A_PLAN,
      `| [v1.1: Two](${SIBLING}.md) | After [v1.0](${TASK}.md). First |`,
    )
  })

  it('should all open once the task is parked', async () => {
    await moveToBacklog(ROOT, TASK)

    expect(await opens(parkedPath(TASK))).toEqual(Array(5).fill(true))
    expect(await readLinks(loosePath(SIBLING))).toEqual([`backlog/${TASK}.md`])
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      `After [v1.0](backlog/${TASK}.md). First`,
    )
  })

  it('should read as they first did once the task is back on the board', async () => {
    const before = await readFile(loosePath(TASK), 'utf8')
    await moveToBacklog(ROOT, TASK)

    await placeTask(ROOT, TASK, 'Up next', { waiting: 'Planned' })

    expect(await readFile(loosePath(TASK), 'utf8')).toBe(before)
    expect(await readLinks(loosePath(SIBLING))).toEqual([`${TASK}.md`])
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      `After [v1.0](${TASK}.md). First`,
    )
  })

  it('should follow a parked task that links another parked one', async () => {
    await moveToBacklog(ROOT, TASK)
    await moveToBacklog(ROOT, SIBLING)

    expect(await readLinks(parkedPath(SIBLING))).toEqual([`${TASK}.md`])
    expect(await opens(parkedPath(TASK))).toEqual(Array(5).fill(true))
  })
})

describe('a move that stopped partway', () => {
  const TASK = 'v1.0-one'
  const ROW = `| [v1.0: One](${TASK}.md) | Not planned yet |`

  const subjects = async (): Promise<string[]> => {
    const report = await validateBoard(ROOT)
    if (!report.ok) throw new Error(report.message)
    return [...report.findings, ...report.unplaced].map(
      ({ subject }) => subject,
    )
  }

  const parkedIndex = (): Promise<string> =>
    readFile(join(backlogDir(ROOT), 'index.md'), 'utf8')

  it('should be named and finished when the parked file still holds its row', async () => {
    await seedListed(TASK, 'One')
    await seedBoard(...NEEDS_A_PLAN, ROW)
    mkdirSync(backlogDir(ROOT))
    await rename(loosePath(TASK), parkedPath(TASK))
    expect(await subjects()).toContain(TASK)

    const outcome = await moveToBacklog(ROOT, TASK)

    expect(outcome).toMatchObject({ ok: true, from: 'Needs a plan' })
    expect(await subjects()).toEqual([])
    expect(await parkedIndex()).toContain(`(${TASK}.md)`)
  })

  it('should be finished by placing the row it still holds', async () => {
    await seedTask(TASK)
    await seedBoard(...NEEDS_A_PLAN, ROW)
    mkdirSync(backlogDir(ROOT))
    await rename(loosePath(TASK), parkedPath(TASK))

    await placeTask(ROOT, TASK, 'Needs a plan')

    expect(existsSync(loosePath(TASK))).toBe(true)
    expect(await subjects()).toEqual([])
  })

  it('should be named and finished when the task left the backlog and has no row', async () => {
    await seedListed(TASK, 'One')
    await seedBoard(...NEEDS_A_PLAN)
    await moveToBacklog(ROOT, TASK)
    await rename(parkedPath(TASK), loosePath(TASK))
    expect(await subjects()).toEqual([TASK])

    await placeTask(ROOT, TASK, 'Needs a plan', { waiting: 'Not planned' })

    expect(await subjects()).toEqual([])
    expect(await parkedIndex()).not.toContain(TASK)
  })

  it('should be named and finished when both copies are on disk', async () => {
    await seedPlan('one', ['src/a.ts'])
    await seedTask(TASK, { plans: ['one'] })
    await seedBoard(...NEEDS_A_PLAN)
    const loose = await readFile(loosePath(TASK), 'utf8')
    await moveToBacklog(ROOT, TASK)
    await writeFile(loosePath(TASK), loose)
    expect(await subjects()).toContain(TASK)

    const outcome = await moveToBacklog(ROOT, TASK)

    expect(outcome).toMatchObject({ ok: true })
    expect(existsSync(loosePath(TASK))).toBe(false)
    expect(await subjects()).toEqual([])
  })

  it('should refuse to pick between two copies that differ', async () => {
    await seedTask(TASK)
    await seedBoard(...NEEDS_A_PLAN)
    await moveToBacklog(ROOT, TASK)
    await seedTask(TASK, { title: 'v1.0: Edited since' })

    const outcome = await moveToBacklog(ROOT, TASK)

    expect(outcome).toMatchObject({ ok: false, reason: 'copies-differ' })
    expect(await readFile(loosePath(TASK), 'utf8')).toContain('Edited since')
    expect(await readFile(parkedPath(TASK), 'utf8')).toContain('A task')
  })
})
