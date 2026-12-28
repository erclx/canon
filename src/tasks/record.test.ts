import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { readOutcomes, readSessions, tasksDir } from '@/tasks/archive'
import {
  appendOutcomeLines,
  closeOutcomeLines,
  closeOutcomes,
  recordPlan,
  clearPendingBranch,
  recordPullRequest,
  recordSession,
  resolveSessionId,
  type RosterRow,
  writePendingBranch,
  writePlanLine,
  writePullRequestLine,
  writeSessionsLine,
} from '@/tasks/record'

let ROOT: string

const INDEX_SEED = `---
title: Tasks
subtitle: One file per task, ordered by phase label
---

# Tasks

One file per task, ordered by phase label
`

interface TaskFixture {
  readonly stem?: string
  readonly plan?: string
  readonly pullRequest?: number
  readonly outcomes?: readonly string[]
  readonly pending?: readonly string[]
}

function taskBody({
  plan,
  pullRequest,
  outcomes = ['- [ ] Outcome: it ships'],
  pending,
}: TaskFixture): string {
  const lines = [
    '---',
    "title: 'v28.1: A task'",
    'description: One line on what this task achieves',
    '---',
    '',
    '# v28.1: A task',
    '',
  ]

  if (plan) lines.push(`Plan: [${plan}](../plans/${plan}.md)`)
  if (pullRequest) lines.push(`Pull request: #${pullRequest}`)
  if (pending) lines.push(`Pending branch: ${pending.join(', ')}`)

  lines.push(
    '',
    '## Outcomes',
    '',
    ...outcomes,
    '',
    '## Findings',
    '',
    '- A note.',
  )

  return `${lines.join('\n')}\n`
}

async function seedTask(fixture: TaskFixture = {}): Promise<string> {
  const stem = fixture.stem ?? 'v28.1-trigger-escalation'
  const dir = tasksDir(ROOT)

  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, 'index.md'), INDEX_SEED)
  await writeFile(join(dir, `${stem}.md`), taskBody(fixture))

  return stem
}

function readTask(stem: string): Promise<string> {
  return readFile(join(tasksDir(ROOT), `${stem}.md`), 'utf8')
}

async function seedPlan(slug: string): Promise<void> {
  const dir = recordDir(ROOT, 'plans')

  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, `feature-${slug}.md`), `# Feature: ${slug}\n`)
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-tasks-record-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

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

