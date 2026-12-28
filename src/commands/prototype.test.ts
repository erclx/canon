import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCli } from '@/process/harness'
import { fixtureBoard, type FixtureBoard, pageOf } from '@/prototype/fixture'

const RUN_TIMEOUT_MS = 30_000
const ASKED = ['--what', 'A change.', '--who', 'the operator']

let board: FixtureBoard

beforeEach(() => {
  board = fixtureBoard()
})

afterEach(() => {
  rmSync(board.root, { recursive: true, force: true })
})

function run(...args: string[]) {
  const result = runCli(['prototype', ...args, '--json'], { cwd: board.root })
  return { exitCode: result.status, record: JSON.parse(result.stdout) }
}

describe('canon prototype publish', () => {
  it(
    'should report the version, its files, and the frames it wrote',
    () => {
      const folder = board.prototype('prototype', pageOf('<p>one</p>'))

      const result = run('publish', folder, ...ASKED, '--look', 'same')

      expect(result).toEqual({
        exitCode: 0,
        record: {
          ok: true,
          published: true,
          version: 1,
          look: 'same',
          source: join(folder, 'source', 'v01.html'),
          shown: join(folder, 'v01.html'),
          frames: [
            join(board.project, 'prototype', 'prototype-1280.html'),
            join(board.project, 'prototype', 'prototype-390.html'),
          ],
          unlisted: [],
        },
      })
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should exit 0 on an unchanged page and say it published nothing',
    () => {
      const folder = board.prototype('prototype', pageOf('<p>one</p>'))
      run('publish', folder, ...ASKED, '--look', 'same')

      const result = run('publish', folder, ...ASKED, '--look', 'same')

      expect(result).toEqual({
        exitCode: 0,
        record: { ok: true, published: false, version: 1, unlisted: [] },
      })
    },
    RUN_TIMEOUT_MS,
  )

  it.each([
    ['no change', ['--who', 'the operator', '--look', 'same'], 'what-missing'],
    ['no asker', ['--what', 'A change.', '--look', 'same'], 'who-missing'],
    ['no look', ASKED, 'look-missing'],
    [
      'a frame the board has not',
      [...ASKED, '--look', 'prototype/arm-9-1280'],
      'look-frame-missing',
    ],
  ])(
    'should refuse %s with its reason',
    (_name, flags, reason) => {
      const folder = board.prototype('prototype', pageOf(''))

      expect(run('publish', folder, ...flags)).toMatchObject({
        exitCode: 1,
        record: { ok: false, reason },
      })
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should refuse a folder with no page.html',
    () => {
      const folder = board.prototype('prototype', pageOf(''))
      rmSync(join(folder, 'page.html'))

      expect(run('publish', folder, ...ASKED, '--look', 'same')).toMatchObject({
        exitCode: 1,
        record: { reason: 'no-page' },
      })
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should refuse a board page with no prototype frame',
    () => {
      const folder = board.prototype('prototype', pageOf(''), [])

      expect(run('publish', folder, ...ASKED, '--look', 'same')).toMatchObject({
        exitCode: 1,
        record: { reason: 'no-prototype-frame' },
      })
    },
    RUN_TIMEOUT_MS,
  )
})

describe('canon prototype build', () => {
  it(
    'should build each folder named',
    () => {
      const main = board.prototype('prototype', pageOf('<p>main</p>'))
      const other = board.prototype('prototype-2', pageOf('<p>other</p>'))
      run('publish', main, ...ASKED, '--look', 'same')
      run('publish', other, ...ASKED, '--look', 'same')

      expect(run('build', main, other)).toMatchObject({
        exitCode: 0,
        record: {
          ok: true,
          built: [
            { folder: main, version: 1 },
            { folder: other, version: 1 },
          ],
        },
      })
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should refuse a prototype with no version yet',
    () => {
      const folder = board.prototype('prototype', pageOf(''))

      expect(run('build', folder)).toMatchObject({
        exitCode: 1,
        record: { ok: false, reason: 'no-version' },
      })
    },
    RUN_TIMEOUT_MS,
  )
})
