import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { removePriorityRow, tasksDir } from '@/tasks/archive'
import {
  type Board,
  blockTask,
  deriveCells,
  moveTask,
  moveToBacklog,
  parseBoard,
  placeTask,
  promoteTask,
  renderBoard,
  rerenderRow,
  rewriteNotes,
  touchesCell,
} from '@/tasks/board'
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
  /** One `Sessions:` entry, as in `worker-one (<sessionId>)`. */
  readonly session?: string
}

async function seedTask(
  stem: string,
  fixture: TaskFixture = {},
): Promise<void> {
  mkdirSync(tasksDir(ROOT), { recursive: true })
  const { title = `${stem}: A task`, plans = [], session } = fixture
  const cites =
    plans.length > 0
      ? `Plan: ${plans.map((plan) => `[feature-${plan}](../plans/feature-${plan}.md)`).join(', ')}\n\n`
      : ''
  const names = session ? `Sessions: ${session}\n\n` : ''
  await writeFile(
    join(tasksDir(ROOT), `${stem}.md`),
    `---\ntitle: '${title}'\n---\n\n# ${title}\n\n${cites}${names}## Outcomes\n\n- [ ] it ships\n`,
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

describe('parseBoard', () => {
  it('should keep a row stranded after a closed table in its group', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Touches | Waiting on |',
      '| ---- | ------- | ---------- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | the gate |',
      '',
      '| [v1.1: Two](v1.1-two.md) | `b.ts` | v1.0 merging |',
    )

    expect(parsed(text).groups['Up next']).toEqual([
      { stem: 'v1.0-one', label: 'v1.0: One', waiting: 'the gate' },
      { stem: 'v1.1-two', label: 'v1.1: Two', waiting: 'v1.0 merging' },
    ])
  })

  it('should read the blocker under a header short a column', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '| [v1.0: One](v1.0-one.md) | the gate |',
    )

    expect(parsed(text).groups['Up next'][0]?.waiting).toBe('the gate')
  })

  it('should read a board still headed Run now as In flight', () => {
    const text = board(
      '## Run now',
      '',
      '| Task | Touches | Plan |',
      '| ---- | ------- | ---- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | [one](../plans/feature-one.md) |',
    )

    expect(parsed(text).groups['In flight']).toEqual([
      { stem: 'v1.0-one', label: 'v1.0: One', waiting: undefined },
    ])
  })

  it('should refuse a board opening In flight beside Run now', () => {
    const text = board(
      '## Run now',
      '',
      '| Task | Touches | Plan |',
      '| ---- | ------- | ---- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | [one](../plans/feature-one.md) |',
      '',
      '## In flight',
      '',
      '| Task | Touches | Session |',
      '| ---- | ------- | ------- |',
      '| [v1.1: Two](v1.1-two.md) | `b.ts` | worker-two |',
    )

    expect(parseBoard(text)).toEqual({
      ok: false,
      line: '## In flight',
      kind: 'doubled',
    })
  })

  it('should read the Launch cell of an Up next row', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Touches | Launch | Waiting on |',
      '| ---- | ------- | ------ | ---------- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | worker, opus, high, hand (operator) | the gate |',
    )

    expect(parsed(text).groups['Up next'][0]?.launch).toEqual({
      role: 'worker',
      model: 'opus',
      effort: 'high',
      route: 'hand',
      override: true,
    })
  })

  it('should refuse a Launch cell it cannot read rather than drop it', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Touches | Launch | Waiting on |',
      '| ---- | ------- | ------ | ---------- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | opus please | the gate |',
    )

    expect(parseBoard(text)).toMatchObject({ ok: false, kind: 'row' })
  })

  it('should keep the model and effort an In flight Session cell carries', () => {
    const text = board(
      '## In flight',
      '',
      '| Task | Touches | Session |',
      '| ---- | ------- | ------- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | worker-one (sonnet, medium) |',
    )

    expect(parsed(text).groups['In flight'][0]?.pick).toEqual({
      model: 'sonnet',
      effort: 'medium',
    })
  })

  it('should refuse a pipe line that names no task', () => {
    const text = board(
      '## Needs a plan',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '| a loose note | nothing |',
    )

    expect(parseBoard(text)).toEqual({
      ok: false,
      line: '| a loose note | nothing |',
      kind: 'row',
    })
  })

  it('should read the last cell of a row one short of a header ending in Waiting on', () => {
    const text = board(...UP_NEXT, '| [v1.0: One](v1.0-one.md) | the gate |')

    expect(parsed(text).groups['Up next'][0]?.waiting).toBe('the gate')
  })

  it('should refuse a row whose header carries no Waiting on rather than read a plan link as its blocker', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Touches | Plan |',
      '| ---- | ------- | ---- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | [one](../plans/feature-one.md) |',
    )

    expect(parseBoard(text)).toMatchObject({ ok: false })
  })

  it('should refuse a row two cells short rather than read a path as its blocker', () => {
    const text = board(
      '## Up next',
      '',
      '| Task | Touches | Plan | Waiting on |',
      '| ---- | ------- | ---- | ---------- |',
      '| [v1.0: One](v1.0-one.md) | `z.ts` |',
    )

    expect(parseBoard(text)).toMatchObject({ ok: false })
  })

  it('should refuse a Needs a plan row carrying only its Task cell rather than read the link as its blocker', () => {
    const text = board(...NEEDS_A_PLAN, '| [v1.0: One](v1.0-one.md) |')

    expect(parseBoard(text)).toMatchObject({ ok: false })
  })

  it('should keep an escaped pipe inside a blocker cell', () => {
    const text = board(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | Waits on `a \\| b` merging |',
    )

    expect(parsed(text).groups['Needs a plan'][0]?.waiting).toBe(
      'Waits on `a \\| b` merging',
    )
  })
})

