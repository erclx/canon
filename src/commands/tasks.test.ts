import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readBoard } from '@/tasks/validate'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const CLI = join(REPO_ROOT, 'src', 'cli.ts')
const RUN_TIMEOUT_MS = 30_000

/**
 * Spawns the CLI rather than importing the action, because a refusal reports
 * through `process.exitCode` and an in-process call would set it on the test
 * runner.
 */
async function runCloses(
  root: string,
  args: string[],
): Promise<Record<string, unknown>> {
  const result = await execa(
    process.execPath,
    [CLI, 'tasks', 'closes', '--json', '--root', root, ...args],
    { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
  )

  return JSON.parse(result.stdout || result.stderr) as Record<string, unknown>
}

describe('canon tasks validate --live', () => {
  let root: string

  /** An empty PATH reaches neither `gh` nor `git`, which is the offline run. */
  async function runValidate(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'validate', '--json', '--root', root, ...args],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: join(root, 'no-such-bin'), HOME: root },
        extendEnv: false,
      },
    )

    return {
      exitCode: result.exitCode,
      stderr: result.stderr,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-validate-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    writeFileSync(join(root, '.canon', 'tasks', 'priority.md'), '## Run now\n')
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should carry an unread source on the record and warn, exiting 0', async () => {
    const { exitCode, record, stderr } = await runValidate(['--live'])

    expect(exitCode).toBe(0)
    expect(record.live).toEqual({ sessions: 'unread', pulls: 'unread' })
    expect(stderr).toContain('could not be read')
  })

  it('should read neither source and warn about neither without the flag', async () => {
    const { exitCode, record, stderr } = await runValidate([])

    expect(exitCode).toBe(0)
    expect(record.live).toEqual({ sessions: 'not-asked', pulls: 'not-asked' })
    expect(stderr).not.toContain('could not be read')
  })
})

