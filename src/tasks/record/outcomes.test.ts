import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readOutcomes, tasksDir } from '@/tasks/archive'
import {
  appendOutcomeLines,
  closeOutcomeLines,
  closeOutcomes,
} from '@/tasks/record'
import {
  ROOT,
  INDEX_SEED,
  seedTask,
  readTask,
  useRoot,
} from '@/tasks/record/fixture'

useRoot()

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