describe('parseBoard under wave headings', () => {
  const TABLE = [
    '',
    '| Task | Touches | Launch | Waiting on |',
    '| ---- | ------- | ------ | ---------- |',
  ]

  function upNext(text: string): (readonly [string, string | undefined])[] {
    return parsed(text).groups['Up next'].map(
      (row) => [row.stem, row.waiting] as const,
    )
  }

  it('should open each note with the wave its heading names', () => {
    const text = board(
      '## Up next',
      '',
      '### Wave 1',
      ...TABLE,
      '| [One](one.md) |  |  | Ready |',
      '',
      '### Wave 2',
      ...TABLE,
      '| [Two](two.md) |  |  | After one |',
      '',
      '### Not in a wave',
      ...TABLE,
      '| [Three](three.md) |  |  | Held |',
    )

    expect(upNext(text)).toEqual([
      ['one', 'Wave 1. Ready'],
      ['two', 'Wave 2. After one'],
      ['three', 'Held'],
    ])
    expect(parsed(text).notes['Up next']).toEqual([])
  })

  it('should take the heading over a wave the cell opens with', () => {
    const text = board(
      '## Up next',
      '',
      '### Wave 1',
      ...TABLE,
      '| [One](one.md) |  |  | Wave 4. Ready |',
    )

    expect(upNext(text)).toEqual([['one', 'Wave 1. Ready']])
  })

  it('should keep another H3 as a note and end the wave above it', () => {
    const text = board(
      '## Up next',
      '',
      '### Wave 1',
      ...TABLE,
      '| [One](one.md) |  |  | Ready |',
      '',
      '### Waiting for the design',
      ...TABLE,
      '| [Two](two.md) |  |  | The mark |',
      '| [Three](three.md) |  |  | Wave 2. The mark |',
    )

    expect(upNext(text)).toEqual([
      ['one', 'Wave 1. Ready'],
      ['two', 'The mark'],
      ['three', 'Wave 2. The mark'],
    ])
    expect(parsed(text).notes['Up next']).toEqual([
      '### Waiting for the design',
    ])
  })

  it('should keep a wave heading outside Up next as a note', () => {
    const text = board(
      '## Up next',
      '',
      '### Wave 1',
      '',
      '## Needs a plan',
      '',
      '### Wave 2',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '| [One](one.md) | Not planned yet |',
    )

    expect(parsed(text).groups['Needs a plan'][0]?.waiting).toBe(
      'Not planned yet',
    )
    expect(parsed(text).notes['Needs a plan']).toEqual(['### Wave 2'])
  })
})

describe('touchesCell', () => {
  it('should count one file under its folder', () => {
    expect(touchesCell(['src/tasks/board.ts'])).toBe(
      '1 file under `src/tasks/`',
    )
  })

  it('should name one folder for paths sharing it, two segments deep', () => {
    expect(
      touchesCell([
        'claude/skills/task-create/SKILL.md',
        'claude/skills/task-create/references/board.md',
      ]),
    ).toBe('2 files under `claude/skills/`')
  })

  it('should name the two fullest folders and count the rest', () => {
    expect(
      touchesCell([
        'docs/a.md',
        'src/tasks/a.ts',
        'src/tasks/b.ts',
        'src/hooks/c.ts',
        'claude/skills/x/SKILL.md',
      ]),
    ).toBe('5 files under `src/tasks/`, `docs/`, and 2 more')
  })

  it('should name no folder for root files alone', () => {
    expect(touchesCell(['package.json', 'tsconfig.json'])).toBe('2 files')
  })

  it('should read empty for a plan declaring nothing', () => {
    expect(touchesCell([])).toBe('')
    expect(
      touchesCell([], [{ label: 'one', target: '../plans/feature-one.md' }]),
    ).toBe('')
  })

  it('should link the count to the only plan', () => {
    const plans = [{ label: 'one', target: '../plans/feature-one.md' }]

    expect(touchesCell(['src/tasks/board.ts'], plans)).toBe(
      '[1 file](../plans/feature-one.md) under `src/tasks/`',
    )
    expect(touchesCell(['package.json', 'tsconfig.json'], plans)).toBe(
      '[2 files](../plans/feature-one.md)',
    )
  })

  it('should keep the count plain and name each of several plans after it', () => {
    const plans = [
      { label: 'one', target: '../plans/feature-one.md' },
      { label: 'two', target: '../plans/feature-two.md' },
    ]

    expect(touchesCell(['src/tasks/board.ts'], plans)).toBe(
      '1 file under `src/tasks/` in [one](../plans/feature-one.md), [two](../plans/feature-two.md)',
    )
  })
})

