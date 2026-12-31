import { describe, expect, it } from 'vitest'
import { type CanonRun, PASS } from '@/hooks/check'
import { recordsIndex } from '@/hooks/records-index'

const ROOT = '/repo'

/** Runs the hook on one edited path against a `canon` that exits as told, recording each call. */
async function edit(path: string, exitCode = 0) {
  const calls: string[][] = []
  const run: CanonRun = { exitCode, stdout: '', output: 'ERROR: broken' }
  const answer = await recordsIndex({
    canon: async (args) => {
      calls.push([...args])
      return run
    },
    payload: { tool_name: 'Edit', tool_input: { file_path: path } },
    project: ROOT,
  })
  return { calls, answer }
}

describe('recordsIndex', () => {
  it('should regenerate from the path of an edited parked task', async () => {
    const path = `${ROOT}/.canon/tasks/backlog/v1.0-parked.md`

    const { calls } = await edit(path)

    expect(calls).toEqual([
      ['indexes', 'regen', '--no-stage', '--root', ROOT, path],
    ])
  })

  it.each([
    ['the board index', 'index.md'],
    ['the backlog index', 'backlog/index.md'],
    ['an archived task', 'archive/v0.9-done.md'],
    ['a declined task', 'declined/v0.8-dropped.md'],
  ])('should leave an edit to %s alone', async (_, name) => {
    const { calls, answer } = await edit(`${ROOT}/.canon/tasks/${name}`)

    expect(calls).toEqual([])
    expect(answer).toEqual(PASS)
  })

  it.each([
    ['backlog/v1.0-parked.md', '.canon/tasks/backlog/index.md'],
    ['v1.0-live.md', '.canon/tasks/index.md'],
  ])(
    'should name the stale index after a failed regen of %s',
    async (name, index) => {
      const { answer } = await edit(`${ROOT}/.canon/tasks/${name}`, 1)

      expect(JSON.stringify(answer)).toContain(`so ${index} is now stale`)
    },
  )
})
