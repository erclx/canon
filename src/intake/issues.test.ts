import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clusterText, type ItemFixture, seedFiles } from '@/intake/fixture'
import { type IssueHold, readFolderIssues } from '@/intake/issues'

const SLUG = '07-tide-notes'
const FOLDER = `.canon/intake/${SLUG}`

let root: string

function seedItems(items: Readonly<Record<string, ItemFixture>>): void {
  seedFiles(root, {
    [`${FOLDER}/01-exports.md`]: clusterText('Exports', items),
  })
}

function seedTask(path: string, issues: string): void {
  seedFiles(root, {
    [`.canon/tasks/${path}.md`]: `# A task\n\nIssue: ${issues}\n`,
  })
}

async function readOnly(): Promise<IssueHold> {
  const outcome = await readFolderIssues(root, SLUG)
  if (!outcome.ok) throw new Error(outcome.message)
  expect(outcome.issues).toHaveLength(1)
  return outcome.issues[0]
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-intake-issues-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('readFolderIssues', () => {
  it('should hold an issue split over two items until a task cites each', async () => {
    seedItems({
      '1': { title: 'Drops a row (#12)', answer: 'ok' },
      '2': { title: 'Has no name (#12, second half)', answer: 'plan' },
    })
    seedTask('archive/v01.1-rows', '#12')

    const issue = await readOnly()

    expect(issue).toMatchObject({ issue: 12, held: true })
    expect(issue.items.map(({ label, holds }) => [label, holds])).toEqual([
      ['1', true],
      ['2', true],
    ])
  })

  it('should free an issue once every accepted item has a shipped task', async () => {
    seedItems({
      '1': { title: 'Drops a row (#12)', answer: 'ok' },
      '2': { title: 'Has no name (#12)', answer: 'plan' },
    })
    seedTask('archive/v01.1-rows', '#12')
    seedTask('archive/v01.2-names', '#11, #12')

    expect(await readOnly()).toMatchObject({ held: false })
  })

  it('should count an agreed group as the one task that ships it', async () => {
    seedItems({
      '1': { title: 'Drops a row (#12)', answer: 'ok' },
      '2': { title: 'Has no name (#12)', answer: 'plan' },
    })
    seedFiles(root, {
      [`${FOLDER}/00-overview.md`]:
        '## Ready\n\n- Bundle rows: `01-exports.md` items 1 and 2, agreed by the operator on 2026-12-28\n',
    })
    seedTask('archive/v01.1-rows', '#12')

    expect(await readOnly()).toMatchObject({ held: false })
  })

  it('should not hold an issue on its declined half', async () => {
    seedItems({
      '1': { title: 'Drops a row (#12)', answer: 'decline' },
      '2': { title: 'Has no name (#12)', answer: 'ok' },
    })
    seedTask('v01.1-names', '#12')

    const issue = await readOnly()

    expect(issue.items.map(({ holds }) => holds)).toEqual([false, false])
    expect(issue.tasks).toEqual([
      {
        stem: 'v01.1-names',
        path: '.canon/tasks/v01.1-names.md',
        state: 'live',
        holds: true,
      },
    ])
    expect(issue.held).toBe(true)
  })

  it('should count a parked task as the live one carrying the issue', async () => {
    seedItems({ '1': { title: 'Drops a row (#12)', answer: 'ok' } })
    seedTask('backlog/v01.1-rows', '#12')

    expect((await readOnly()).tasks).toEqual([
      {
        stem: 'v01.1-rows',
        path: '.canon/tasks/backlog/v01.1-rows.md',
        state: 'live',
        holds: true,
      },
    ])
  })

  it('should hold an accepted issue no task cites', async () => {
    seedItems({ '1': { title: 'Drops a row (#12)', answer: 'ok' } })
    seedTask('v01.1-other', '#123')

    expect(await readOnly()).toMatchObject({ held: true, tasks: [] })
  })

  it('should hold an issue whose only task was declined', async () => {
    seedItems({ '1': { title: 'Drops a row (#12)', answer: 'ok' } })
    seedTask('declined/v01.1-rows', '#12')

    expect(await readOnly()).toMatchObject({
      held: true,
      tasks: [{ state: 'declined', holds: false }],
    })
  })

  it.each([undefined, 'sketch', 'ask', 'later'])(
    'should hold an issue answered %s even when a task shipped',
    async (answer) => {
      seedItems({ '1': { title: 'Drops a row (#12)', answer } })
      seedTask('archive/v01.1-rows', '#12')

      expect(await readOnly()).toMatchObject({ held: true })
    },
  )

  it('should not count a number outside the heading reference', async () => {
    seedItems({
      '1': {
        title: 'Issue #14 has no reply (#12)',
        open: 'Does it wait on (#13)?',
      },
    })

    expect(await readOnly()).toMatchObject({ issue: 12 })
  })

  it('should list issues by number', async () => {
    seedItems({
      '1': { title: 'Drops a row (#120, #9)' },
      '2': { title: 'Has no name (#12)' },
    })

    expect(await readFolderIssues(root, SLUG)).toMatchObject({
      issues: [{ issue: 9 }, { issue: 12 }, { issue: 120 }],
    })
  })
})