describe('closeOutcomeLines', () => {
  it('should mark only the named position', () => {
    const text = '- [ ] Outcome: one\n- [ ] Outcome: two\n'

    const result = closeOutcomeLines(text, [2])

    expect(result.text).toBe('- [ ] Outcome: one\n- [x] Outcome: two\n')
    expect(result.closed).toEqual(['Outcome: two'])
  })

  it('should report a position that is already closed rather than rewriting it', () => {
    const result = closeOutcomeLines('- [x] Outcome: one\n', [1])

    expect(result.closed).toEqual([])
    expect(result.alreadyClosed).toEqual(['Outcome: one'])
  })

  it('should count every checkbox in file order', () => {
    expect(closeOutcomeLines('- [x] a\n- [ ] b\n- [ ] c\n', []).total).toBe(3)
  })

  it('should leave bullets that carry no checkbox untouched', () => {
    const text = '- A finding\n- [ ] Outcome: one\n'

    expect(closeOutcomeLines(text, [1]).text).toBe(
      '- A finding\n- [x] Outcome: one\n',
    )
  })

  it('should not count a checkbox inside a fenced block', () => {
    const text =
      '```markdown\n- [ ] Outcome: a sample\n```\n- [ ] Outcome: one\n'

    const result = closeOutcomeLines(text, [1])

    expect(result.total).toBe(1)
    expect(result.closed).toEqual(['Outcome: one'])
    expect(result.text).toContain('```markdown\n- [ ] Outcome: a sample\n```')
  })

  it('should count positions past a fenced block against the real list', () => {
    const text =
      '- [ ] Outcome: one\n\n```\n- [ ] Outcome: a sample\n```\n\n- [ ] Outcome: two\n'

    expect(closeOutcomeLines(text, [2]).closed).toEqual(['Outcome: two'])
  })

  it('should strike a cut outcome and keep its checkbox', () => {
    const text =
      '- [ ] Outcome: one\n- [ ] Outcome: two\n- [ ] Outcome: three\n'

    const result = closeOutcomeLines(text, [], [2], 'dropped by the operator')

    expect(result.text).toBe(
      '- [ ] Outcome: one\n- [ ] ~~Outcome: two~~ dropped by the operator\n- [ ] Outcome: three\n',
    )
    expect(result.cut).toEqual(['Outcome: two'])
    expect(result.total).toBe(3)
  })

  it('should keep the position of an outcome after a cut', () => {
    const cut = closeOutcomeLines(
      '- [ ] Outcome: one\n- [ ] Outcome: two\n- [ ] Outcome: three\n',
      [],
      [2],
      'why',
    )

    expect(closeOutcomeLines(cut.text, [3]).closed).toEqual(['Outcome: three'])
  })

  it('should report a rerun of a cut rather than striking it twice', () => {
    const text = '- [ ] ~~Outcome: one~~ why\n'

    const result = closeOutcomeLines(text, [], [1], 'why')

    expect(result.text).toBe(text)
    expect(result.cut).toEqual([])
    expect(result.alreadyCut).toEqual(['~~Outcome: one~~ why'])
  })

  it('should leave a cut outcome unticked when a close names it', () => {
    const text = '- [ ] ~~Outcome: one~~ why\n'

    const result = closeOutcomeLines(text, [1])

    expect(result.text).toBe(text)
    expect(result.closed).toEqual([])
    expect(result.alreadyCut).toEqual(['~~Outcome: one~~ why'])
  })

  it('should leave a shipped outcome unstruck when a cut names it', () => {
    const text = '- [x] Outcome: one\n'

    const result = closeOutcomeLines(text, [], [1], 'why')

    expect(result.text).toBe(text)
    expect(result.cut).toEqual([])
    expect(result.cutClosed).toEqual(['Outcome: one'])
  })

  it('should close and cut different positions in one call', () => {
    const result = closeOutcomeLines(
      '- [ ] Outcome: one\n- [ ] Outcome: two\n',
      [1],
      [2],
      'why',
    )

    expect(result.text).toBe('- [x] Outcome: one\n- [ ] ~~Outcome: two~~ why\n')
    expect(result.closed).toEqual(['Outcome: one'])
    expect(result.cut).toEqual(['Outcome: two'])
  })
})

describe('closeOutcomeLines rewords', () => {
  const rewords = (entries: [number, string][]) => new Map(entries)

  it('should reword one open line and keep its position, box, and prefix', () => {
    const text =
      '- [x] Outcome: one\n- [ ] Outcome: two\n- [ ] Operator check: three\n'

    const result = closeOutcomeLines(text, [], [], '', rewords([[2, 'second']]))

    expect(result.text).toBe(
      '- [x] Outcome: one\n- [ ] Outcome: second\n- [ ] Operator check: three\n',
    )
    expect(result.reworded).toEqual(['Outcome: second'])
    expect(result.total).toBe(3)
  })

  it('should keep the operator check prefix', () => {
    const result = closeOutcomeLines(
      '- [ ] Operator check: one\n',
      [],
      [],
      '',
      rewords([[1, 'the page reads right']]),
    )

    expect(result.text).toBe('- [ ] Operator check: the page reads right\n')
  })

  it('should drop a leading copy of the line prefix from the text', () => {
    const result = closeOutcomeLines(
      '- [ ] Outcome: one\n',
      [],
      [],
      '',
      rewords([[1, 'Outcome: the verb reports X']]),
    )

    expect(result.text).toBe('- [ ] Outcome: the verb reports X\n')
  })

  it('should write the text bare on a line with no prefix', () => {
    const result = closeOutcomeLines(
      '- [ ] an older outcome\n',
      [],
      [],
      '',
      rewords([[1, 'a newer outcome']]),
    )

    expect(result.text).toBe('- [ ] a newer outcome\n')
  })

  it('should write and list nothing when the text is already there', () => {
    const text = '- [ ] Outcome: one\n'

    const result = closeOutcomeLines(text, [], [], '', rewords([[1, 'one']]))

    expect(result.text).toBe(text)
    expect(result.reworded).toEqual([])
  })

  it('should report a ticked or struck line rather than rewording it', () => {
    const text = '- [x] Outcome: one\n- [ ] ~~Outcome: two~~ why\n'

    const result = closeOutcomeLines(
      text,
      [],
      [],
      '',
      rewords([
        [1, 'a'],
        [2, 'b'],
      ]),
    )

    expect(result.text).toBe(text)
    expect(result.rewordClosed).toEqual(['Outcome: one'])
    expect(result.rewordCut).toEqual(['~~Outcome: two~~ why'])
  })

  it('should not count a fenced checkbox as a position', () => {
    const text = '```\n- [ ] Outcome: sample\n```\n- [ ] Outcome: one\n'

    const result = closeOutcomeLines(text, [], [], '', rewords([[1, 'real']]))

    expect(result.text).toBe(
      '```\n- [ ] Outcome: sample\n```\n- [ ] Outcome: real\n',
    )
  })
})

