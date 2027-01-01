import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readSessions, tasksDir } from '@/tasks/archive'
import {
  recordSession,
  resolveSessionId,
  type RosterRow,
  writePullRequestLine,
  writeSessionsLine,
} from '@/tasks/record'
import { ROOT, seedTask, readTask, useRoot } from '@/tasks/record/fixture'

useRoot()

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
      `| [v28.1: A task](${stem}.md) | planning | worker-a (opus, high) |`,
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
