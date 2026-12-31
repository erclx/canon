import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { backlogDir } from '@/tasks/locate'
import { validateBoard } from '@/tasks/validate'
import {
  boardBody,
  inFlightTable,
  needsPlanTable,
  parkedTable,
  ROOT,
  seedBacklog,
  seedBoard,
  seedParkedTask,
  seedPlan,
  seedTask,
  useRoot,
} from '@/tasks/validate/fixture'

useRoot()

const EMPTY_BOARD = boardBody([needsPlanTable([])])

async function validate() {
  const report = await validateBoard(ROOT)
  if (!report.ok) throw new Error(report.message)
  return report
}

describe('a parked task', () => {
  it('should count as a task on the backlog and as placed', async () => {
    await seedBoard(EMPTY_BOARD)
    await seedParkedTask('v1.0-parked')

    expect(await validate()).toMatchObject({
      backlog: 1,
      tasks: 1,
      findings: [],
      unplaced: [],
    })
  })

  it('should be reported when it also holds a row', async () => {
    await seedPlan('v1.0-parked')
    await seedBoard(boardBody([inFlightTable([{ stem: 'v1.0-parked' }])]))
    await seedParkedTask('v1.0-parked')

    const { findings } = await validate()

    expect(findings).toMatchObject([
      { kind: 'row-duplicated', subject: 'v1.0-parked' },
    ])
    expect(findings[0].message).toContain('backlog folder')
  })

  it('should be reported when a loose copy sits beside it', async () => {
    await seedBoard(EMPTY_BOARD)
    await seedTask('v1.0-twice')
    await seedParkedTask('v1.0-twice')

    const report = await validate()

    expect(report.tasks).toBe(1)
    expect(report.findings).toMatchObject([
      { kind: 'row-duplicated', subject: 'v1.0-twice' },
    ])
  })

  it('should have its frontmatter read', async () => {
    await seedBoard(EMPTY_BOARD)
    await seedParkedTask('v1.0-parked')
    await writeFile(
      join(backlogDir(ROOT), 'v1.0-parked.md'),
      "---\ntitle: 'it's broken'\n---\n",
    )

    expect((await validate()).findings).toMatchObject([
      { kind: 'frontmatter-invalid', subject: 'v1.0-parked' },
    ])
  })

  it.each([
    ['by label', 'After v1.0'],
    ['by link', 'After [v1.0](backlog/v1.0-parked.md)'],
  ])('should hold a row waiting on it, cited %s', async (_, waiting) => {
    await seedPlan('v2.0-queued')
    await seedTask('v2.0-queued')
    await seedParkedTask('v1.0-parked')
    await seedBoard(
      boardBody([
        parkedTable([`| [v2.0](v2.0-queued.md) | \`src/a.ts\` | ${waiting} |`]),
      ]),
    )

    expect(await validate()).toMatchObject({ findings: [], untested: [] })
  })
})

describe('a board halfway through the move', () => {
  it('should count a task once whose line outlived its move', async () => {
    await seedBoard(EMPTY_BOARD)
    await seedBacklog(['- [v1.0](v1.0-moved.md)', '- [v1.1](v1.1-waiting.md)'])
    await seedParkedTask('v1.0-moved')
    await seedTask('v1.1-waiting')

    expect(await validate()).toMatchObject({
      backlog: 2,
      tasks: 2,
      findings: [],
      unplaced: [],
    })
  })
})