describe('deriveCells', () => {
  it('should take the title from the H1 and link each live plan by its slug', async () => {
    await seedPlan('one', ['src/a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One thing', plans: ['one'] })

    expect(await deriveCells(ROOT, { stem: 'v1.0-one', label: 'old' })).toEqual(
      {
        task: '[v1.0: One thing](v1.0-one.md)',
        touches: '[1 file](../plans/feature-one.md) under `src/`',
        plan: '[one](../plans/feature-one.md)',
        paths: ['src/a.ts'],
      },
    )
  })

  it('should count the union of a sliced task in line order once each', async () => {
    await seedPlan('first', ['src/a.ts', 'src/b.ts'])
    await seedPlan('second', ['src/b.ts', 'docs/c.md', 'src/d.ts'])
    await seedTask('v1.0-one', { plans: ['first', 'second'] })

    const cells = await deriveCells(ROOT, { stem: 'v1.0-one', label: '' })

    expect(cells.touches).toBe(
      '4 files under `src/`, `docs/` in [first](../plans/feature-first.md), [second](../plans/feature-second.md)',
    )
    expect(cells.paths).toEqual([
      'src/a.ts',
      'src/b.ts',
      'docs/c.md',
      'src/d.ts',
    ])
    expect(cells.plan).toBe(
      '[first](../plans/feature-first.md), [second](../plans/feature-second.md)',
    )
  })

  it('should link the live plan alone when the task also cites an archived one', async () => {
    await seedPlan('live', ['src/a.ts'])
    const archive = recordDir(ROOT, 'plans', 'archive')
    mkdirSync(archive, { recursive: true })
    await writeFile(join(archive, 'feature-done.md'), '# Feature: done\n')
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      '# v1.0: One\n\nPlan: [done](../plans/archive/feature-done.md), [live](../plans/feature-live.md)\n',
    )

    const cells = await deriveCells(ROOT, { stem: 'v1.0-one', label: '' })

    expect(cells.touches).toBe(
      '[1 file](../plans/feature-live.md) under `src/`',
    )
  })

  it('should derive no plan and no files from an archived plan', async () => {
    const archive = recordDir(ROOT, 'plans', 'archive')
    mkdirSync(archive, { recursive: true })
    await writeFile(join(archive, 'feature-one.md'), '# Feature: one\n')
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      '# v1.0: One\n\nPlan: [feature-one](../plans/archive/feature-one.md)\n',
    )

    const cells = await deriveCells(ROOT, { stem: 'v1.0-one', label: '' })

    expect(cells).toEqual({
      task: '[v1.0: One](v1.0-one.md)',
      touches: '',
      plan: '',
      paths: [],
    })
  })

  it('should name the worker in the session cell when a reviewer is recorded after it', async () => {
    await seedPlan('one', ['src/a.ts'])
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-one](../plans/feature-one.md)',
        'Sessions: worker-one (22222222-2222-4222-8222-222222222222), reviewer-one (33333333-3333-4333-8333-333333333333)',
        '',
      ].join('\n'),
    )

    const cells = await deriveCells(ROOT, { stem: 'v1.0-one', label: '' })

    expect(cells.session).toBe('worker-one')
  })

  it('should keep the row label when the task file is gone', async () => {
    expect(
      await deriveCells(ROOT, { stem: 'v1.0-gone', label: 'v1.0: Gone' }),
    ).toEqual({
      task: '[v1.0: Gone](v1.0-gone.md)',
      touches: '',
      plan: '',
      paths: [],
    })
  })
})