describe('appendOutcomeLines', () => {
  const task = (outcomes: readonly string[]): string =>
    [
      '# A task',
      '',
      '## Outcomes',
      '',
      ...outcomes,
      '',
      '## Findings',
      '',
      '- A note.',
      '',
    ].join('\n')

  it('should append after a closed and an operator-check line', () => {
    const text = task([
      '- [x] Outcome: one',
      '- [ ] Operator check: looks right',
    ])

    const result = appendOutcomeLines(text, ['Outcome: two'])

    expect(result.text).toBe(
      task([
        '- [x] Outcome: one',
        '- [ ] Operator check: looks right',
        '- [ ] Outcome: two',
      ]),
    )
    expect(result.added).toEqual(['Outcome: two'])
  })

  it('should keep every existing position on its line', () => {
    const text = task(['- [ ] Outcome: one', '- [ ] ~~Outcome: two~~ why'])

    const appended = appendOutcomeLines(text, ['Outcome: three']).text

    expect(closeOutcomeLines(appended, [1]).closed).toEqual(['Outcome: one'])
    expect(closeOutcomeLines(appended, [], [2], 'why').alreadyCut).toEqual([
      '~~Outcome: two~~ why',
    ])
    expect(closeOutcomeLines(appended, [3]).closed).toEqual(['Outcome: three'])
  })

  it('should add nothing on a rerun and report the line present', () => {
    const once = appendOutcomeLines(task(['- [ ] Outcome: one']), [
      'Outcome: two',
    ]).text

    const rerun = appendOutcomeLines(once, ['Outcome: two'])

    expect(rerun.text).toBe(once)
    expect(rerun.added).toEqual([])
    expect(rerun.alreadyPresent).toEqual(['Outcome: two'])
  })

  it('should add a line named twice in one call once', () => {
    const result = appendOutcomeLines(task(['- [ ] Outcome: one']), [
      'Outcome: two',
      'Outcome: two',
    ])

    expect(result.added).toEqual(['Outcome: two'])
    expect(result.alreadyPresent).toEqual(['Outcome: two'])
  })

  it('should land inside Outcomes rather than after the next heading', () => {
    const result = appendOutcomeLines(task(['- [ ] Outcome: one']), [
      'Outcome: two',
    ])

    expect(result.text).toContain(
      '- [ ] Outcome: one\n- [ ] Outcome: two\n\n## Findings',
    )
  })

  it('should write a backtick and a colon as given on one line', () => {
    const result = appendOutcomeLines(task(['- [ ] Outcome: one']), [
      'Outcome: `canon x --y` reads: z',
    ])

    expect(result.text).toContain(
      '- [ ] Outcome: one\n- [ ] Outcome: `canon x --y` reads: z\n',
    )
  })

  it('should add under an Outcomes heading that holds no checkbox yet', () => {
    const result = appendOutcomeLines(task([]), ['Outcome: one'])

    expect(result.text).toContain('## Outcomes\n\n- [ ] Outcome: one\n')
    expect(result.text).toContain('- [ ] Outcome: one\n\n## Findings')
  })

  it('should ignore an Outcomes heading inside a fenced block', () => {
    const text = '# A task\n\n```markdown\n## Outcomes\n```\n'

    expect(appendOutcomeLines(text, ['Outcome: one']).section).toBe(false)
  })

  it('should report a task with no Outcomes section', () => {
    const text = '# A task\n\n## Findings\n\n- A note.\n'

    const result = appendOutcomeLines(text, ['Outcome: one'])

    expect(result.section).toBe(false)
    expect(result.text).toBe(text)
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

    it('should leave a row already under In flight where it is', async () => {
      const stem = await seedTask()
      await seedPlan('worktree-scratch-routing')
      await seedGroup('In flight', 'Task | Touches | Session')
      const before = await readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8')

      const outcome = await recordPlan(ROOT, stem, 'worktree-scratch-routing')

      expect(outcome).toMatchObject({
        ok: true,
        board: { moved: false, from: 'In flight' },
      })
      expect(outcome).not.toHaveProperty('board.next')
      await expect(
        readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8'),
      ).resolves.toBe(before)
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

describe('closeOutcomes', () => {
  it('should mark the named outcomes on the task file', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one', '- [ ] Outcome: two'],
    })

    const outcome = await closeOutcomes(ROOT, { kind: 'stem', stem }, [1])

    expect(outcome).toMatchObject({ ok: true, closed: ['Outcome: one'] })
    await expect(readTask(stem)).resolves.toContain('- [x] Outcome: one')
  })

  it('should refuse a position past the end of the list', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })

    const outcome = await closeOutcomes(ROOT, { kind: 'stem', stem }, [4])

    expect(outcome).toMatchObject({ ok: false, reason: 'out-of-range' })
  })

  it('should add an outcome with no pending branch', async () => {
    const stem = await seedTask({ outcomes: ['- [x] Outcome: one'] })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      'feat/slice',
      [],
      undefined,
      ['Outcome: two'],
    )

    expect(outcome).toMatchObject({
      ok: true,
      added: ['Outcome: two'],
      alreadyPresent: [],
      pending: [],
    })
    await expect(readTask(stem)).resolves.toContain(
      '- [x] Outcome: one\n- [ ] Outcome: two\n',
    )
  })

  it('should read close positions before the append in one call', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one', '- [ ] Outcome: two'],
    })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [2],
      undefined,
      [],
      undefined,
      ['Outcome: three'],
    )

    expect(outcome).toMatchObject({
      ok: true,
      closed: ['Outcome: two'],
      added: ['Outcome: three'],
    })
    await expect(readTask(stem)).resolves.toContain(
      '- [ ] Outcome: one\n- [x] Outcome: two\n- [ ] Outcome: three\n',
    )
  })

  it('should refuse a close naming the position an add in the same call writes', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })
    const before = await readTask(stem)

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [2],
      undefined,
      [],
      undefined,
      ['Outcome: two'],
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'out-of-range' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should leave the file untouched when every add is present', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })
    const before = await readTask(stem)

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      undefined,
      [],
      undefined,
      ['Outcome: one'],
    )

    expect(outcome).toMatchObject({
      ok: true,
      added: [],
      alreadyPresent: ['Outcome: one'],
    })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse an add on a task with no Outcomes section', async () => {
    const dir = tasksDir(ROOT)
    mkdirSync(dir, { recursive: true })
    await writeFile(join(dir, 'index.md'), INDEX_SEED)
    await writeFile(join(dir, 'v28.1-bare.md'), '# v28.1: A task\n')

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem: 'v28.1-bare' },
      [],
      undefined,
      [],
      undefined,
      ['Outcome: one'],
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-outcomes' })
  })

  it('should write a cut the archive counts as cut rather than closed', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one', '- [ ] Outcome: two'],
    })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [1],
      'feat/slice',
      [],
      { positions: [2], reason: 'dropped' },
    )

    expect(outcome).toMatchObject({
      ok: true,
      closed: ['Outcome: one'],
      cut: ['Outcome: two'],
      alreadyCut: [],
    })
    const outcomes = readOutcomes(await readTask(stem))
    expect(outcomes.open).toEqual([])
    expect(outcomes.closed).toHaveLength(1)
    expect(outcomes.cut).toHaveLength(1)
  })

  it('should write a cut alone without a pending branch', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      'feat/slice',
      [],
      { positions: [1], reason: 'dropped' },
    )

    expect(outcome).toMatchObject({
      ok: true,
      cut: ['Outcome: one'],
      pending: [],
    })
    await expect(readTask(stem)).resolves.toContain(
      '- [ ] ~~Outcome: one~~ dropped',
    )
  })

  it('should refuse a cut position past the end of the list', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      undefined,
      [],
      { positions: [3], reason: 'dropped' },
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'out-of-range' })
  })

  it('should refuse a cut on a ticked outcome and write nothing', async () => {
    const stem = await seedTask({
      outcomes: ['- [x] Outcome: one', '- [ ] Outcome: two'],
    })
    const before = await readTask(stem)

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      undefined,
      [],
      { positions: [1], reason: 'dropped' },
    )

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'already-closed',
      detail: ['Outcome: one'],
    })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse a mixed cut whole, striking neither outcome', async () => {
    const stem = await seedTask({
      outcomes: ['- [x] Outcome: one', '- [ ] Outcome: two'],
    })
    const before = await readTask(stem)

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      undefined,
      [],
      { positions: [1, 2], reason: 'dropped' },
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'already-closed' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse a task carrying no outcomes', async () => {
    const stem = await seedTask({ outcomes: ['- A finding, not an outcome'] })

    const outcome = await closeOutcomes(ROOT, { kind: 'stem', stem }, [1])

    expect(outcome).toMatchObject({ ok: false, reason: 'no-outcomes' })
  })

  it('should stay safe on a rerun against the same position', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })
    await closeOutcomes(ROOT, { kind: 'stem', stem }, [1])

    const outcome = await closeOutcomes(ROOT, { kind: 'stem', stem }, [1])

    expect(outcome).toMatchObject({
      ok: true,
      closed: [],
      alreadyClosed: ['Outcome: one'],
    })
  })

  it('should mark the task pending on the closing branch', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [1],
      'feat/a',
    )

    expect(outcome).toMatchObject({ ok: true, pending: ['feat/a'] })
    await expect(readTask(stem)).resolves.toContain('Pending branch: feat/a\n')
  })

  it('should leave the marker off when no branch is given', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })

    await closeOutcomes(ROOT, { kind: 'stem', stem }, [1])

    await expect(readTask(stem)).resolves.not.toContain('Pending branch:')
  })

  it('should leave the marker off when every named outcome was already closed', async () => {
    const stem = await seedTask({ outcomes: ['- [x] Outcome: one'] })

    await closeOutcomes(ROOT, { kind: 'stem', stem }, [1], 'feat/a')

    await expect(readTask(stem)).resolves.not.toContain('Pending branch:')
  })

  it('should leave the marker off when the branch pull request is already listed', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one'],
      pullRequest: 412,
    })

    const outcome = await closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [1],
      'feat/a',
      [412],
    )

    expect(outcome).toMatchObject({ ok: true, pending: [] })
    await expect(readTask(stem)).resolves.not.toContain('Pending branch:')
  })

  it('should write the marker when the branch pull request is not listed', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one'],
      pullRequest: 411,
    })

    await closeOutcomes(ROOT, { kind: 'stem', stem }, [1], 'feat/b', [412])

    await expect(readTask(stem)).resolves.toContain('Pending branch: feat/b\n')
  })

  it('should write the marker when the branch has no pull request', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one'],
      pullRequest: 411,
    })

    await closeOutcomes(ROOT, { kind: 'stem', stem }, [1], 'feat/b', [])

    await expect(readTask(stem)).resolves.toContain('Pending branch: feat/b\n')
  })

  it('should add a second closing branch beside the first', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one', '- [ ] Outcome: two'],
      pending: ['feat/a'],
    })

    await closeOutcomes(ROOT, { kind: 'stem', stem }, [2], 'feat/b')

    await expect(readTask(stem)).resolves.toContain(
      'Pending branch: feat/a, feat/b\n',
    )
  })
})

