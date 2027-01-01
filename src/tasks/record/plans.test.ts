import { mkdirSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'
import { backlogDir } from '@/tasks/locate'
import {
  recordPlan,
  clearPendingBranch,
  recordPullRequest,
  writePendingBranch,
  writePlanLine,
  writePullRequestLine,
} from '@/tasks/record'
import {
  ROOT,
  seedTask,
  readTask,
  seedPlan,
  useRoot,
} from '@/tasks/record/fixture'

useRoot()

describe('writePullRequestLine', () => {
  it('should add the line under the last origin line', () => {
    const text =
      '# A task\n\nPlan: [p](../plans/p.md)\nIssue: #12\n\n## Outcomes\n'

    const { text: written, action } = writePullRequestLine(text, 673)

    expect(action).toBe('added')
    expect(written).toContain('Issue: #12\nPull request: #673\n')
  })

  it('should append the number when the line already names another', () => {
    const text = '# A task\n\nPlan: [p](../plans/p.md)\nPull request: #12\n'

    const { text: written, action } = writePullRequestLine(text, 673)

    expect(action).toBe('appended')
    expect(written).toContain('Pull request: #12, #673\n')
  })

  it('should append to a line already listing three numbers', () => {
    const text = '# A task\n\nPull request: #1, #2, #3\n'

    const { text: written, action } = writePullRequestLine(text, 4)

    expect(action).toBe('appended')
    expect(written).toBe('# A task\n\nPull request: #1, #2, #3, #4\n')
  })

  it('should report no change when the number already matches', () => {
    const text = '# A task\n\nPull request: #673\n'

    expect(writePullRequestLine(text, 673)).toEqual({
      text,
      action: 'unchanged',
    })
  })

  it('should report no change when a list already carries the number', () => {
    const text = '# A task\n\nPull request: #12, #673, #700\n'

    expect(writePullRequestLine(text, 673)).toEqual({
      text,
      action: 'unchanged',
    })
  })

  it('should correct a line it cannot read as a list of numbers', () => {
    const text = '# A task\n\nPull request: #12 (closed)\n'

    const { text: written, action } = writePullRequestLine(text, 673)

    expect(action).toBe('corrected')
    expect(written).toBe('# A task\n\nPull request: #673\n')
  })

  it('should fall back to the heading when the task carries no origin line', () => {
    const { text } = writePullRequestLine('# A task\n\n## Outcomes\n', 673)

    expect(text).toBe('# A task\n\nPull request: #673\n\n## Outcomes\n')
  })
})

describe('writePendingBranch', () => {
  it('should add the line under the Pull request line', () => {
    const text =
      '# A task\n\nPlan: [p](../plans/p.md)\nPull request: #12\n\n## Outcomes\n'

    const { text: written, changed } = writePendingBranch(text, 'feat/b')

    expect(changed).toBe(true)
    expect(written).toContain('Pull request: #12\nPending branch: feat/b\n')
  })

  it('should add the line under the last origin line when no number is recorded', () => {
    const text = '# A task\n\nPlan: [p](../plans/p.md)\n\n## Outcomes\n'

    const { text: written } = writePendingBranch(text, 'feat/b')

    expect(written).toContain(
      'Plan: [p](../plans/p.md)\nPending branch: feat/b\n',
    )
  })

  it('should append a second branch to the existing line', () => {
    const text = '# A task\n\nPending branch: feat/a\n'

    const { text: written } = writePendingBranch(text, 'feat/b')

    expect(written).toBe('# A task\n\nPending branch: feat/a, feat/b\n')
  })

  it('should report no change when the branch is already listed', () => {
    const text = '# A task\n\nPending branch: feat/a, feat/b\n'

    expect(writePendingBranch(text, 'feat/b')).toEqual({
      text,
      changed: false,
    })
  })
})

describe('clearPendingBranch', () => {
  it('should drop only the named branch from the line', () => {
    const text = '# A task\n\nPending branch: feat/a, feat/b\n'

    const { text: written } = clearPendingBranch(text, 'feat/a')

    expect(written).toBe('# A task\n\nPending branch: feat/b\n')
  })

  it('should remove the line once no branch remains', () => {
    const text =
      '# A task\n\nPull request: #12\nPending branch: feat/a\n\n## Outcomes\n'

    const { text: written, changed } = clearPendingBranch(text, 'feat/a')

    expect(changed).toBe(true)
    expect(written).toBe('# A task\n\nPull request: #12\n\n## Outcomes\n')
  })

  it('should report no change when the branch is not listed', () => {
    const text = '# A task\n\nPending branch: feat/a\n'

    expect(clearPendingBranch(text, 'feat/b')).toEqual({
      text,
      changed: false,
    })
  })
})

describe('writePlanLine', () => {
  it('should add the line right after the H1', () => {
    expect(
      writePlanLine('# A task\n\n## Outcomes\n', '../plans/feature-x.md'),
    ).toEqual({
      ok: true,
      text: '# A task\n\nPlan: [feature-x](../plans/feature-x.md)\n\n## Outcomes\n',
      action: 'added',
      replaced: undefined,
      dropped: [],
    })
  })

  it('should correct the target and name the link it replaced', () => {
    const text = '# A task\n\nPlan: [feature-old](../plans/feature-old.md)\n'

    expect(writePlanLine(text, '../plans/feature-new.md')).toEqual({
      ok: true,
      text: '# A task\n\nPlan: [feature-new](../plans/feature-new.md)\n',
      action: 'corrected',
      replaced: '../plans/feature-old.md',
      dropped: ['../plans/feature-old.md'],
    })
  })

  it('should report no change when the target already matches', () => {
    const text = '# A task\n\nPlan: [feature-x](../plans/feature-x.md)\n'

    expect(writePlanLine(text, '../plans/feature-x.md')).toEqual({
      ok: true,
      text,
      action: 'unchanged',
      replaced: undefined,
      dropped: [],
    })
  })

  it('should refuse a line linking several plans and leave it unchanged', () => {
    const text = '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n'

    expect(writePlanLine(text, '../plans/a.md')).toEqual({
      ok: false,
      targets: ['../plans/a.md', '../plans/b.md'],
    })
  })

  describe('with add', () => {
    it('should add the line when the task carries none', () => {
      expect(
        writePlanLine('# A task\n\n## Outcomes\n', '../plans/b.md', 'add'),
      ).toEqual({
        ok: true,
        text: '# A task\n\nPlan: [b](../plans/b.md)\n\n## Outcomes\n',
        action: 'added',
        replaced: undefined,
        dropped: [],
      })
    })

    it('should append to a line holding one link', () => {
      const text = '# A task\n\nPlan: [a](../plans/a.md)\n'

      expect(writePlanLine(text, '../plans/b.md', 'add')).toEqual({
        ok: true,
        text: '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n',
        action: 'appended',
        replaced: undefined,
        dropped: [],
      })
    })

    it('should append to a line holding several links and keep their order', () => {
      const text = '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n'

      expect(writePlanLine(text, '../plans/c.md', 'add')).toEqual({
        ok: true,
        text: '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md), [c](../plans/c.md)\n',
        action: 'appended',
        replaced: undefined,
        dropped: [],
      })
    })

    it('should keep a bare-path link readable when it appends', () => {
      const text = '# A task\n\nPlan: ../plans/a.md\n'

      expect(writePlanLine(text, '../plans/b.md', 'add')).toMatchObject({
        text: '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n',
        action: 'appended',
      })
    })

    it('should append ahead of trailing prose on the line', () => {
      const text = '# A task\n\nPlan: [a](../plans/a.md) (first slice)\n'

      expect(writePlanLine(text, '../plans/b.md', 'add')).toMatchObject({
        text: '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md) (first slice)\n',
      })
    })

    it('should keep a CRLF line ending when it appends', () => {
      const text = '# A task\r\n\r\nPlan: [a](../plans/a.md)\r\n'

      expect(writePlanLine(text, '../plans/b.md', 'add')).toMatchObject({
        text: '# A task\r\n\r\nPlan: [a](../plans/a.md), [b](../plans/b.md)\r\n',
      })
    })

    it('should report no change when the plan is already listed', () => {
      const text = '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n'

      expect(writePlanLine(text, '../plans/a.md', 'add')).toEqual({
        ok: true,
        text,
        action: 'unchanged',
        replaced: undefined,
        dropped: [],
      })
    })
  })

  describe('with replace', () => {
    const split = '# A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n'

    it('should keep the named link alone and list each one it dropped', () => {
      expect(writePlanLine(split, '../plans/b.md', 'replace')).toEqual({
        ok: true,
        text: '# A task\n\nPlan: [b](../plans/b.md)\n',
        action: 'corrected',
        replaced: undefined,
        dropped: ['../plans/a.md'],
      })
    })

    it('should land a plan the line does not hold and drop the rest', () => {
      expect(writePlanLine(split, '../plans/c.md', 'replace')).toEqual({
        ok: true,
        text: '# A task\n\nPlan: [c](../plans/c.md)\n',
        action: 'corrected',
        replaced: undefined,
        dropped: ['../plans/a.md', '../plans/b.md'],
      })
    })

    it('should report no change when the line already links that plan alone', () => {
      const text = '# A task\n\nPlan: [a](../plans/a.md)\n'

      expect(writePlanLine(text, '../plans/a.md', 'replace')).toEqual({
        ok: true,
        text,
        action: 'unchanged',
        replaced: undefined,
        dropped: [],
      })
    })
  })

  it('should leave a plan line inside a fenced sample alone', () => {
    const text = [
      '# A task',
      '',
      'Plan: [feature-old](../plans/feature-old.md)',
      '',
      '```markdown',
      'Plan: [sample](../plans/sample.md)',
      '```',
      '',
    ].join('\n')
    const fenced = [
      '# A task',
      '',
      '```markdown',
      'Plan: [sample](../plans/sample.md)',
      '```',
      '',
    ].join('\n')

    expect(writePlanLine(fenced, '../plans/feature-new.md')).toMatchObject({
      ok: true,
      action: 'added',
      text: [
        '# A task',
        '',
        'Plan: [feature-new](../plans/feature-new.md)',
        '',
        '```markdown',
        'Plan: [sample](../plans/sample.md)',
        '```',
        '',
      ].join('\n'),
    })
    expect(writePlanLine(text, '../plans/feature-new.md')).toMatchObject({
      ok: true,
      action: 'corrected',
      text: text.replace(
        'Plan: [feature-old](../plans/feature-old.md)',
        'Plan: [feature-new](../plans/feature-new.md)',
      ),
    })
  })
})

describe('recordPullRequest', () => {
  it('should write the number onto a task named by stem', async () => {
    const stem = await seedTask({ plan: 'feature-worktree-scratch-routing' })

    const outcome = await recordPullRequest(ROOT, { kind: 'stem', stem }, 673)

    expect(outcome.ok).toBe(true)
    await expect(readTask(stem)).resolves.toContain('Pull request: #673')
  })

  it('should select a task by the plan its Plan line names', async () => {
    const stem = await seedTask({ plan: 'feature-worktree-scratch-routing' })

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'plan', plan: 'worktree-scratch-routing' },
      673,
    )

    expect(outcome).toMatchObject({ ok: true, stem, action: 'added' })
  })

  it('should match a plan named with its full filename', async () => {
    await seedTask({ plan: 'feature-worktree-scratch-routing' })

    const outcome = await recordPullRequest(
      ROOT,
      {
        kind: 'plan',
        plan: '.claude/plans/feature-worktree-scratch-routing.md',
      },
      673,
    )

    expect(outcome.ok).toBe(true)
  })

  it('should select a task whose Plan line links several plans', async () => {
    const stem = await seedTask({ stem: 'v1-one' })
    const path = join(tasksDir(ROOT), `${stem}.md`)
    await writeFile(
      path,
      (await readTask(stem)).replace(
        '# v28.1: A task\n',
        '# v28.1: A task\n\nPlan: [feature-a](../plans/feature-a.md), [feature-b](../plans/feature-b.md)\n',
      ),
    )

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'plan', plan: 'b' },
      673,
    )

    expect(outcome).toMatchObject({ ok: true, stem, action: 'added' })
  })

  it('should refuse when no task names the plan', async () => {
    await seedTask({ plan: 'feature-other' })

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'plan', plan: 'worktree-scratch-routing' },
      673,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-match' })
  })

  it('should refuse when two tasks name the same plan', async () => {
    await seedTask({ stem: 'v1-one', plan: 'feature-shared' })
    await seedTask({ stem: 'v2-two', plan: 'feature-shared' })

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'plan', plan: 'shared' },
      673,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'ambiguous' })
  })

  it('should refuse when the board does not exist', async () => {
    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'stem', stem: 'v1-one' },
      673,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-board' })
  })

  it('should clear the recording branch from the pending marker', async () => {
    const stem = await seedTask({
      plan: 'feature-x',
      pending: ['feat/a', 'feat/b'],
    })

    const outcome = await recordPullRequest(ROOT, { kind: 'stem', stem }, 673, [
      'feat/a',
    ])

    expect(outcome).toMatchObject({ ok: true, pending: ['feat/b'] })
    await expect(readTask(stem)).resolves.toContain('Pending branch: feat/b\n')
  })

  it('should remove the marker once its last branch records', async () => {
    const stem = await seedTask({ plan: 'feature-x', pending: ['feat/a'] })

    await recordPullRequest(ROOT, { kind: 'stem', stem }, 673, ['feat/a'])

    await expect(readTask(stem)).resolves.not.toContain('Pending branch:')
  })

  it('should clear a name the recording branch was renamed from', async () => {
    const stem = await seedTask({
      plan: 'feature-x',
      pending: ['worktree-a', 'feat/b'],
    })

    await recordPullRequest(ROOT, { kind: 'stem', stem }, 673, [
      'feat/a',
      'worktree-a',
    ])

    await expect(readTask(stem)).resolves.toContain('Pending branch: feat/b\n')
  })

  it('should clear the marker when the number is already listed', async () => {
    const stem = await seedTask({ pullRequest: 673, pending: ['feat/a'] })

    const outcome = await recordPullRequest(ROOT, { kind: 'stem', stem }, 673, [
      'feat/a',
    ])

    expect(outcome).toMatchObject({
      ok: true,
      action: 'unchanged',
      pending: [],
    })
    await expect(readTask(stem)).resolves.not.toContain('Pending branch:')
  })
})