describe('renderBoard', () => {
  it('should render one clean table per group from a broken board', async () => {
    await seedPlan('one', ['src/a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedTask('v1.1-two', { title: 'v1.1: Two' })
    const text = board(
      '## Run now',
      '',
      '| Task | Touches | Plan |',
      '| ---- | ------- | ---- |',
      '| [v1.0: One](v1.0-one.md) | `stale.ts` | [one](../plans/feature-one.md) |',
      '',
      '## Needs a plan',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '',
      '| [v1.1: Two](v1.1-two.md) | Not planned yet |',
    )

    expect(await renderBoard(ROOT, parsed(text))).toBe(
      [
        ...FRONTMATTER,
        '',
        '## In flight',
        '',
        '| Task | Touches | Session |',
        '| ---- | ------- | ------- |',
        '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) under `src/` | no session recorded |',
        '',
        '## Up next',
        '',
        '| Task | Touches | Launch | Waiting on |',
        '| ---- | ------- | ------ | ---------- |',
        '',
        '## Needs a plan',
        '',
        '| Task | Waiting on |',
        '| ---- | ---------- |',
        '| [v1.1: Two](v1.1-two.md) | Not planned yet |',
        '',
      ].join('\n'),
    )
  })

  it('should keep a section that is not a group after the tables', async () => {
    const text = board('## Notes', '', 'Kept as written.', '')

    const rendered = await renderBoard(ROOT, parsed(text))

    expect(rendered.endsWith('## Notes\n\nKept as written.\n')).toBe(true)
  })

  it('should round trip a board it rendered', async () => {
    await seedTask('v1.1-two', { title: 'v1.1: Two' })
    const text = board(
      '## Needs a plan',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '| [v1.1: Two](v1.1-two.md) | Not planned yet |',
    )
    const once = await renderBoard(ROOT, parsed(text))

    expect(await renderBoard(ROOT, parsed(once))).toBe(once)
  })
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

const UP_NEXT = [
  '## Up next',
  '',
  '| Task | Touches | Waiting on |',
  '| ---- | ------- | ---------- |',
]

const RUN_NOW_ONE = [
  '## Run now',
  '',
  '| Task | Touches | Plan |',
  '| ---- | ------- | ---- |',
  '| [v1.0: One](v1.0-one.md) | 1 file | [one](../plans/feature-one.md) |',
]

const IN_FLIGHT = [
  '## In flight',
  '',
  '| Task | Touches | Session |',
  '| ---- | ------- | ------- |',
]

describe('placeTask', () => {
  it('should move a parked file back beside the board', async () => {
    await seedPlan('one', ['src/a.ts'])
    await seedTask('v1.0-one', { plans: ['one'] })
    await seedBoard(...UP_NEXT)
    await moveToBacklog(ROOT, 'v1.0-one')

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
      waiting: 'Planned',
    })

    expect(outcome).toMatchObject({ ok: true, from: 'backlog', backlog: true })
    expect(existsSync(loosePath('v1.0-one'))).toBe(true)
    expect(existsSync(parkedPath('v1.0-one'))).toBe(false)
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0-one: A task](v1.0-one.md) | [1 file](../plans/feature-one.md)',
    )
  })

  it('should leave a parked file where it is when the group refuses the row', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)
    await moveToBacklog(ROOT, 'v1.0-one')

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
      waiting: 'Planned',
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'group-rule' })
    expect(existsSync(parkedPath('v1.0-one'))).toBe(true)
  })

  it('should place a backlog task and remove its backlog line in the same call', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)
    await writeFile(
      backlogPath(ROOT),
      '# Backlog\n\n- [v1.0: One](v1.0-one.md)\n',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'Not planned yet',
    })

    expect(outcome).toMatchObject({ ok: true, from: 'backlog', backlog: true })
    expect(await readFile(backlogPath(ROOT), 'utf8')).toBe('# Backlog\n\n')
    expect(await stemsUnder('Needs a plan')).toEqual(['v1.0-one'])
  })

  it('should place a row before a named sibling', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.1: Two](v1.1-two.md) | Not planned yet |',
    )

    await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'Not planned yet, leads the group',
      position: { before: 'v1.1-two' },
    })

    expect(await stemsUnder('Needs a plan')).toEqual(['v1.0-one', 'v1.1-two'])
  })

  it('should keep a row at its position when a same-group edit names none', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | old blocker |',
      '| [v1.1: Two](v1.1-two.md) | other |',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'new blocker, leads the group',
    })

    expect(outcome).toMatchObject({ ok: true, position: 1, kept: true })
    expect(await stemsUnder('Needs a plan')).toEqual(['v1.0-one', 'v1.1-two'])
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain('new blocker')
  })

  it('should still move a same-group row when a position is named', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | old blocker, sits below v1.1 |',
      '| [v1.1: Two](v1.1-two.md) | other |',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      position: { at: 'bottom' },
    })

    expect(outcome).toMatchObject({ ok: true, position: 2 })
    expect(outcome.ok && outcome.kept).toBeUndefined()
    expect(await stemsUnder('Needs a plan')).toEqual(['v1.1-two', 'v1.0-one'])
  })

  it('should give a row leaving In flight its Launch cell from its pick and a worker session', async () => {
    await seedPlan('one', ['a.ts'])
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-one](../plans/feature-one.md)',
        'Sessions: worker-one (22222222-2222-4222-8222-222222222222)',
        '',
        '## Outcomes',
        '',
        '- [ ] it ships',
        '',
      ].join('\n'),
    )
    await seedBoard(
      ...IN_FLIGHT,
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | worker-one (sonnet, medium) |',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
      waiting: 'Planned, not dispatched yet',
    })

    expect(outcome).toMatchObject({ ok: true, launch: 'derived' })
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      'worker, sonnet, medium, background',
    )
  })

  it('should build no Launch cell when the latest session is not a worker, though the row has a pick', async () => {
    await seedPlan('one', ['a.ts'])
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-one](../plans/feature-one.md)',
        'Sessions: planner-one (11111111-1111-4111-8111-111111111111)',
        '',
        '## Outcomes',
        '',
        '- [ ] it ships',
        '',
      ].join('\n'),
    )
    await seedBoard(
      ...IN_FLIGHT,
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | planner-one (sonnet, medium) |',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
      waiting: 'Planned, not dispatched yet',
    })

    expect(outcome).toMatchObject({ ok: true, launch: 'none' })
    expect(await readFile(orderingPath(ROOT), 'utf8')).not.toContain(
      'background',
    )
  })

  it('should build no Launch cell for a row with no pick and report none', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | Not planned yet |',
    )

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
      waiting: 'Planned, not dispatched yet',
    })

    expect(outcome).toMatchObject({ ok: true, launch: 'none' })
    expect(await readFile(orderingPath(ROOT), 'utf8')).not.toContain(
      'background',
    )
  })

  it('should ask for a blocker when the group carries one and the row has none', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan')

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should refuse a sibling the group does not hold', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'Not planned yet',
      position: { after: 'v9.9-nobody' },
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should refuse a task with no file', async () => {
    await seedBoard(...NEEDS_A_PLAN)

    const outcome = await placeTask(ROOT, 'v1.0-gone', 'Needs a plan', {
      waiting: 'Not planned yet',
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'no-match' })
  })

  it('should refuse a board holding a row it cannot read and leave it unwritten', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN, '| a loose note | nothing |')
    const before = await readFile(orderingPath(ROOT), 'utf8')

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'Not planned yet',
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'unreadable-row' })
    expect(await readFile(orderingPath(ROOT), 'utf8')).toBe(before)
  })

  it('should lose no row when two calls write the board at once', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(...NEEDS_A_PLAN)

    const outcomes = await Promise.all([
      placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        waiting: 'opens the group',
      }),
      placeTask(ROOT, 'v1.1-two', 'Needs a plan', {
        waiting: 'closes the group',
      }),
    ])
    const landed = await stemsUnder('Needs a plan')

    expect(
      outcomes.map((outcome) =>
        outcome.ok ? landed.includes(outcome.stem) : outcome.reason,
      ),
    ).not.toContain(false)
  })

  it('should create the ordering file for the first row on a board carrying none', async () => {
    await seedTask('v1.0-one', { title: 'v1.0: One' })

    const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
      waiting: 'Not planned',
    })

    const text = await readFile(orderingPath(ROOT), 'utf8')
    expect(outcome).toMatchObject({ ok: true, position: 1, from: undefined })
    expect(text).toMatch(/^---\ntitle: Priority\n/)
    expect(text).toContain('| [v1.0: One](v1.0-one.md) | Not planned |')
  })

  it('should land both rows when two calls create the board at once', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')

    const outcomes = await Promise.all([
      placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        waiting: 'opens the group',
      }),
      placeTask(ROOT, 'v1.1-two', 'Needs a plan', {
        waiting: 'closes the group',
      }),
    ])

    expect(outcomes).toMatchObject([{ ok: true }, { ok: true }])
    expect((await stemsUnder('Needs a plan')).toSorted()).toEqual([
      'v1.0-one',
      'v1.1-two',
    ])
  })

  it('should leave no ordering file behind a refused place on a board carrying none', async () => {
    await seedTask('v1.0-one')

    const outcome = await placeTask(ROOT, 'v1.0-one', 'In flight')

    expect(outcome).toMatchObject({ ok: false, reason: 'group-rule' })
    expect(existsSync(orderingPath(ROOT))).toBe(false)
  })

  describe('refuses', () => {
    it('an In flight row whose task cites no plan, on plan-unstated', async () => {
      await seedTask('v1.0-one')
      await seedBoard(...NEEDS_A_PLAN)

      const outcome = await placeTask(ROOT, 'v1.0-one', 'In flight')

      expect(outcome).toMatchObject({
        ok: false,
        reason: 'group-rule',
        detail: expect.arrayContaining(['plan-unstated']),
      })
    })

    it('an In flight row whose plan lists no file, on touches-unstated', async () => {
      await seedPlan('one', [])
      await seedTask('v1.0-one', { plans: ['one'] })
      await seedBoard(...NEEDS_A_PLAN)

      const outcome = await placeTask(ROOT, 'v1.0-one', 'In flight')

      expect(outcome).toMatchObject({
        ok: false,
        reason: 'group-rule',
        detail: ['touches-unstated'],
      })
    })

    it('an Up next row whose plan is archived, on plan-absent', async () => {
      const archive = recordDir(ROOT, 'plans', 'archive')
      mkdirSync(archive, { recursive: true })
      await writeFile(join(archive, 'feature-one.md'), '# Feature: one\n')
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await writeFile(
        join(tasksDir(ROOT), 'v1.0-one.md'),
        '# v1.0: One\n\nPlan: [feature-one](../plans/archive/feature-one.md)\n',
      )
      await seedBoard(...UP_NEXT)

      const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
        waiting: 'Planned',
      })

      expect(outcome).toMatchObject({
        ok: false,
        reason: 'group-rule',
        detail: ['plan-absent'],
      })
    })

    it('a Needs a plan row whose plan is live, on plan-parked', async () => {
      await seedPlan('one', ['a.ts'])
      await seedTask('v1.0-one', { plans: ['one'] })
      await seedBoard(...NEEDS_A_PLAN)

      const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        waiting: 'Not planned yet',
      })

      expect(outcome).toMatchObject({
        ok: false,
        reason: 'group-rule',
        detail: ['plan-parked'],
        message: expect.stringContaining('canon tasks block'),
      })
    })
  })

  describe('an unranked row under Needs a plan', () => {
    async function seedSibling(): Promise<void> {
      await seedTask('v1.0-one')
      await seedTask('v1.1-two')
      await seedBoard(
        ...NEEDS_A_PLAN,
        '| [v1.1: Two](v1.1-two.md) | Not planned, leads the group |',
      )
    }

    it.each([
      ['at the bottom', { at: 'bottom' }, 'Follows v1.1'],
      ['at the top', { at: 'top' }, 'Precedes v1.1'],
    ] as const)(
      'should refuse a row placed %s, suggest the words, and write nothing',
      async (_, position, words) => {
        await seedSibling()
        const before = await readFile(orderingPath(ROOT), 'utf8')

        const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
          waiting: 'Not planned yet',
          position,
        })

        expect(outcome).toMatchObject({
          ok: false,
          reason: 'unranked',
          detail: [words],
          message: expect.stringContaining(words),
        })
        expect(await readFile(orderingPath(ROOT), 'utf8')).toBe(before)
      },
    )

    it('should suggest words the board check accepts beside a task with no phase label', async () => {
      await seedTask('v1.0-one')
      await seedTask('loose')
      await seedBoard(
        ...NEEDS_A_PLAN,
        '| [Loose](loose.md) | Not planned, leads the group |',
      )

      const refused = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        waiting: 'Not planned yet',
      })
      const words = refused.ok ? '' : refused.detail.join('')
      const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        waiting: `Not planned yet. ${words}`,
      })
      const checked = await validateBoard(ROOT)

      expect(words).toBe('Follows the row above')
      expect(outcome).toMatchObject({ ok: true, position: 2 })
      expect(
        checked.ok && checked.findings.map((finding) => finding.kind),
      ).not.toContain('row-unranked')
    })

    it('should test the kept cell of a row that only moves', async () => {
      await seedTask('v1.0-one')
      await seedTask('v1.1-two')
      await seedBoard(
        ...NEEDS_A_PLAN,
        '| [v1.0: One](v1.0-one.md) | Not planned yet |',
        '| [v1.1: Two](v1.1-two.md) | Not planned, closes the group |',
      )

      const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
        position: { at: 'bottom' },
      })

      expect(outcome).toMatchObject({
        ok: false,
        reason: 'unranked',
        detail: ['Follows v1.1'],
      })
    })

    it.each(['Not planned, second here', 'Not planned. Last'])(
      'should accept a cell giving its place by number, as in "%s"',
      async (waiting) => {
        await seedSibling()

        const outcome = await placeTask(ROOT, 'v1.0-one', 'Needs a plan', {
          waiting,
        })

        expect(outcome).toMatchObject({ ok: true, position: 2 })
      },
    )

    it('should ask no rank of a row placed beside another under Up next', async () => {
      await seedPlan('one', ['a.ts'])
      await seedPlan('two', ['b.ts'])
      await seedTask('v1.0-one', { plans: ['one'] })
      await seedTask('v1.1-two', { plans: ['two'] })
      await seedBoard(
        ...UP_NEXT,
        '| [v1.1: Two](v1.1-two.md) | `b.ts` | Planned |',
      )

      const outcome = await placeTask(ROOT, 'v1.0-one', 'Up next', {
        waiting: 'Planned',
      })

      expect(outcome).toMatchObject({ ok: true, position: 2 })
    })
  })
})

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

  it('should be named and finished when the parked file still holds its row', async () => {
    await seedTask(TASK)
    await seedBoard(...NEEDS_A_PLAN, ROW)
    mkdirSync(backlogDir(ROOT))
    await rename(loosePath(TASK), parkedPath(TASK))
    expect(await subjects()).toContain(TASK)

    const outcome = await moveToBacklog(ROOT, TASK)

    expect(outcome).toMatchObject({ ok: true, from: 'Needs a plan' })
    expect(await subjects()).toEqual([])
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
    await seedTask(TASK)
    await seedBoard(...NEEDS_A_PLAN)
    expect(await subjects()).toEqual([TASK])

    await placeTask(ROOT, TASK, 'Needs a plan', { waiting: 'Not planned' })

    expect(await subjects()).toEqual([])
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

describe('promoteTask', () => {
  it('should move an Up next row to the bottom of In flight and drop its blocker', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(
      ...UP_NEXT,
      '| [v1.0: One](v1.0-one.md) | `a.ts` | Planned, not dispatched yet |',
    )

    const outcome = await promoteTask(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({
      ok: true,
      group: 'In flight',
      from: 'Up next',
      position: 1,
    })
    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | no session recorded |',
    )
  })

  it('should carry the Launch pick into the Session cell and leave the Launch cell behind', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(
      ...IN_FLIGHT,
      '',
      '## Up next',
      '',
      '| Task | Touches | Launch | Waiting on |',
      '| ---- | ------- | ------ | ---------- |',
      '| [v1.0: One](v1.0-one.md) | `a.ts` | worker, sonnet, medium, background | Planned, not dispatched yet |',
    )

    await promoteTask(ROOT, 'v1.0-one')

    const text = await readFile(orderingPath(ROOT), 'utf8')
    expect(text).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | no session recorded (sonnet, medium) |',
    )
    expect(text).not.toContain('worker, sonnet')
  })

  it('should name the last session the task records in the Session cell', async () => {
    await seedPlan('one', ['a.ts'])
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-one](../plans/feature-one.md)',
        'Sessions: planner-one (11111111-1111-4111-8111-111111111111), worker-one (22222222-2222-4222-8222-222222222222)',
        '',
        '## Outcomes',
        '',
        '- [ ] it ships',
        '',
      ].join('\n'),
    )
    await seedBoard(
      ...UP_NEXT,
      '| [v1.0: One](v1.0-one.md) | `a.ts` | Planned, not dispatched yet |',
    )

    await promoteTask(ROOT, 'v1.0-one')

    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | worker-one |',
    )
  })

  it('should keep the worker in the Session cell when a reviewer is recorded after it', async () => {
    await seedPlan('one', ['a.ts'])
    mkdirSync(tasksDir(ROOT), { recursive: true })
    await writeFile(
      join(tasksDir(ROOT), 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-one](../plans/feature-one.md)',
        'Sessions: worker-one (22222222-2222-4222-8222-222222222222), reviewer-one (33333333-3333-4333-8333-333333333333)',
        '',
        '## Outcomes',
        '',
        '- [ ] it ships',
        '',
      ].join('\n'),
    )
    await seedBoard(
      ...UP_NEXT,
      '| [v1.0: One](v1.0-one.md) | `a.ts` | Planned, not dispatched yet |',
    )

    await promoteTask(ROOT, 'v1.0-one')

    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) | worker-one |',
    )
  })

  it('should carry a Needs a plan row into Up next as planned', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | Not planned yet |',
    )

    await promoteTask(ROOT, 'v1.0-one')

    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) |  | Planned, not dispatched yet |',
    )
  })

  it('should keep a Needs a plan cell that holds the row for the operator', async () => {
    const held =
      'follows v1.1, housekeeping, never auto-dispatched, launch on the operator’s word'
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(...NEEDS_A_PLAN, `| [v1.0: One](v1.0-one.md) | ${held} |`)

    await promoteTask(ROOT, 'v1.0-one')

    const text = await readFile(orderingPath(ROOT), 'utf8')
    expect(text).toContain(
      `| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) |  | ${held} |`,
    )
    expect(text).not.toContain('Planned, not dispatched yet')
  })

  it('should replace a held cell when the caller passes its own', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { title: 'v1.0: One', plans: ['one'] })
    await seedBoard(
      ...NEEDS_A_PLAN,
      "| [v1.0: One](v1.0-one.md) | launch on the operator's word |",
    )

    await promoteTask(ROOT, 'v1.0-one', { waiting: 'the gate' })

    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | [1 file](../plans/feature-one.md) |  | the gate |',
    )
  })

  describe('warning on a row nothing runs', () => {
    const SESSION = '22222222-2222-4222-8222-222222222222'

    async function seedReadyRow(session?: string): Promise<void> {
      await seedPlan('one', ['a.ts'])
      await seedTask('v1.0-one', { plans: ['one'], session })
      await seedBoard(
        ...UP_NEXT,
        "| [v1.0: One](v1.0-one.md) | `a.ts` | the operator's call |",
      )
    }

    it('should name the undo when the task records no session', async () => {
      await seedReadyRow()

      const outcome = await promoteTask(ROOT, 'v1.0-one')

      expect(outcome).toMatchObject({
        ok: true,
        group: 'In flight',
        unrecorded: true,
        next: `canon tasks place v1.0-one --group up-next --waiting 'the operator'\\''s call'`,
      })
    })

    it('should carry the Launch pick into the undo, override included', async () => {
      await seedPlan('one', ['a.ts'])
      await seedTask('v1.0-one', { plans: ['one'] })
      await seedBoard(
        '## Up next',
        '',
        '| Task | Touches | Launch | Waiting on |',
        '| ---- | ------- | ------ | ---------- |',
        '| [v1.0: One](v1.0-one.md) | `a.ts` | worker, opus, low, hand (operator) | the gate |',
      )

      const outcome = await promoteTask(ROOT, 'v1.0-one')

      expect(outcome).toMatchObject({
        next: "canon tasks place v1.0-one --group up-next --waiting 'the gate' && canon tasks launch v1.0-one --role worker --model opus --effort low --route hand --override",
      })
    })

    it('should warn when the only recorded session has ended', async () => {
      await seedReadyRow(`worker-one (${SESSION})`)

      const outcome = await promoteTask(ROOT, 'v1.0-one', {
        roster: async () => new Set(),
      })

      expect(outcome).toMatchObject({ ok: true, unrecorded: true })
    })

    it('should stay silent when the recorded session is live', async () => {
      await seedReadyRow(`worker-one (${SESSION})`)

      const outcome = await promoteTask(ROOT, 'v1.0-one', {
        roster: async () => new Set([SESSION]),
      })

      expect(outcome).toMatchObject({ ok: true, group: 'In flight' })
      expect(outcome).not.toHaveProperty('unrecorded')
      expect(outcome).not.toHaveProperty('next')
    })

    it('should stay silent on a recorded session when the roster is unreadable', async () => {
      await seedReadyRow(`worker-one (${SESSION})`)

      const outcome = await promoteTask(ROOT, 'v1.0-one', {
        roster: async () => undefined,
      })

      expect(outcome).not.toHaveProperty('unrecorded')
    })

    it('should stay silent on a row moving up to Up next', async () => {
      await seedPlan('one', ['a.ts'])
      await seedTask('v1.0-one', { plans: ['one'] })
      await seedBoard(...NEEDS_A_PLAN, '| [v1.0: One](v1.0-one.md) | a plan |')

      const outcome = await promoteTask(ROOT, 'v1.0-one')

      expect(outcome).toMatchObject({ ok: true, group: 'Up next' })
      expect(outcome).not.toHaveProperty('unrecorded')
    })
  })

  it('should refuse a row already under In flight', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { plans: ['one'] })
    await seedBoard(...RUN_NOW_ONE)

    expect(await promoteTask(ROOT, 'v1.0-one')).toMatchObject({
      ok: false,
      reason: 'top-group',
    })
  })

  it('should refuse a board carrying no ordering file rather than create one', async () => {
    await seedTask('v1.0-one')

    const outcome = await promoteTask(ROOT, 'v1.0-one')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-ordering' })
    expect(existsSync(orderingPath(ROOT))).toBe(false)
  })

  it('should refuse a task with no row', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN)

    expect(await promoteTask(ROOT, 'v1.0-one')).toMatchObject({
      ok: false,
      reason: 'no-row',
    })
  })
})