describe('closeOutcomes rewords', () => {
  const reword = async (
    stem: string,
    entries: [number, string][],
    additions: readonly string[] = [],
  ) =>
    closeOutcomes(
      ROOT,
      { kind: 'stem', stem },
      [],
      'feat/slice',
      [],
      undefined,
      additions,
      new Map(entries),
    )

  it('should reword the named line and write no pending branch', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] Outcome: one', '- [ ] Outcome: two'],
    })

    const outcome = await reword(stem, [[2, 'second']])

    expect(outcome).toMatchObject({
      ok: true,
      reworded: ['Outcome: second'],
      pending: [],
    })
    await expect(readTask(stem)).resolves.toContain(
      '- [ ] Outcome: one\n- [ ] Outcome: second\n',
    )
  })

  it('should refuse a ticked outcome as already-closed and write nothing', async () => {
    const stem = await seedTask({
      outcomes: ['- [x] Outcome: one', '- [ ] Outcome: two'],
    })
    const before = await readTask(stem)

    const outcome = await reword(stem, [
      [1, 'a'],
      [2, 'b'],
    ])

    expect(outcome).toMatchObject({ ok: false, reason: 'already-closed' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse a struck outcome as already-cut and write nothing', async () => {
    const stem = await seedTask({
      outcomes: ['- [ ] ~~Outcome: one~~ why', '- [ ] Outcome: two'],
    })
    const before = await readTask(stem)

    const outcome = await reword(stem, [
      [1, 'a'],
      [2, 'b'],
    ])

    expect(outcome).toMatchObject({ ok: false, reason: 'already-cut' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse a batch with one position past the end', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: one'] })
    const before = await readTask(stem)

    const outcome = await reword(stem, [
      [1, 'a'],
      [3, 'b'],
    ])

    expect(outcome).toMatchObject({ ok: false, reason: 'out-of-range' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should write a reword and an add in one call', async () => {
    const stem = await seedTask({ outcomes: ['- [ ] Outcome: placeholder'] })

    const outcome = await reword(stem, [[1, 'first']], ['Outcome: second'])

    expect(outcome).toMatchObject({
      ok: true,
      reworded: ['Outcome: first'],
      added: ['Outcome: second'],
    })
    await expect(readTask(stem)).resolves.toContain(
      '- [ ] Outcome: first\n- [ ] Outcome: second\n',
    )
  })
})

const WORKER_ID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0'
const REVIEWER_ID = 'f0e9d8c7-b6a5-4938-8271-605f4e3d2c1b'

describe('writeSessionsLine', () => {
  it('should add the line below the pull request and pending branch lines', () => {
    const text =
      '# A task\n\nPlan: [p](../plans/p.md)\nPull request: #673\nPending branch: feat/a\n\n## Outcomes\n'

    const { text: written, action } = writeSessionsLine(
      text,
      'worker-canon-a',
      WORKER_ID,
    )

    expect(action).toBe('added')
    expect(written).toBe(
      `# A task\n\nPlan: [p](../plans/p.md)\nPull request: #673\nPending branch: feat/a\nSessions: worker-canon-a (${WORKER_ID})\n\n## Outcomes\n`,
    )
  })

  it('should add the line under the heading when the task carries no origin line', () => {
    const { text: written } = writeSessionsLine(
      '# A task\n\n## Outcomes\n',
      'worker-canon-a',
      WORKER_ID,
    )

    expect(written).toBe(
      `# A task\n\nSessions: worker-canon-a (${WORKER_ID})\n\n## Outcomes\n`,
    )
  })

  it('should append a second session comma-separated', () => {
    const text = `# A task\n\nSessions: worker-canon-a (${WORKER_ID})\n`

    const { text: written, action } = writeSessionsLine(
      text,
      'reviewer-canon-12',
      REVIEWER_ID,
    )

    expect(action).toBe('appended')
    expect(written).toBe(
      `# A task\n\nSessions: worker-canon-a (${WORKER_ID}), reviewer-canon-12 (${REVIEWER_ID})\n`,
    )
  })

  it('should rename a listed id in place and leave the others on the line', () => {
    const text = `# A task\n\nSessions: worker-canon-a (${WORKER_ID}), reviewer-canon-12 (${REVIEWER_ID})\n`

    const result = writeSessionsLine(text, 'renamed-worker', WORKER_ID)

    expect(result).toEqual({
      text: `# A task\n\nSessions: renamed-worker (${WORKER_ID}), reviewer-canon-12 (${REVIEWER_ID})\n`,
      action: 'corrected',
      replaced: 'worker-canon-a',
    })
  })

  it('should rename an entry whose old name holds a comma and parentheses', () => {
    const text = `Sessions: reviewer-canon-12 (${REVIEWER_ID}), fix (draft), take two (${WORKER_ID})\n`

    const result = writeSessionsLine(text, 'renamed-worker', WORKER_ID)

    expect(result).toEqual({
      text: `Sessions: reviewer-canon-12 (${REVIEWER_ID}), renamed-worker (${WORKER_ID})\n`,
      action: 'corrected',
      replaced: 'fix (draft), take two',
    })
  })

  it('should leave the text untouched for an id listed under the same name', () => {
    const text = `# A task\n\nSessions: worker-canon-a (${WORKER_ID})\n`

    const result = writeSessionsLine(text, 'worker-canon-a', WORKER_ID)

    expect(result).toEqual({ text, action: 'unchanged' })
  })

  it('should keep the builder last when a reviewer loses its reviewer name', () => {
    const text = `Sessions: worker-canon-a (${WORKER_ID}), reviewer-canon-12 (${REVIEWER_ID})\n`

    const { text: written } = writeSessionsLine(text, 'wave talk', REVIEWER_ID)

    expect(written).toBe(
      `Sessions: wave talk (${REVIEWER_ID}), worker-canon-a (${WORKER_ID})\n`,
    )
  })

  it('should keep the old name when renaming a lone reviewer would make it the builder', () => {
    const text = `Sessions: reviewer-canon-12 (${REVIEWER_ID})\n`

    const result = writeSessionsLine(text, 'wave talk', REVIEWER_ID)

    expect(result).toEqual({ text, action: 'unchanged' })
  })

  it('should leave a line that does not parse as entries untouched', () => {
    const text = `Sessions: worker-canon-a (${WORKER_ID}) by hand\n`

    const result = writeSessionsLine(text, 'renamed-worker', WORKER_ID)

    expect(result).toEqual({ text, action: 'unchanged' })
  })

  it('should keep the sessions line below a pull request recorded after it', () => {
    const text = `# A task\n\nPlan: [p](../plans/p.md)\nSessions: worker-canon-a (${WORKER_ID})\n\n## Outcomes\n`

    const { text: written } = writePullRequestLine(text, 673)

    expect(written).toBe(
      `# A task\n\nPlan: [p](../plans/p.md)\nPull request: #673\nSessions: worker-canon-a (${WORKER_ID})\n\n## Outcomes\n`,
    )
  })
})

describe('readSessions', () => {
  it('should key each entry on its trailing id when a name carries a comma and parentheses', () => {
    const text = `Sessions: fix (draft), take two (${WORKER_ID}), review-a (1a2b3c4d-5e6f-4a70-8b91-c2d3e4f5a6b7)\n`

    expect(readSessions(text)).toEqual([
      { name: 'fix (draft), take two', sessionId: WORKER_ID },
      { name: 'review-a', sessionId: '1a2b3c4d-5e6f-4a70-8b91-c2d3e4f5a6b7' },
    ])
  })

  it('should read a line carrying a short id as naming nobody', () => {
    expect(readSessions('Sessions: worker-canon-a (0b1c2d3e)\n')).toEqual([])
  })
})

describe('recordSession', () => {
  it('should write the session onto a task selected by its plan', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })

    const outcome = await recordSession(
      ROOT,
      { kind: 'plan', plan: 'task-sessions-line' },
      WORKER_ID,
      'worker-canon-a',
    )

    expect(outcome).toMatchObject({
      ok: true,
      stem,
      sessionId: WORKER_ID,
      name: 'worker-canon-a',
      action: 'added',
    })
    await expect(readTask(stem)).resolves.toContain(
      `Sessions: worker-canon-a (${WORKER_ID})\n`,
    )
  })

  it('should show the recorded session on the task row under In flight', async () => {
    const stem = await seedTask()
    await writeFile(
      join(tasksDir(ROOT), 'priority.md'),
      [
        '# Priority',
        '',
        '## In flight',
        '',
        '| Task | Touches | Session |',
        '| ---- | ------- | ------- |',
        `| [v28.1: A task](${stem}.md) |  | no session recorded (opus, high) |`,
        '',
      ].join('\n'),
    )

    await recordSession(ROOT, { kind: 'stem', stem }, WORKER_ID, 'worker-a')

    await expect(
      readFile(join(tasksDir(ROOT), 'priority.md'), 'utf8'),
    ).resolves.toContain(
      `| [v28.1: A task](${stem}.md) |  | worker-a (opus, high) |`,
    )
  })

  it('should correct a renamed session and change nothing on a repeat call', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })
    await recordSession(ROOT, { kind: 'stem', stem }, WORKER_ID, 'first')

    const renamed = await recordSession(
      ROOT,
      { kind: 'stem', stem },
      WORKER_ID,
      'second',
    )
    const corrected = await readTask(stem)
    const repeat = await recordSession(
      ROOT,
      { kind: 'stem', stem },
      WORKER_ID,
      'second',
    )

    expect(renamed).toMatchObject({
      ok: true,
      name: 'second',
      action: 'corrected',
      replaced: 'first',
    })
    expect(corrected).toContain(`Sessions: second (${WORKER_ID})\n`)
    expect(repeat).toMatchObject({ name: 'second', action: 'unchanged' })
    await expect(readTask(stem)).resolves.toBe(corrected)
  })

  it('should report the name a lone reviewer did not take', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })
    const selector = { kind: 'stem', stem } as const
    await recordSession(ROOT, selector, REVIEWER_ID, 'reviewer-a')

    const outcome = await recordSession(
      ROOT,
      selector,
      REVIEWER_ID,
      'wave talk',
    )

    expect(outcome).toMatchObject({
      name: 'reviewer-a',
      action: 'unchanged',
      unwritten: 'wave talk',
    })
  })

  it('should refuse a short id as bad input and write nothing', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })
    const before = await readTask(stem)

    const outcome = await recordSession(
      ROOT,
      { kind: 'stem', stem },
      '0b1c2d3e',
      'worker-canon-a',
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse an id with no name as no-name and write nothing', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })
    const before = await readTask(stem)

    const outcome = await recordSession(
      ROOT,
      { kind: 'stem', stem },
      WORKER_ID,
      undefined,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-name' })
    await expect(readTask(stem)).resolves.toBe(before)
  })

  it('should refuse a name spanning two lines as bad input', async () => {
    const stem = await seedTask({ plan: 'feature-task-sessions-line' })

    const outcome = await recordSession(
      ROOT,
      { kind: 'stem', stem },
      WORKER_ID,
      'worker\nPlan: [x](x.md)',
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should refuse no-board when the root holds no board', async () => {
    const outcome = await recordSession(
      ROOT,
      { kind: 'stem', stem: 'v28.1-trigger-escalation' },
      WORKER_ID,
      'worker-canon-a',
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-board' })
  })
})

