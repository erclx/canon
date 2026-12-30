import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

describe('canon pr hold', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-pr-hold-'))
    mkdirSync(join(root, 'bin'))
    copyFileSync(
      join(import.meta.dirname, '../fixtures/gh-hold.sh'),
      join(root, 'bin', 'gh'),
    )
    chmodSync(join(root, 'bin', 'gh'), 0o755)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const has = (name: string) => existsSync(join(root, name))
  const set = (name: string) => writeFileSync(join(root, name), '')

  async function runHold(...args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'hold', ...args, '--json', '--root', root],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
          FAKE_DIR: root,
          GH_REPO: 'o/r',
          CANON_GH_ETAGS: 'off',
        },
      },
    )
    return { exit: result.exitCode, record: JSON.parse(result.stdout) }
  }

  it('should create the label a repository lacks, then hold the pull request', async () => {
    const { exit, record } = await runHold('7')

    expect(exit).toBe(0)
    expect(record).toEqual({
      root,
      reason: 'held',
      isOk: true,
      number: 7,
      isChanged: true,
    })
    expect(has('held')).toBe(true)
  })

  it('should leave a label the repository carries as it is', async () => {
    set('label')

    await runHold('7')

    const calls = readFileSync(join(root, 'calls'), 'utf8').split('\n')
    expect(calls.filter((call) => call.includes('-X POST'))).toHaveLength(1)
    expect(has('held')).toBe(true)
  })

  it('should take the hold off with --off', async () => {
    set('label')
    set('held')

    const { exit, record } = await runHold('7', '--off')

    expect(exit).toBe(0)
    expect(record).toMatchObject({ reason: 'released', isChanged: true })
    expect(has('held')).toBe(false)
  })

  it('should refuse a number naming no pull request', async () => {
    const { exit, record } = await runHold('404')

    expect(exit).toBe(1)
    expect(record).toMatchObject({ reason: 'no-pull', number: 404 })
  })

  it('should refuse a malformed number before any call', async () => {
    const { exit, record } = await runHold('33x8')

    expect(exit).toBe(1)
    expect(record).toMatchObject({ reason: 'bad-input', input: '33x8' })
    expect(has('calls')).toBe(false)
  })
})
