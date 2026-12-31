import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { liveTasks, locateTask } from '@/tasks/locate'

let ROOT: string
let TASKS: string
let BACKLOG: string

function seed(dir: string, ...names: readonly string[]): void {
  mkdirSync(dir, { recursive: true })
  for (const name of names) writeFileSync(join(dir, name), '')
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-tasks-locate-'))
  TASKS = join(ROOT, '.canon', 'tasks')
  BACKLOG = join(TASKS, 'backlog')
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('locateTask', () => {
  it('should find a task loose on the board', () => {
    seed(TASKS, 'v1.0-live.md')

    expect(locateTask(ROOT, 'v1.0-live')).toEqual({
      stem: 'v1.0-live',
      dir: TASKS,
      path: join(TASKS, 'v1.0-live.md'),
      parked: false,
    })
  })

  it('should find a parked task in the backlog folder', () => {
    seed(BACKLOG, 'v1.1-parked.md')

    expect(locateTask(ROOT, 'v1.1-parked')).toEqual({
      stem: 'v1.1-parked',
      dir: BACKLOG,
      path: join(BACKLOG, 'v1.1-parked.md'),
      parked: true,
    })
  })

  it('should answer the loose file for a task in both folders', () => {
    seed(TASKS, 'v1.0-twice.md')
    seed(BACKLOG, 'v1.0-twice.md')

    expect(locateTask(ROOT, 'v1.0-twice')?.parked).toBe(false)
  })

  it('should answer nothing for an archived task', () => {
    seed(join(TASKS, 'archive'), 'v0.9-done.md')

    expect(locateTask(ROOT, 'v0.9-done')).toBeUndefined()
  })
})

describe('liveTasks', () => {
  it('should list both folders in stem order without the files that are no task', async () => {
    seed(TASKS, 'v1.0-a.md', 'v1.2-c.md', 'index.md', 'priority.md')
    seed(BACKLOG, 'v1.1-b.md', 'index.md')

    const tasks = await liveTasks(ROOT)

    expect(tasks.map(({ stem, parked }) => [stem, parked])).toEqual([
      ['v1.0-a', false],
      ['v1.1-b', true],
      ['v1.2-c', false],
    ])
  })

  it('should list a task in both folders once, as the loose file', async () => {
    seed(TASKS, 'v1.0-twice.md')
    seed(BACKLOG, 'v1.0-twice.md')

    const tasks = await liveTasks(ROOT)

    expect(tasks.map(({ stem, parked }) => [stem, parked])).toEqual([
      ['v1.0-twice', false],
    ])
  })

  it('should list an old board carrying a backlog.md and no backlog folder', async () => {
    seed(TASKS, 'v1.0-a.md', 'backlog.md')

    const tasks = await liveTasks(ROOT)

    expect(tasks.map(({ stem }) => stem)).toEqual(['v1.0-a'])
  })

  it('should read a project with no board as holding nothing', async () => {
    expect(await liveTasks(ROOT)).toEqual([])
  })
})