describe('canon tasks closes with no task or plan named', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-closes-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    writeFileSync(
      join(root, '.canon', 'tasks', 'v1-a.md'),
      [
        '# Task',
        '',
        'Plan: [feature-a-b](../plans/feature-a-b.md)',
        'Issue: #12',
        '',
        '## Outcomes',
        '',
        '- [x] shipped',
        '',
      ].join('\n'),
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should read the task whose plan derives the branch', async () => {
    const record = await runCloses(root, ['--branch', 'feat/a-b'])

    expect(record).toMatchObject({ ok: true, task: 'v1-a', closing: true })
  })

  it('should read the checked-out branch when --branch is absent', async () => {
    await execa('git', ['init', '-b', 'feat/a-b'], { cwd: root })

    const record = await runCloses(root, [])

    expect(record).toMatchObject({ ok: true, task: 'v1-a', closing: true })
  })

  it('should report no-match on a branch nothing owns', async () => {
    const record = await runCloses(root, ['--branch', 'docs/other'])

    expect(record).toMatchObject({ ok: false, reason: 'no-match' })
  })

  it('should still refuse a task and a plan both named', async () => {
    const record = await runCloses(root, ['v1-a', '--plan', 'a-b'])

    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('canon tasks launch effort floor', () => {
  let root: string
  let boardFile: string

  const BOARD = [
    '# Priority',
    '',
    '## Up next',
    '',
    '| Task | Touches | Launch | Waiting on |',
    '| ---- | ------- | ------ | ---------- |',
    '| [v1.0: One](v1.0-one.md) |  |  | the gate |',
    '',
  ].join('\n')

  async function runLaunch(
    model: string,
    effort: string,
    extra: string[] = [],
  ) {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'tasks',
        'launch',
        'v1.0-one',
        '--role',
        'worker',
        '--model',
        model,
        '--effort',
        effort,
        '--route',
        'background',
        '--json',
        '--root',
        root,
        ...extra,
      ],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    return {
      exitCode: result.exitCode,
      record: JSON.parse(result.stdout || result.stderr) as Record<
        string,
        unknown
      >,
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-launch-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    writeFileSync(
      join(root, '.canon', 'tasks', 'v1.0-one.md'),
      '# v1.0: One\n\n## Outcomes\n\n- [ ] it ships\n',
    )
    boardFile = join(root, '.canon', 'tasks', 'priority.md')
    writeFileSync(boardFile, BOARD)
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it.each(['opus', 'sonnet'])(
    'should refuse low on %s and leave the board untouched',
    async (model) => {
      const { exitCode, record } = await runLaunch(model, 'low')

      expect(exitCode).toBe(1)
      expect(record).toMatchObject({ ok: false, reason: 'effort-floor' })
      expect(readFileSync(boardFile, 'utf8')).toBe(BOARD)
    },
  )

  it('should write low on opus when the operator overrides', async () => {
    const { exitCode, record } = await runLaunch('opus', 'low', ['--override'])

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({ ok: true })
    expect(readFileSync(boardFile, 'utf8')).toContain(
      'worker, opus, low, background (operator)',
    )
  })

  it('should write low on fable with no override', async () => {
    const { exitCode } = await runLaunch('fable', 'low')

    expect(exitCode).toBe(0)
    expect(readFileSync(boardFile, 'utf8')).toContain(
      'worker, fable, low, background',
    )
  })

  it('should refuse a bad effort as bad-input ahead of the floor', async () => {
    const { record } = await runLaunch('opus', 'nope')

    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('canon tasks place --group backlog', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-place-'))
    const tasks = join(root, '.canon', 'tasks')
    mkdirSync(tasks, { recursive: true })
    writeFileSync(join(tasks, 'v1.0-one.md'), '# v1.0: One\n')
    writeFileSync(
      join(tasks, 'priority.md'),
      '## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n| [v1.0: One](v1.0-one.md) | the gate |\n',
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  async function runPlace(args: string[]) {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'tasks',
        'place',
        'v1.0-one',
        '--group',
        'backlog',
        '--json',
        '--root',
        root,
        ...args,
      ],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )
    return {
      exitCode: result.exitCode,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  it('should report the backlog as the group, with no position in it', async () => {
    const { exitCode, record } = await runPlace([])

    expect(exitCode).toBe(0)
    expect(record).toEqual({
      ok: true,
      root,
      task: 'v1.0-one',
      path: '.canon/tasks/backlog/v1.0-one.md',
      group: 'backlog',
      from: 'Needs a plan',
      position: null,
      backlog: false,
    })
  })

  it('should refuse a position flag as bad-input', async () => {
    const { exitCode, record } = await runPlace(['--bottom'])

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('canon tasks plan-link --json', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-plan-link-'))
    const tasks = join(root, '.canon', 'tasks')
    const plans = join(root, '.canon', 'plans')
    mkdirSync(tasks, { recursive: true })
    mkdirSync(plans, { recursive: true })
    writeFileSync(join(plans, 'feature-one.md'), '# Feature: one\n')
    writeFileSync(
      join(tasks, 'v1.0-one.md'),
      '# v1.0: One\n\n## Outcomes\n\n- [ ] it ships\n',
    )
    writeFileSync(
      join(tasks, 'priority.md'),
      [
        '## In flight',
        '',
        '| Task | Touches | Session |',
        '| ---- | ------- | ------- |',
        '| [v1.0: One](v1.0-one.md) |  | worker-one |',
        '',
      ].join('\n'),
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should report an In flight row as Run now, the value scripts parse', async () => {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'plan-link', 'v1.0-one', 'one', '--json', '--root', root],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    const record = JSON.parse(result.stdout) as {
      board: { moved: boolean; from: string | null }
    }
    expect(record.board).toMatchObject({ moved: false, from: 'Run now' })
  })

  it('should refuse --replace beside --add and leave the line unwritten', async () => {
    const task = join(root, '.canon', 'tasks', 'v1.0-one.md')
    const before = readFileSync(task, 'utf8')

    const result = await execa(
      process.execPath,
      [
        CLI,
        'tasks',
        'plan-link',
        'v1.0-one',
        'one',
        '--add',
        '--replace',
        '--json',
        '--root',
        root,
      ],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
    expect(readFileSync(task, 'utf8')).toBe(before)
  })

  it('should warn on stderr and keep stdout pure JSON for a task with no row', async () => {
    writeFileSync(
      join(root, '.canon', 'tasks', 'priority.md'),
      '## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n',
    )

    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'plan-link', 'v1.0-one', 'one', '--json', '--root', root],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    const record = JSON.parse(result.stdout) as {
      ok: boolean
      board: { next?: string }
    }
    expect(record).toMatchObject({
      ok: true,
      board: {
        next: "canon tasks place v1.0-one --group up-next --waiting 'Planned, not dispatched yet'",
      },
    })
    expect(result.stderr).toContain('canon tasks place v1.0-one')
  })
})

describe('canon tasks fold --json', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-fold-'))
    const tasks = join(root, '.canon', 'tasks')
    mkdirSync(tasks, { recursive: true })
    for (const stem of ['v1.0-one', 'v2.0-two']) {
      writeFileSync(
        join(tasks, `${stem}.md`),
        `# ${stem}\n\n## Outcomes\n\n- [ ] Outcome: ${stem} ships\n`,
      )
    }
    writeFileSync(
      join(tasks, 'priority.md'),
      [
        '## Needs a plan',
        '',
        '| Task | Waiting on |',
        '| ---- | ---------- |',
        '| [v1.0](v1.0-one.md) | A plan |',
        '| [v2.0](v2.0-two.md) | A plan |',
        '| [v3.0](v3.0-three.md) | After v2.0 |',
        '',
      ].join('\n'),
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const runFold = (args: readonly string[]) =>
    execa(
      process.execPath,
      [CLI, 'tasks', 'fold', 'v2.0-two', '--json', '--root', root, ...args],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

  it('should warn of a waiting row on stderr beside a clean record', async () => {
    const result = await runFold(['--into', 'v1.0-one'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      task: 'v2.0-two',
      into: 'v1.0-one',
      waiting: ['v3.0-three'],
      board: { moved: false, from: 'Needs a plan' },
      declined: { to: '.canon/tasks/declined/v2.0-two.md' },
    })
    expect(result.stderr).toContain('canon tasks block v3.0-three')
  })

  it('should warn of what the folded row waited on, naming the call for the lead', async () => {
    const board = join(root, '.canon', 'tasks', 'priority.md')
    writeFileSync(
      board,
      readFileSync(board, 'utf8').replace(
        '(v2.0-two.md) | A plan',
        '(v2.0-two.md) | After v3.0',
      ),
    )

    const result = await runFold(['--into', 'v1.0-one'])

    expect(JSON.parse(result.stdout)).toMatchObject({ waitedOn: 'After v3.0' })
    expect(result.stderr).toContain('After v3.0')
    expect(result.stderr).toContain('canon tasks block v1.0-one')
  })

  it('should refuse a call naming no lead', async () => {
    const result = await runFold([])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
  })
})

describe('canon tasks split --json', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-split-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    mkdirSync(join(root, '.canon', 'plans'), { recursive: true })
    for (const slug of ['a', 'b']) {
      writeFileSync(
        join(root, '.canon', 'plans', `feature-${slug}.md`),
        `# Feature: ${slug}\n\nThe x.ts and y.ts files differ.\n\n## Outcomes\n\n- ${slug} works\n`,
      )
    }
    writeFileSync(
      join(root, '.canon', 'tasks', 'v1.0-one.md'),
      [
        '# v1.0: One',
        '',
        'Plan: [feature-a](../plans/feature-a.md), [feature-b](../plans/feature-b.md)',
        'Issue: #4',
        '',
        '## Outcomes',
        '',
        '- [ ] Outcome: a works',
        '- [ ] Outcome: stray',
        '',
      ].join('\n'),
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const runSplit = (args: readonly string[]) =>
    execa(
      process.execPath,
      [CLI, 'tasks', 'split', 'v1.0-one', '--json', '--root', root, ...args],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

  it('should warn of what is left to settle on stderr beside a clean record', async () => {
    const result = await runSplit([])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      task: 'v1.0-one',
      path: '.canon/tasks/v1.0-one.md',
      kept: '.canon/plans/feature-a.md',
      rows: [
        {
          task: 'v01.1-b',
          path: '.canon/tasks/v01.1-b.md',
          plan: '.canon/plans/feature-b.md',
          action: 'filed',
          outcomes: ['Outcome: b works'],
          line: 'The x.ts and y.ts files differ.',
          lineFaults: ['file-names'],
          board: { placed: false },
        },
      ],
      unplaced: ['Outcome: stray'],
      issues: [4],
      board: { moved: false, from: null },
    })
    expect(result.stderr).toContain('Outcome: stray')
    expect(result.stderr).toContain('#4')
    expect(result.stderr).toContain('names two or more files')
    expect(result.stderr).toContain('canon tasks place v01.1-b')
    expect(result.stderr).toContain('canon tasks place v1.0-one')
  })

  it('should exit 1 with the reason on a plan that is not there', async () => {
    const result = await runSplit(['--keep', 'c'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'no-plan',
    })
  })
})

describe('canon tasks promote with no recorded session', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-promote-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    mkdirSync(join(root, '.canon', 'plans'), { recursive: true })
    writeFileSync(
      join(root, '.canon', 'plans', 'feature-one.md'),
      '# Feature: One\n\n## Files to touch\n\n- `src/one.ts`: why\n',
    )
    writeFileSync(
      join(root, '.canon', 'tasks', 'v1.0-one.md'),
      '# v1.0: One\n\nPlan: [feature-one](../plans/feature-one.md)\n',
    )
    writeFileSync(
      join(root, '.canon', 'tasks', 'priority.md'),
      [
        '# Priority',
        '',
        '## Up next',
        '',
        '| Task | Touches | Launch | Waiting on |',
        '| ---- | ------- | ------ | ---------- |',
        '| [v1.0: One](v1.0-one.md) | 1 file | worker, opus, high, hand | the gate |',
        '',
      ].join('\n'),
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should name the record and the undo on stderr beside a clean record', async () => {
    const undo =
      "canon tasks place v1.0-one --group up-next --waiting 'the gate' && canon tasks launch v1.0-one --role worker --model opus --effort high --route hand"

    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'promote', 'v1.0-one', '--json', '--root', root],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      group: 'Run now',
      unrecorded: true,
      next: undo,
    })
    expect(result.stderr).toContain('canon tasks session <sessionId> v1.0-one')
    expect(result.stderr).toContain(undo)
  })
})

describe('canon tasks from-plan', () => {
  let root: string

  async function runFromPlan(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'from-plan', '--json', '--root', root, ...args],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )
    return {
      exitCode: result.exitCode,
      stderr: result.stderr,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-from-plan-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    mkdirSync(join(root, '.canon', 'plans'), { recursive: true })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should carry the filed task on the record and exit 0', async () => {
    writeFileSync(
      join(root, '.canon', 'plans', 'feature-a.md'),
      '# Feature: A\n\nWhy.\n\n## Outcomes\n\n- It works\n',
    )

    const { exitCode, record } = await runFromPlan(['a', '--issue', '4'])

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({ action: 'filed', stem: 'v01.0-a' })
    expect(
      readFileSync(join(root, '.canon', 'tasks', 'v01.0-a.md'), 'utf8'),
    ).toContain('Issue: #4\n')
  })

  it('should warn on a line naming two files beside the record', async () => {
    writeFileSync(
      join(root, '.canon', 'plans', 'feature-a.md'),
      '# Feature: A\n\nThe x.ts and y.ts files differ.\n\n## Outcomes\n\n- It works\n',
    )

    const { record, stderr } = await runFromPlan(['a'])

    expect(record).toMatchObject({
      line: 'The x.ts and y.ts files differ.',
      lineFaults: ['file-names'],
    })
    expect(stderr).toContain('names two or more files')
  })

  it('should print the line without --json', async () => {
    writeFileSync(
      join(root, '.canon', 'plans', 'feature-a.md'),
      '# Feature: A\n\nRows sit in file order. More.\n\n## Outcomes\n\n- It works\n',
    )

    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'from-plan', 'a', '--root', root],
      { cwd: root, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.stderr).toContain('Rows sit in file order.')
    expect(result.stderr).not.toContain('More.')
  })

  it('should exit 1 with the reason on a plan stating no outcomes', async () => {
    writeFileSync(
      join(root, '.canon', 'plans', 'feature-a.md'),
      '# Feature: A\n',
    )

    const { exitCode, record } = await runFromPlan(['a'])

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'no-outcomes' })
  })
})