describe('resolveSessionId', () => {
  const SHORT = WORKER_ID.slice(0, 8)
  const TWIN = `${SHORT}-ffff-4fff-8fff-ffffffffffff`

  function rosterOf(...reads: RosterRow[][]): () => Promise<RosterRow[]> {
    let call = 0
    return async () => reads[Math.min(call++, reads.length - 1)] ?? []
  }

  function sleeper() {
    const waits: number[] = []
    return {
      waits,
      sleep: async (ms: number) => {
        waits.push(ms)
      },
    }
  }

  it('should take a full id with no wait and read its name off the roster', async () => {
    const { waits, sleep } = sleeper()

    const resolved = await resolveSessionId(
      WORKER_ID,
      rosterOf([{ sessionId: WORKER_ID, name: 'worker-a' }]),
      { sleep },
    )

    expect(resolved).toEqual({
      ok: true,
      sessionId: WORKER_ID,
      name: 'worker-a',
    })
    expect(waits).toEqual([])
  })

  it('should resolve a registered short id to its full id on the first read', async () => {
    const { waits, sleep } = sleeper()

    const resolved = await resolveSessionId(
      SHORT,
      rosterOf([
        { sessionId: null, name: 'unplaced' },
        { sessionId: WORKER_ID, name: 'worker-a' },
      ]),
      { sleep },
    )

    expect(resolved).toEqual({
      ok: true,
      sessionId: WORKER_ID,
      name: 'worker-a',
    })
    expect(waits).toEqual([])
  })

  it('should wait for a short id that registers after the launch', async () => {
    const { waits, sleep } = sleeper()

    const resolved = await resolveSessionId(
      SHORT,
      rosterOf([], [], [{ sessionId: WORKER_ID, name: 'worker-a' }]),
      { sleep, attempts: 15, intervalMs: 1000 },
    )

    expect(resolved).toMatchObject({ ok: true, sessionId: WORKER_ID })
    expect(waits).toEqual([1000, 1000])
  })

  it('should refuse a short id that never registers as unregistered after the wait', async () => {
    const { waits, sleep } = sleeper()

    const resolved = await resolveSessionId(SHORT, rosterOf([]), {
      sleep,
      attempts: 3,
      intervalMs: 1000,
    })

    expect(resolved).toMatchObject({
      ok: false,
      reason: 'unregistered',
      detail: [SHORT],
    })
    expect(waits).toEqual([1000, 1000, 1000])
  })

  it('should refuse a short id two live sessions share as ambiguous-id, naming both', async () => {
    const { sleep } = sleeper()

    const resolved = await resolveSessionId(
      SHORT,
      rosterOf([
        { sessionId: WORKER_ID, name: 'worker-a' },
        { sessionId: TWIN, name: 'worker-b' },
      ]),
      { sleep },
    )

    expect(resolved).toMatchObject({
      ok: false,
      reason: 'ambiguous-id',
      detail: [WORKER_ID, TWIN],
    })
  })

  it('should refuse an empty id as bad input naming registration lag', async () => {
    const { sleep } = sleeper()

    const resolved = await resolveSessionId('', rosterOf([]), { sleep })

    expect(resolved).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(resolved.ok ? '' : resolved.message).toMatch(/registered/)
  })

  it('should refuse an id in neither form as bad input with no roster read', async () => {
    const { sleep } = sleeper()
    let reads = 0

    const resolved = await resolveSessionId(
      'v28.1-trigger-escalation',
      async () => {
        reads += 1
        return []
      },
      { sleep },
    )

    expect(resolved).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(reads).toBe(0)
  })
})