describe('recordPlan', () => {
  it('should write the Plan: line onto the named task', async () => {
    const stem = await seedTask()
    await seedPlan('worktree-scratch-routing')

    const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

    expect(outcome).toMatchObject({ ok: true, stem, action: 'added' })
    await expect(readTask(stem)).resolves.toContain(
      'Plan: [feature-worktree-scratch-routing](../plans/feature-worktree-scratch-routing.md)',
    )
  })

  it('should refuse a task whose Plan line links several plans', async () => {
    const stem = await seedTask()
    await seedPlan('worktree-scratch-routing')
    const path = join(tasksDir(ROOT), `${stem}.md`)
    const text = (await readTask(stem)).replace(
      '# v28.1: A task\n',
      '# v28.1: A task\n\nPlan: [a](../plans/a.md), [b](../plans/b.md)\n',
    )
    await writeFile(path, text)

    const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'several-plans',
      detail: ['../plans/a.md', '../plans/b.md'],
    })
    await expect(readTask(stem)).resolves.toBe(text)
  })

  it('should set a split task back to one plan and name what it dropped', async () => {
    const stem = await seedTask()
    await seedPlan('slice-one')
    await seedPlan('slice-two')
    await recordPlan(ROOT, stem, 'slice-one')
    await recordPlan(ROOT, stem, 'slice-two', 'add')

    const outcome = await recordPlan(ROOT, stem, 'slice-one', 'replace')

    expect(outcome).toMatchObject({
      ok: true,
      dropped: ['../plans/feature-slice-two.md'],
    })
    await expect(readTask(stem)).resolves.toContain(
      '\nPlan: [feature-slice-one](../plans/feature-slice-one.md)\n',
    )
  })

  it('should append a second slice and keep the first matchable by pull-request', async () => {
    const stem = await seedTask()
    await seedPlan('slice-one')
    await seedPlan('slice-two')
    await recordPlan(ROOT, stem, 'slice-one')

    const outcome = await recordPlan(ROOT, stem, 'slice-two', 'add')

    expect(outcome).toMatchObject({ ok: true, action: 'appended' })
    await expect(readTask(stem)).resolves.toContain(
      'Plan: [feature-slice-one](../plans/feature-slice-one.md), [feature-slice-two](../plans/feature-slice-two.md)',
    )
    await expect(
      recordPullRequest(ROOT, { kind: 'plan', plan: 'feature-slice-one' }, 7),
    ).resolves.toMatchObject({ ok: true, stem })
  })

  describe('on the board', () => {
    async function seedListedPlan(): Promise<void> {
      await seedPlan('worktree-scratch-routing')
      await writeFile(
        join(recordDir(ROOT, 'plans'), 'feature-worktree-scratch-routing.md'),
        '# Plan\n\n## Files to touch\n\n- `src/a.ts`: changed\n',
      )
    }

    async function seedGroup(group: string, header: string): Promise<void> {
      const columns = header.split(' | ')
      const divider = columns.map((column) => '-'.repeat(column.length))
      const cells = columns.slice(1).map(() => 'x')
      await writeFile(
        join(tasksDir(ROOT), 'priority.md'),
        [
          '# Priority',
          '',
          `## ${group}`,
          '',
          `| ${header} |`,
          `| ${divider.join(' | ')} |`,
          `| [v28.1: A task](v28.1-trigger-escalation.md) | ${cells.join(' | ')} |`,
          '',
        ].join('\n'),
      )
    }

    function groupsOf(text: string): string[] {
      return text.split('\n').filter(
        (line, index, lines) =>
          line.startsWith('## ') &&
          lines
            .slice(index + 1)
            .find((next) => next.startsWith('## ') || next.includes('v28.1-'))
            ?.includes('v28.1-'),
      )
    }

    it('should report the row it promotes from Needs a plan to Up next', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      await seedGroup('Needs a plan', 'Task | Waiting on')

      const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      expect(outcome).toMatchObject({
        ok: true,
        board: { moved: true, from: 'Needs a plan' },
      })
      const board = await readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8')
      expect(groupsOf(board)).toEqual(['## Up next'])
      expect(board).toContain('| Planned, not dispatched yet |')
    })

    it('should carry the named Waiting on text into the row it promotes', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      await seedGroup('Needs a plan', 'Task | Waiting on')

      await recordPlan(
        ROOT,
        stem,
        'worktree-scratch-routing',
        'correct',
        'The gate merging first',
      )

      await expect(
        readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8'),
      ).resolves.toContain('| The gate merging first |')
    })

    it('should leave a row already under Up next where it is', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      await seedGroup('Up next', 'Task | Touches | Waiting on')

      const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      expect(outcome).toMatchObject({
        ok: true,
        board: { moved: false, from: 'Up next' },
      })
    })

    it('should redraw a row already under In flight where it is', async () => {
      const stem = await seedTask()
      await seedListedPlan()
      await seedGroup('In flight', 'Task | Touches | Session')

      const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      expect(outcome).toMatchObject({
        ok: true,
        board: { moved: false, from: 'In flight' },
      })
      expect(outcome).not.toHaveProperty('board.next')
      const board = await readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8')
      expect(groupsOf(board)).toEqual(['## In flight'])
      expect(board).toContain(
        '| building, [1 file](../plans/feature-worktree-scratch-routing.md) under `src/` |',
      )
    })

    it('should drop the building word once a pull request is recorded', async () => {
      const stem = await seedTask()
      await seedListedPlan()
      await seedGroup('In flight', 'Task | Touches | Session')
      await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      await recordPullRequest(ROOT, { kind: 'stem', stem }, 673)

      await expect(
        readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8'),
      ).resolves.toContain(
        '| [1 file](../plans/feature-worktree-scratch-routing.md) under `src/` |',
      )
    })

    it('should move nothing for a task with no row', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      await writeFile(
        join(tasksDir(ROOT), 'priority.md'),
        '# Priority\n\n## Needs a plan\n\n| Task | Waiting on |\n| ---- | ---------- |\n',
      )

      const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      expect(outcome).toMatchObject({
        ok: true,
        board: {
          moved: false,
          from: undefined,
          note: 'no row on the board',
          next: `canon tasks place ${stem} --group up-next --waiting 'Planned, not dispatched yet'`,
        },
      })
    })

    it('should refuse a Waiting on text past the cap before writing the line', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      const before = await readTask(stem)

      const outcome = await recordPlan(
        ROOT,
        stem,
        'worktree-scratch-routing',
        'correct',
        'x'.repeat(121),
      )

      expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
      await expect(readTask(stem)).resolves.toBe(before)
    })
  })

  it('should refuse when the task does not exist', async () => {
    await seedTask()
    await seedPlan('worktree-scratch-routing')

    const outcome = await recordPlan(ROOT, 'nope', 'worktree-scratch-routing')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-match' })
  })

  it('should name the one task a prefix resolves to, distinct from absence', async () => {
    const stem = await seedTask()
    await seedPlan('worktree-scratch-routing')

    const outcome = await recordPlan(ROOT, 'v28.1', 'worktree-scratch-routing')

    expect(outcome).toEqual(
      expect.objectContaining({
        ok: false,
        reason: 'no-match',
        message: `v28.1 does not name a task by itself. One task starts with it: ${stem}. Pass the full name instead.`,
        detail: [stem],
      }),
    )
  })

  it('should refuse when the plan reference resolves to no file', async () => {
    const stem = await seedTask()

    const outcome = await recordPlan(ROOT, stem, 'does-not-exist')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
  })
})