describe('canon tasks file', () => {
  let root: string

  async function runFile(
    args: string[],
    input = '`canon tasks list` ignores $ORDER.\n',
  ) {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'tasks',
        'file',
        '--title',
        'Sort the rows',
        '--problem',
        '-',
        ...args,
        '--json',
        '--root',
        root,
      ],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        input,
      },
    )
    return {
      exitCode: result.exitCode,
      stderr: result.stderr,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-file-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    writeFileSync(
      join(root, '.canon', 'tasks', 'index.md'),
      '---\ntitle: Tasks\nsubtitle: One file per task\n---\n',
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should file and place the task, its problem read from stdin', async () => {
    const { exitCode, record } = await runFile([
      '--issue',
      '4',
      '--outcome',
      'One',
      '--outcome',
      'Two',
      '--check',
      'taste it reads right',
      '--group',
      'needs-a-plan',
      '--waiting',
      'the gate',
    ])

    expect(exitCode).toBe(0)
    expect(record).toEqual({
      ok: true,
      stem: 'v01.0-sort-the-rows',
      path: join(root, '.canon', 'tasks', 'v01.0-sort-the-rows.md'),
      outcomes: [
        'Outcome: One',
        'Outcome: Two',
        'Operator check: taste it reads right',
      ],
      group: 'Needs a plan',
      position: 1,
      indexed: true,
      line: '`canon tasks list` ignores $ORDER.',
      root,
    })
    expect(readFileSync(String(record.path), 'utf8')).toContain(
      '\n`canon tasks list` ignores $ORDER.\n',
    )
  })

  it('should warn on a long line on stderr beside a clean record', async () => {
    const problem = `${'a'.repeat(200)}.`

    const { exitCode, record, stderr } = await runFile(
      ['--issue', '4', '--group', 'backlog'],
      problem,
    )

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({ line: problem, lineFaults: ['long'] })
    expect(stderr).toContain('over 200 characters')
    expect(stderr).toContain(join(root, '.canon', 'tasks', 'backlog'))
  })

  it('should print the line without --json', async () => {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'tasks',
        'file',
        '--title',
        'Sort',
        '--problem',
        'Rows sit in file order. More.',
        '--issue',
        '4',
        '--root',
        root,
      ],
      { cwd: root, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.stderr).toContain('Rows sit in file order.')
    expect(result.stderr).not.toContain('More.')
  })

  it('should exit 1 with the reason when no origin is named', async () => {
    const { exitCode, record, stderr } = await runFile([])

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'no-origin' })
    expect(stderr).toContain('--origin')
  })
})

