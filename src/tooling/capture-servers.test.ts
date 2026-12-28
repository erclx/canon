import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  copyWrites,
  portForSlot,
  readPreviewWrites,
} from '../../tooling/web/configs/e2e/capture-servers'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'capture-servers-'))
  mkdirSync(join(root, '.git'))
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

describe('readPreviewWrites', () => {
  it('should read none without a config file', () => {
    expect(readPreviewWrites(root)).toEqual({ kind: 'none' })
  })

  it('should read the flat table for an app at the root', () => {
    write(
      'canon/config/app.toml',
      '[preview]\nwrites = ["data"]\nkeep = ["data/.run"]\nenv = "DATA_ROOT"\n',
    )

    expect(readPreviewWrites(root)).toEqual({
      kind: 'read',
      preview: {
        root,
        env: 'DATA_ROOT',
        writes: ['data'],
        keep: ['data/.run'],
      },
    })
  })

  it('should read the target naming the folder an app runs from', () => {
    write(
      'canon/config/app.toml',
      '[preview]\nwrites = ["data"]\n[preview.targets.web]\nroot = "web"\nwrites = ["web/saved"]\n',
    )
    mkdirSync(join(root, 'web'))

    expect(readPreviewWrites(join(root, 'web'))).toMatchObject({
      kind: 'read',
      preview: { root, writes: ['web/saved'] },
    })
  })

  it('should not lend the flat table to an app in another folder', () => {
    write('canon/config/app.toml', '[preview]\nwrites = ["data"]\n')
    mkdirSync(join(root, 'web'))

    expect(readPreviewWrites(join(root, 'web'))).toEqual({ kind: 'none' })
  })

  it('should read preview.json in a project that has not moved it yet', () => {
    write('canon/config/preview.json', '{"writes":["data"]}')

    expect(readPreviewWrites(root)).toMatchObject({
      kind: 'read',
      preview: { env: 'CANON_PREVIEW_ROOT', writes: ['data'] },
    })
  })

  it.each([
    ['a path leaving the project', '[preview]\nwrites = ["../data"]\n'],
    ['writes that is no list', '[preview]\nwrites = "data"\n'],
    ['a file that does not parse', '[preview\n'],
  ])('should refuse %s', (_label, text) => {
    write('canon/config/app.toml', text)

    expect(readPreviewWrites(root)).toMatchObject({ kind: 'refused' })
  })
})

describe('copyWrites', () => {
  const EDITED = new Date('2026-01-01T00:00:00Z')

  it('should keep the times of files and folders', () => {
    write('data/board/one.txt', 'one')
    for (const item of ['data/board/one.txt', 'data/board', 'data']) {
      utimesSync(join(root, item), EDITED, EDITED)
    }

    copyWrites(root, join(root, 'copy'), { writes: ['data'], keep: [] })

    const times = ['data/board/one.txt', 'data/board', 'data'].map(
      (item) => statSync(join(root, 'copy', item)).mtime,
    )
    expect(times).toEqual([EDITED, EDITED, EDITED])
  })

  it.each([
    ['plain', 'data', 'data/.run'],
    ['ending in a slash', 'data/', 'data/.run/'],
  ])(
    'should leave out a running server own state under paths %s',
    (_label, writes, keep) => {
      write('data/one.txt', 'one')
      write('data/.run/address.json', '{}')

      copyWrites(root, join(root, 'copy'), { writes: [writes], keep: [keep] })

      expect(readFileSync(join(root, 'copy/data/one.txt'), 'utf8')).toBe('one')
      expect(existsSync(join(root, 'copy/data/.run'))).toBe(false)
    },
  )

  it('should pass over a path the project has not made yet', () => {
    copyWrites(root, join(root, 'copy'), { writes: ['data'], keep: [] })

    expect(existsSync(join(root, 'copy/data'))).toBe(false)
  })
})

describe('portForSlot', () => {
  it('should pass over a port something already serves', async () => {
    const taken = await portForSlot(3)
    const server = createServer()
    await new Promise<void>((resolve) =>
      server.listen(taken, '127.0.0.1', resolve),
    )

    const next = await portForSlot(3)
    await new Promise((resolve) => server.close(resolve))

    expect(next).not.toBe(taken)
    expect(Math.abs(next - taken) % 8).toBe(0)
  })
})