describe('a task parked in the backlog folder', () => {
  const parked = (stem: string): string => join(backlogDir(ROOT), `${stem}.md`)

  async function park(plan?: string): Promise<string> {
    const stem = await seedTask({ plan })
    const text = (await readTask(stem)).replaceAll('(../', '(../../')
    mkdirSync(backlogDir(ROOT))
    await writeFile(parked(stem), text)
    await rm(join(tasksDir(ROOT), `${stem}.md`))
    return stem
  }

  it('should take a pull request found through its plan', async () => {
    const stem = await park('feature-trigger')

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'plan', plan: 'feature-trigger' },
      673,
    )

    expect(outcome).toMatchObject({ ok: true, stem, path: parked(stem) })
    expect(await readFile(parked(stem), 'utf8')).toContain('Pull request: #673')
  })

  it('should be found by the branch its plan derives', async () => {
    const stem = await park('feature-trigger')

    const outcome = await recordPullRequest(
      ROOT,
      { kind: 'branch', branches: ['feat/trigger'] },
      673,
    )

    expect(outcome).toMatchObject({ ok: true, stem })
  })

  it('should link a plan from the folder it sits in', async () => {
    const stem = await park()
    await seedPlan('worktree-scratch-routing')

    const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

    expect(outcome).toMatchObject({ ok: true, path: parked(stem) })
    expect(await readFile(parked(stem), 'utf8')).toContain(
      'Plan: [feature-worktree-scratch-routing](../../plans/feature-worktree-scratch-routing.md)',
    )
  })
})