describe('canon tasks finding', () => {
  let root: string
  let task: string

  async function runFinding(args: string[], input?: string) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'finding', 'v1.0-one', ...args, '--json', '--root', root],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS, input },
    )
    return {
      exitCode: result.exitCode,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-finding-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    task = join(root, '.canon', 'tasks', 'v1.0-one.md')
    writeFileSync(task, '# v1.0: One\n')
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should write text read from stdin as given and exit 0', async () => {
    const { exitCode, record } = await runFinding(
      ['-', '--from', 'operator'],
      '`canon sync` drops $HOME\n',
    )

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({ action: 'added', stem: 'v1.0-one', root })
    expect(readFileSync(task, 'utf8')).toMatch(
      /^- \*\*operator, \d{4}-\d\d-\d\d:\*\* `canon sync` drops \$HOME$/m,
    )
  })

  it('should exit 1 with the reason on text over several lines', async () => {
    const { exitCode, record } = await runFinding(
      ['-', '--from', 'operator'],
      'One\nTwo\n',
    )

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('canon tasks outcome --reword', () => {
  let root: string

  function taskText(): string {
    return readFileSync(join(root, '.canon', 'tasks', 'v1.0-one.md'), 'utf8')
  }

  async function runReword(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'outcome', 'v1.0-one', '--json', '--root', root, ...args],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    return JSON.parse(result.stdout || result.stderr) as Record<string, unknown>
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-outcome-reword-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    writeFileSync(
      join(root, '.canon', 'tasks', 'v1.0-one.md'),
      '# v1.0: One\n\n## Outcomes\n\n- [ ] Outcome: placeholder\n- [ ] Outcome: two\n',
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should keep everything after the first equals sign as the text', async () => {
    const record = await runReword(['--reword', '1=a=b reads true'])

    expect(record).toMatchObject({
      ok: true,
      reworded: ['Outcome: a=b reads true'],
    })
    expect(taskText()).toContain('- [ ] Outcome: a=b reads true\n')
  })

  it('should refuse a position named by --reword and --close', async () => {
    const before = taskText()

    const record = await runReword(['--reword', '1=new', '--close', '1'])

    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(taskText()).toBe(before)
  })

  it('should refuse a position reworded twice', async () => {
    const record = await runReword(['--reword', '2=a', '--reword', '2=b'])

    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it.each([
    ['1='],
    ['1=   '],
    ['1=one\ntwo'],
    ['=text'],
    ['x=text'],
    ['1'],
    ['1=Outcome:'],
    ['1=Operator check:  '],
  ])('should refuse the malformed reword %j', async (value) => {
    const before = taskText()

    const record = await runReword(['--reword', value])

    expect(record).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(taskText()).toBe(before)
  })
})

describe('canon tasks waves', () => {
  let root: string

  async function runWaves(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'waves', '--root', root, ...args],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )
    return { exitCode: result.exitCode, stdout: result.stdout }
  }

  const boardText = () =>
    readFileSync(join(root, '.canon', 'tasks', 'priority.md'), 'utf8')

  /** Writes a board of planned Up next rows, each row a stem, its cell, and the one file its plan names. */
  function writeRows(rows: readonly (readonly [string, string, string])[]) {
    for (const [stem, , file] of rows) {
      writeFileSync(
        join(root, '.canon', 'plans', `feature-${stem}.md`),
        `# Feature: ${stem}\n\n## Files to touch\n\n- \`${file}\`: why\n`,
      )
      writeFileSync(
        join(root, '.canon', 'tasks', `${stem}.md`),
        `# ${stem}\n\nPlan: [p](../plans/feature-${stem}.md)\n\n## Outcomes\n\n- [ ] ships\n`,
      )
    }
    const lines = rows.map(
      ([stem, cell]) => `| [${stem}](${stem}.md) | 1 file |  | ${cell} |`,
    )
    writeFileSync(
      join(root, '.canon', 'tasks', 'priority.md'),
      `# Priority\n\n## Up next\n\n| Task | Touches | Launch | Waiting on |\n| --- | --- | --- | --- |\n${lines.join('\n')}\n`,
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-waves-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    mkdirSync(join(root, '.canon', 'plans'), { recursive: true })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should list the live plans sharing a file with --plan and leave the board alone', async () => {
    writeRows([
      ['v1.1-a', 'Wave 1. Ready', 'src/x.ts'],
      ['v1.2-b', "Wave 2. Launch on the operator's word", 'src/x.ts'],
    ])
    const before = boardText()

    const { exitCode, stdout } = await runWaves(['--plan', 'v1.1-a', '--json'])

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      plan: 'feature-v1.1-a',
      shares: [
        { plan: 'feature-v1.2-b', wave: 2, held: true, paths: ['src/x.ts'] },
      ],
    })
    expect(boardText()).toBe(before)
  })

  it('should refuse --plan beside --waves', async () => {
    writeRows([['v1.1-a', 'Wave 1. Ready', 'src/x.ts']])

    const { exitCode, stdout } = await runWaves([
      '--plan',
      'v1.1-a',
      '--waves',
      '2',
      '--json',
    ])

    expect(exitCode).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should split by --most and number the first wave by --first', async () => {
    writeRows([
      ['v1.1-a', 'Wave 1. Ready', 'src/a.ts'],
      ['v1.2-b', 'Wave 1. Ready', 'src/b.ts'],
    ])

    const { exitCode, stdout } = await runWaves([
      '--apply',
      '--most',
      '1',
      '--first',
      '11',
      '--json',
    ])

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      start: 11,
      limit: { most: 1, source: 'typed' },
    })
    expect(readBoard(boardText()).rows.map((row) => row.waiting)).toEqual([
      'Wave 11. Ready',
      'Wave 12. Ready',
    ])
  })

  it.each([
    ['--first without --apply', ['--first', '11']],
    ['--most beside --plan', ['--plan', 'v1.1-a', '--most', '1']],
    ['--first beside --plan', ['--plan', 'v1.1-a', '--first', '11']],
  ])('should refuse %s', async (_, args) => {
    writeRows([['v1.1-a', 'Wave 1. Ready', 'src/a.ts']])

    const { exitCode, stdout } = await runWaves([...args, '--json'])

    expect(exitCode).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should write the split with --apply and report each old and new note', async () => {
    writeRows([
      ['v1.1-a', "Wave 1. Launch on the operator's word", 'src/x.ts'],
      ['v1.2-b', "Wave 1. Launch on the operator's word", 'src/x.ts'],
    ])

    const { exitCode, stdout } = await runWaves([
      '--apply',
      '--waves',
      '2',
      '--json',
    ])

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      written: true,
      changed: [
        {
          stem: 'v1.2-b',
          old: "Wave 1. Launch on the operator's word",
          new: "Wave 2. Launch on the operator's word",
        },
      ],
    })
    expect(readBoard(boardText()).rows.map((row) => row.waiting)).toEqual([
      "Wave 1. Launch on the operator's word",
      "Wave 2. Launch on the operator's word",
    ])
  })

  it('should write no row when one new note runs past the cap', async () => {
    const long = `Ready ${'x'.repeat(110)}`
    writeRows([
      ['v1.1-a', 'Ready', 'src/a.ts'],
      ['v1.2-b', long, 'src/b.ts'],
    ])
    const before = boardText()

    const { exitCode, stdout } = await runWaves(['--apply', '--json'])

    expect(exitCode).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({
      ok: false,
      reason: 'cell-long',
      detail: ['v1.2-b'],
    })
    expect(boardText()).toBe(before)
  })

  it('should refuse --apply beside --plan and write nothing', async () => {
    writeRows([['v1.1-a', 'Ready', 'src/a.ts']])
    const before = boardText()

    const { exitCode, stdout } = await runWaves([
      '--apply',
      '--plan',
      'v1.1-a',
      '--json',
    ])

    expect(exitCode).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(boardText()).toBe(before)
  })
})

