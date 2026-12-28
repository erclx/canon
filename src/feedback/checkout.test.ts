import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { noteCheckout, readCheckout } from '@/feedback/checkout'
import { gitEnv } from '@/git/env'

const CANON = '@erclx/canon'
const NO_SCRATCH: readonly string[] = []

let base: string
let record: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'feedback-checkout-')))
  record = join(base, 'state', 'checkout.json')
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

function project(folder: string, name: string, board = true): string {
  const root = join(base, folder)
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name }))
  if (board) mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })
  return root
}

function storeRecord(path: unknown): void {
  mkdirSync(join(base, 'state'), { recursive: true })
  writeFileSync(record, JSON.stringify({ version: 1, path }))
}

describe('readCheckout', () => {
  it('should return the recorded checkout while it holds a board', () => {
    const root = project('canon', CANON)
    storeRecord(root)

    expect(readCheckout(record)).toBe(root)
  })

  it('should find nothing when no command has recorded a checkout', () => {
    expect(readCheckout(record)).toBeUndefined()
  })

  it('should ignore a record whose folder has moved', () => {
    storeRecord(join(base, 'gone'))

    expect(readCheckout(record)).toBeUndefined()
  })

  it('should ignore a recorded checkout with no board', () => {
    storeRecord(project('canon', CANON, false))

    expect(readCheckout(record)).toBeUndefined()
  })

  it('should ignore a record whose folder is now another project', () => {
    storeRecord(project('canon', 'some-app'))

    expect(readCheckout(record)).toBeUndefined()
  })

  it('should ignore a record that is not JSON', () => {
    storeRecord('unused')
    writeFileSync(record, '{"path":')

    expect(readCheckout(record)).toBeUndefined()
  })

  it('should ignore a record holding no path', () => {
    storeRecord(42)

    expect(readCheckout(record)).toBeUndefined()
  })
})

describe('noteCheckout', () => {
  async function git(cwd: string, ...args: string[]): Promise<void> {
    await execa('git', ['-C', cwd, ...args], {
      env: gitEnv(),
      extendEnv: false,
    })
  }

  async function repository(folder: string, name: string): Promise<string> {
    const root = project(folder, name)
    await git(root, 'init', '-q')
    await git(root, 'add', 'package.json')
    await git(
      root,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      'commit',
      '-qm',
      'init',
      '--no-verify',
    )
    return root
  }

  it('should record the checkout from a folder inside it', async () => {
    const root = await repository('canon', CANON)
    const nested = join(root, 'src')
    mkdirSync(nested)

    await noteCheckout(nested, record, NO_SCRATCH)

    expect(readCheckout(record)).toBe(root)
  })

  it('should record the main checkout from a linked worktree', async () => {
    const root = await repository('canon', CANON)
    const linked = join(base, 'linked')
    await git(root, 'worktree', 'add', '-q', linked)

    await noteCheckout(linked, record, NO_SCRATCH)

    expect(readCheckout(record)).toBe(root)
  })

  it('should replace a record naming another folder', async () => {
    storeRecord(join(base, 'gone'))
    const root = await repository('canon', CANON)

    await noteCheckout(root, record, NO_SCRATCH)

    expect(readCheckout(record)).toBe(root)
  })

  it('should keep the record when the checkout holds no board', async () => {
    const kept = project('kept', CANON)
    storeRecord(kept)
    const bare = await repository('clone', CANON)
    rmSync(join(bare, '.canon'), { recursive: true })

    await noteCheckout(bare, record, NO_SCRATCH)

    expect(readCheckout(record)).toBe(kept)
  })

  it('should record nothing from another project', async () => {
    const root = await repository('app', 'some-app')

    await noteCheckout(root, record, NO_SCRATCH)

    expect(existsSync(record)).toBe(false)
  })

  it('should record nothing for a checkout under a scratch root', async () => {
    const root = await repository('canon', CANON)

    await noteCheckout(root, record, [base])

    expect(existsSync(record)).toBe(false)
  })

  it('should not throw when the record cannot be written', async () => {
    const root = await repository('canon', CANON)
    writeFileSync(join(base, 'state'), 'a file where the folder belongs')

    await noteCheckout(root, record, NO_SCRATCH)

    expect(readCheckout(record)).toBeUndefined()
  })
})