describe('moveTask', () => {
  it('should reposition a row after a sibling in its group', async () => {
    await seedTask('v1.0-one')
    await seedTask('v1.1-two')
    await seedBoard(
      ...NEEDS_A_PLAN,
      '| [v1.0: One](v1.0-one.md) | first |',
      '| [v1.1: Two](v1.1-two.md) | second |',
    )

    const outcome = await moveTask(ROOT, 'v1.0-one', { after: 'v1.1-two' })

    expect(outcome).toMatchObject({ ok: true, position: 2 })
    expect(await stemsUnder('Needs a plan')).toEqual(['v1.1-two', 'v1.0-one'])
  })

  it('should refuse a row named as its own sibling', async () => {
    expect(
      await moveTask(ROOT, 'v1.0-one', { before: 'v1.0-one' }),
    ).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('blockTask', () => {
  it('should rewrite the blocker in place', async () => {
    await seedTask('v1.0-one', { title: 'v1.0: One' })
    await seedBoard(...NEEDS_A_PLAN, '| [v1.0: One](v1.0-one.md) | old |')

    await blockTask(ROOT, 'v1.0-one', 'the gate merging')

    expect(await readFile(orderingPath(ROOT), 'utf8')).toContain(
      '| [v1.0: One](v1.0-one.md) | the gate merging |',
    )
  })

  it('should accept 120 rendered characters whose raw cell runs past it', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN, '| [v1.0: One](v1.0-one.md) | old |')
    const cell = `[v1.1](v1.1-a-long-sibling-task-name.md) ${'x'.repeat(115)}`

    expect(await blockTask(ROOT, 'v1.0-one', cell)).toMatchObject({ ok: true })
  })

  it('should refuse 121 rendered characters', async () => {
    await seedTask('v1.0-one')
    await seedBoard(...NEEDS_A_PLAN, '| [v1.0: One](v1.0-one.md) | old |')

    expect(await blockTask(ROOT, 'v1.0-one', 'x'.repeat(121))).toMatchObject({
      ok: false,
      reason: 'cell-long',
    })
  })

  it('should refuse a row under Run now, which carries no blocker', async () => {
    await seedPlan('one', ['a.ts'])
    await seedTask('v1.0-one', { plans: ['one'] })
    await seedBoard(...RUN_NOW_ONE)

    expect(await blockTask(ROOT, 'v1.0-one', 'anything')).toMatchObject({
      ok: false,
      reason: 'no-column',
    })
  })
})

describe('rewriteNotes', () => {
  const ROWS = board(
    '## Up next',
    '',
    '| Task | Touches | Launch | Waiting on |',
    '| --- | --- | --- | --- |',
    '| [one](one.md) |  |  | Wave 1. Ready |',
    '| [two](two.md) |  |  | Wave 1. Also ready |',
    '',
  )
  const text = () => readFile(orderingPath(ROOT), 'utf8')

  beforeEach(async () => {
    await seedTask('one')
    await seedTask('two')
    await writeFile(orderingPath(ROOT), ROWS)
  })

  it('should rewrite several cells in one write', async () => {
    const outcome = await rewriteNotes(ROOT, async () => ({
      changed: [
        { stem: 'one', old: 'Wave 1. Ready', new: 'Wave 2. Ready' },
        { stem: 'two', old: 'Wave 1. Also ready', new: 'Wave 3. Also ready' },
      ],
    }))

    expect(outcome).toMatchObject({ ok: true, written: true })
    expect(
      parsed(await text()).groups['Up next'].map((row) => row.waiting),
    ).toEqual(['Wave 2. Ready', 'Wave 3. Also ready'])
  })

  it('should write no row and name the one whose cell runs past the cap', async () => {
    const outcome = await rewriteNotes(ROOT, async () => ({
      changed: [
        { stem: 'one', old: 'Wave 1. Ready', new: 'Wave 2. Ready' },
        { stem: 'two', old: 'Wave 1. Also ready', new: 'x'.repeat(121) },
      ],
    }))

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'cell-long',
      detail: ['two'],
    })
    expect(outcome).toHaveProperty('message', expect.stringContaining('two'))
    expect(await text()).toBe(ROWS)
  })

  it('should leave the file as it was when no cell changed', async () => {
    const outcome = await rewriteNotes(ROOT, async () => ({ changed: [] }))

    expect(outcome).toMatchObject({ ok: true, written: false })
    expect(await text()).toBe(ROWS)
  })

  it('should refuse when a hand edit lands while the notes are worked out', async () => {
    const edited = ROWS.replace('Also ready', 'Edited by hand')

    const outcome = await rewriteNotes(ROOT, async () => {
      await writeFile(orderingPath(ROOT), edited)
      return {
        changed: [{ stem: 'one', old: 'Wave 1. Ready', new: 'Wave 2. Ready' }],
      }
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'board-changed' })
    expect(await text()).toBe(edited)
  })

  it('should keep both writes when a block call races it', async () => {
    const [rewritten, blocked] = await Promise.all([
      rewriteNotes(ROOT, async () => ({
        changed: [{ stem: 'one', old: 'Wave 1. Ready', new: 'Wave 2. Ready' }],
      })),
      blockTask(ROOT, 'two', 'Wave 1. Held'),
    ])

    expect([rewritten.ok, blocked.ok]).toEqual([true, true])
    expect(
      parsed(await text()).groups['Up next'].map((row) => row.waiting),
    ).toEqual(['Wave 1. Held', 'Wave 2. Ready'])
  })
})