describe('canon tasks plan-reach', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-reach-'))
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
    mkdirSync(join(root, '.canon', 'plans'), { recursive: true })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('should print where each holding plan waits and no row only off the board', async () => {
    const plans = ['mine', 'waved', 'bare', 'adrift']
    for (const slug of plans) {
      writeFileSync(
        join(root, '.canon', 'plans', `feature-${slug}.md`),
        `# Feature: ${slug}\n\n## Files to touch\n\n- \`${slug}.ts\`: why\n`,
      )
      writeFileSync(
        join(root, '.canon', 'tasks', `${slug}.md`),
        `# ${slug}\n\nPlan: [p](../plans/feature-${slug}.md)\n`,
      )
    }
    writeFileSync(
      join(root, '.canon', 'tasks', 'priority.md'),
      '# Priority\n\n## Up next\n\n| Task | Touches | Launch | Waiting on |\n| --- | --- | --- | --- |\n| [waved](waved.md) | 1 file |  | Wave 7. Ready |\n| [bare](bare.md) | 1 file |  | Ready |\n',
    )
    const git = (...args: string[]) =>
      execa(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
        { cwd: root },
      )
    await git('init', '-b', 'main')
    await git('commit', '--allow-empty', '-m', 'base')
    await git('checkout', '-b', 'feat/mine')
    for (const slug of plans) writeFileSync(join(root, `${slug}.ts`), '')
    await git('add', '*.ts')
    await git('commit', '-m', 'work')

    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'plan-reach', 'mine', '--root', root],
      { cwd: root, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.stderr).toContain('feature-waved (plan, Up next, wave 7)')
    expect(result.stderr).toContain('feature-bare (plan, Up next)')
    expect(result.stderr).toContain('feature-adrift (plan, no row)')
  })
})

