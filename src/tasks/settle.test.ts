import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { archiveTask, tasksDir } from '@/tasks/archive'
import { ROOT, seedTask, useRoot } from '@/tasks/archive/fixture'
import { settleTask } from '@/tasks/settle'

useRoot()

const STEM = 'v28.1-trigger-escalation'

function archiveCommand(number: number): string {
  return `canon tasks archive --pull-request ${number} --root '${ROOT}'`
}

describe('settleTask', () => {
  it('should report ready with the archive command over a finished task still on the board', async () => {
    await seedTask({ pullRequest: 7 })

    expect(await settleTask(ROOT, 7)).toEqual({
      state: 'ready',
      tasks: [STEM],
      next: archiveCommand(7),
    })
  })

  it('should leave the ready task where it was', async () => {
    await seedTask({ pullRequest: 7 })

    await settleTask(ROOT, 7)

    expect(await settleTask(ROOT, 7)).toMatchObject({ state: 'ready' })
  })

  it('should report blocked with the reason the archive refuses on while an outcome is open', async () => {
    await seedTask({
      pullRequest: 7,
      outcomes: '- [x] Outcome: it shipped\n- [ ] Outcome: it is documented',
    })
    const refusal = await archiveTask(ROOT, { kind: 'pull-request', number: 7 })

    const settled = await settleTask(ROOT, 7)

    expect(settled).toMatchObject({
      state: 'blocked',
      tasks: [STEM],
      reason: 'open-outcomes',
      next: archiveCommand(7),
    })
    expect(settled).toMatchObject({
      message: refusal.ok ? undefined : refusal.message,
    })
  })

  it('should report blocked on earlier-slice when a later number is listed', async () => {
    await seedTask({ pullRequest: [7, 9] })

    expect(await settleTask(ROOT, 7)).toMatchObject({
      state: 'blocked',
      tasks: [STEM],
      reason: 'earlier-slice',
    })
  })

  it('should name both tasks rather than pick one when two list the pull request', async () => {
    await seedTask({ stem: 'v1.0-first', pullRequest: 7 })
    await seedTask({ stem: 'v2.0-second', pullRequest: 7 })

    expect(await settleTask(ROOT, 7)).toMatchObject({
      state: 'blocked',
      tasks: ['v1.0-first', 'v2.0-second'],
      reason: 'ambiguous',
    })
  })

  it('should report archived once the task sits in the archive folder', async () => {
    await seedTask({ pullRequest: 7 })
    await archiveTask(ROOT, { kind: 'pull-request', number: 7 })

    expect(await settleTask(ROOT, 7)).toEqual({
      state: 'archived',
      tasks: [STEM],
    })
  })

  it('should report ready while an archived task still has a row on the board', async () => {
    await seedTask({ pullRequest: 7 })
    await archiveTask(ROOT, { kind: 'pull-request', number: 7 })
    await writeFile(
      join(tasksDir(ROOT), 'priority.md'),
      `| [${STEM}](${STEM}.md) | |\n`,
    )

    expect(await settleTask(ROOT, 7)).toEqual({
      state: 'ready',
      tasks: [STEM],
      next: archiveCommand(7),
    })
  })

  it('should report no-task when neither folder names the pull request', async () => {
    await seedTask({ pullRequest: 7 })

    expect(await settleTask(ROOT, 8)).toEqual({ state: 'no-task' })
  })

  it('should report no-board in a repository without one', async () => {
    expect(await settleTask(ROOT, 7)).toEqual({ state: 'no-board' })
  })

  it('should report unread rather than throw when a task file cannot be read', async () => {
    mkdirSync(join(tasksDir(ROOT), 'v1.0-a-folder.md'), { recursive: true })

    expect(await settleTask(ROOT, 7)).toMatchObject({
      state: 'unread',
      message: expect.stringContaining('EISDIR'),
    })
  })
})