describe('a board numbering its waves', () => {
  const HEADER = [
    '| Task | Touches | Launch | Waiting on |',
    '| ---- | ------- | ------ | ---------- |',
  ]
  const STEMS = ['one', 'two', 'three', 'four'] as const
  /** Four rows as a board written before the headings held them, out of wave order. */
  const OLD_FORM = [
    '## Up next',
    '',
    ...HEADER,
    '| [one](one.md) |  |  | Held |',
    '| [two](two.md) |  | worker, opus, high, background | Wave 10. Later |',
    '| [three](three.md) |  |  | Wave 2. First |',
    '| [four](four.md) |  |  | Wave 10. Also later |',
  ]

  beforeEach(async () => {
    for (const stem of STEMS) await seedTask(stem, { title: stem })
  })

  /** The Up next section as the file holds it, from its heading to the next group. */
  async function drawn(): Promise<string[]> {
    const text = await readFile(orderingPath(ROOT), 'utf8')
    const lines = text.split('\n')
    return lines.slice(
      lines.indexOf('## Up next') + 2,
      lines.indexOf('## Needs a plan') - 1,
    )
  }

  it('should draw an old board with a table per wave and lose no row', async () => {
    await seedBoard(...OLD_FORM)

    await rerenderRow(ROOT, 'one')

    expect(await drawn()).toEqual([
      '### Wave 2',
      '',
      ...HEADER,
      '| [three](three.md) |  |  | First |',
      '',
      '### Wave 10',
      '',
      ...HEADER,
      '| [two](two.md) |  | worker, opus, high, background | Later |',
      '| [four](four.md) |  |  | Also later |',
      '',
      '### Not in a wave',
      '',
      ...HEADER,
      '| [one](one.md) |  |  | Held |',
    ])
  })

  it('should write the same file on a second write', async () => {
    await seedBoard(...OLD_FORM)
    await rerenderRow(ROOT, 'one')
    const once = await readFile(orderingPath(ROOT), 'utf8')

    await rerenderRow(ROOT, 'one')

    expect(await readFile(orderingPath(ROOT), 'utf8')).toBe(once)
  })

  it('should draw one plain table when no row has a wave', async () => {
    const rows = [
      '| [one](one.md) |  |  | Held |',
      '| [two](two.md) |  |  | After Wave 2. lands |',
    ]
    await seedBoard('## Up next', '', ...HEADER, ...rows)

    await rerenderRow(ROOT, 'one')

    expect(await drawn()).toEqual([...HEADER, ...rows])
  })

  it('should go back to one plain table once the last wave empties', async () => {
    await seedBoard(...OLD_FORM)

    for (const stem of ['two', 'three', 'four']) {
      await blockTask(ROOT, stem, 'Held')
    }

    expect(await drawn()).toEqual([
      ...HEADER,
      '| [four](four.md) |  |  | Held |',
      '| [three](three.md) |  |  | Held |',
      '| [one](one.md) |  |  | Held |',
      '| [two](two.md) |  | worker, opus, high, background | Held |',
    ])
  })

  it('should drop the heading of a wave an archive emptied', async () => {
    await seedBoard(...OLD_FORM)
    await rerenderRow(ROOT, 'one')
    const { text } = removePriorityRow(
      await readFile(orderingPath(ROOT), 'utf8'),
      'three',
    )
    await writeFile(orderingPath(ROOT), text)

    await rerenderRow(ROOT, 'one')

    expect((await drawn()).filter((line) => line.startsWith('### '))).toEqual([
      '### Wave 10',
      '### Not in a wave',
    ])
  })

  it('should move a row under the heading its typed note names', async () => {
    await seedBoard(...OLD_FORM)

    const outcome = await blockTask(ROOT, 'one', 'Wave 2. Ready')

    expect(outcome).toMatchObject({ ok: true, position: 1 })
    expect((await drawn()).slice(0, 6)).toEqual([
      '### Wave 2',
      '',
      ...HEADER,
      '| [one](one.md) |  |  | Ready |',
      '| [three](three.md) |  |  | First |',
    ])
  })

  it('should keep the wave of a row moved above one in another', async () => {
    await seedBoard(...OLD_FORM)

    const outcome = await moveTask(ROOT, 'four', { before: 'three' })

    expect(outcome).toMatchObject({ ok: true, position: 3 })
    expect(await stemsUnder('Up next')).toEqual(['three', 'two', 'four', 'one'])
  })

  it('should report where a row given no position lands when its wave changes', async () => {
    await seedPlan('one', ['src/a.ts'])
    await seedTask('one', { title: 'one', plans: ['one'] })
    await seedBoard(...OLD_FORM)

    const outcome = await placeTask(ROOT, 'one', 'Up next', {
      waiting: 'Wave 2. Ready',
    })

    expect(outcome).toMatchObject({ ok: true, position: 1 })
    expect(outcome).not.toHaveProperty('kept')
  })

  it('should keep a note and another H3 above the waves as written', async () => {
    await seedBoard(
      ...OLD_FORM,
      '',
      '### Waiting for the design',
      '',
      'Ask before these.',
    )

    await rerenderRow(ROOT, 'one')

    expect((await drawn()).slice(0, 4)).toEqual([
      '### Waiting for the design',
      'Ask before these.',
      '',
      '### Wave 2',
    ])
  })
})