describe('canon tasks plan-approve', () => {
  const SESSION_ID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0'
  const PLAN = '# Feature: A gate\n\nWhy.\n\n## Summary\n\n- x\n'
  let root: string

  const planText = () =>
    readFileSync(join(root, '.canon', 'plans', 'feature-gate.md'), 'utf8')

  /** Runs with only the identity passed, so the session running the suite never stands in. */
  async function runApprove(plan: string, identity: Record<string, string>) {
    const result = await execa(
      process.execPath,
      [CLI, 'tasks', 'plan-approve', plan, '--json', '--root', root],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: process.env.PATH,
          HOME: root,
          CLAUDE_CONFIG_DIR: join(root, 'config'),
          ...identity,
        },
        extendEnv: false,
      },
    )
    return {
      exitCode: result.exitCode,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
    }
  }

  /** Registers this test's own process as a live session. */
  function seedSession(name: string) {
    const registry = join(root, 'config', 'sessions')
    mkdirSync(registry, { recursive: true })
    writeFileSync(
      join(registry, `${process.pid}.json`),
      JSON.stringify({
        pid: process.pid,
        sessionId: SESSION_ID,
        cwd: root,
        name,
        kind: 'interactive',
        status: 'idle',
        startedAt: 1,
      }),
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tasks-approve-cli-'))
    mkdirSync(join(root, '.canon', 'plans', 'archive'), { recursive: true })
    writeFileSync(join(root, '.canon', 'plans', 'feature-gate.md'), PLAN)
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it("should write the session's current name and report the check and the gate", async () => {
    seedSession('planner-renamed')

    const { record } = await runApprove('gate', {
      CLAUDE_CODE_SESSION_ID: SESSION_ID,
    })

    expect(record).toMatchObject({
      ok: true,
      action: 'added',
      launchable: true,
      open: [],
    })
    expect(record.findings).toBeInstanceOf(Array)
    expect(planText()).toMatch(
      new RegExp(
        `^Approved: operator, \\d{4}-\\d{2}-\\d{2}, in planner-renamed \\(${SESSION_ID}\\)$`,
        'm',
      ),
    )
  })

  it('should exit 2 when the approved plan still carries a finding', async () => {
    seedSession('planner-canon')

    const { exitCode, record } = await runApprove('gate', {
      CLAUDE_CODE_SESSION_ID: SESSION_ID,
    })

    expect(record.findings).not.toEqual([])
    expect(exitCode).toBe(2)
  })

  it('should refuse and write nothing when the environment names no session', async () => {
    seedSession('planner-canon')

    const { exitCode, record } = await runApprove('gate', {})

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'no-self-identity' })
    expect(planText()).toBe(PLAN)
  })

  it('should refuse and write nothing when no live session is this one', async () => {
    const { exitCode, record } = await runApprove('gate', {
      CLAUDE_CODE_SESSION_ID: SESSION_ID,
    })

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'no-self-row' })
    expect(planText()).toBe(PLAN)
  })

  it('should refuse a missing plan', async () => {
    seedSession('planner-canon')

    const { exitCode, record } = await runApprove('gone', {
      CLAUDE_CODE_SESSION_ID: SESSION_ID,
    })

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'no-plan' })
  })

  it('should refuse an archived plan and leave it alone', async () => {
    seedSession('planner-canon')
    const archived = join(root, '.canon', 'plans', 'archive', 'feature-old.md')
    writeFileSync(archived, PLAN)

    const { exitCode, record } = await runApprove(
      '.canon/plans/archive/feature-old.md',
      { CLAUDE_CODE_SESSION_ID: SESSION_ID },
    )

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ ok: false, reason: 'archived' })
    expect(readFileSync(archived, 'utf8')).toBe(PLAN)
  })
})
