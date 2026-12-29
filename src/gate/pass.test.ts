import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CommandResult, RunCommand } from '@/gate/measures'
import { openPass } from '@/gate/pass'
import { commandRunner } from '@/gate/sequencer'
import { gitEnv } from '@/git/env'

const BASE = 'a'.repeat(40)

describe('a remembered pass', () => {
  let scratch: string
  let root: string

  const git = (cwd: string, ...args: string[]): string =>
    execaSync('git', args, {
      cwd,
      env: {
        ...gitEnv(),
        GIT_AUTHOR_NAME: 'T',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 'T',
        GIT_COMMITTER_EMAIL: 't@example.com',
      },
      extendEnv: false,
    }).stdout

  const write = (path: string, content: string, at = root): void => {
    mkdirSync(dirname(join(at, path)), { recursive: true })
    writeFileSync(join(at, path), content)
  }

  const open = (at = root, run: RunCommand = commandRunner(at)) =>
    openPass({ root: at, run, stagedPathspecs: ['*index.md'] })

  const keep = async (at = root): Promise<void> => {
    expect(await (await open(at)).keep(BASE)).toBeUndefined()
  }

  /** The real runner, except that `tool` answers with `answer`. */
  const withTool =
    (tool: string, answer: Partial<CommandResult>): RunCommand =>
    async (argv, env) =>
      argv[0] === tool
        ? { exitCode: 0, stdout: '', stderr: '', all: '', ...answer }
        : commandRunner(root)(argv, env)

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'canon-gate-pass-')))
    root = join(scratch, 'repo')
    mkdirSync(root)
    write('package.json', JSON.stringify({ name: 'fixture' }))
    write('.gitignore', 'node_modules/\n')
    write('src/a.ts', 'one\n')
    write('docs/index.md', 'index\n')
    git(root, 'init', '-q', '--initial-branch=main')
    git(root, 'add', '--all')
    git(root, 'commit', '-q', '-m', 'first')
  })

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true })
  })

  it('should hold for the same content and base', async () => {
    await keep()

    expect((await open()).holds(BASE)).toBe(true)
  })

  it('should not hold before any run passed', async () => {
    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold against another merge base', async () => {
    await keep()

    expect((await open()).holds('b'.repeat(40))).toBe(false)
  })

  it('should not hold once a tracked file is edited', async () => {
    await keep()
    write('src/a.ts', 'two\n')

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold once a tracked file is deleted', async () => {
    await keep()
    rmSync(join(root, 'src/a.ts'))

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold once an untracked file appears', async () => {
    await keep()
    write('src/b.ts', 'new\n')

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold once an untracked file is edited', async () => {
    write('src/b.ts', 'new\n')
    await keep()
    write('src/b.ts', 'old\n')

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold once an untracked file is tracked', async () => {
    write('src/b.ts', 'new\n')
    await keep()
    git(root, 'add', 'src/b.ts')

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should hold across a commit of the content that passed', async () => {
    write('src/a.ts', 'two\n')
    await keep()
    git(root, 'commit', '-q', '--all', '-m', 'second')

    expect((await open()).holds(BASE)).toBe(true)
  })

  it('should not hold once a file a stage wants staged is unstaged', async () => {
    write('docs/index.md', 'regenerated\n')
    git(root, 'add', 'docs/index.md')
    await keep()
    git(root, 'reset', '-q')

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should see a same-size edit made in the second the index was written', async () => {
    const file = join(root, 'src/a.ts')
    const index = join(root, '.git/index')
    const second = Math.floor(Date.now() / 1000) - 60
    git(root, 'config', 'core.trustctime', 'false')
    utimesSync(file, second, second)
    git(root, 'update-index', '--refresh')
    utimesSync(index, second, second)
    await keep()

    writeFileSync(file, 'two\n')
    utimesSync(file, second, second)

    expect(statSync(file).size).toBe('one\n'.length)
    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should not hold once a tool a stage runs changes version', async () => {
    const old = withTool('shfmt', { stdout: 'v3.8.0' })
    await (await open(root, old)).keep(BASE)

    const upgraded = withTool('shfmt', { stdout: 'v3.9.0' })
    expect((await open(root, upgraded)).holds(BASE)).toBe(false)
    expect((await open(root, old)).holds(BASE)).toBe(true)
  })

  it('should not hold once an absent tool is installed', async () => {
    const absent = withTool('claude', {
      exitCode: 1,
      spawnError: 'claude is not on PATH',
    })
    await (await open(root, absent)).keep(BASE)

    const installed = withTool('claude', { stdout: '2.1.0' })
    expect((await open(root, absent)).holds(BASE)).toBe(true)
    expect((await open(root, installed)).holds(BASE)).toBe(false)
  })

  it('should keep no pass when a tool reports no version', async () => {
    const broken = withTool('shfmt', { exitCode: 2 })
    const pass = await open(root, broken)

    expect(await pass.keep(BASE)).toContain('shfmt')
    expect((await open(root, broken)).holds(BASE)).toBe(false)
  })

  it('should not hold once an installed package changes version', async () => {
    const manifest = 'node_modules/oxlint/package.json'
    write('package.json', JSON.stringify({ devDependencies: { oxlint: '1' } }))
    write(manifest, JSON.stringify({ version: '1.0.0' }))
    await keep()
    write(manifest, JSON.stringify({ version: '1.1.0' }))

    expect((await open()).holds(BASE)).toBe(false)
  })

  it.each([
    ['scoped', 'node_modules/@types/node/package.json'],
    ['nested', 'node_modules/vite/node_modules/esbuild/package.json'],
  ])(
    'should not hold once a %s package no manifest here names changes version',
    async (_, manifest) => {
      write(manifest, JSON.stringify({ version: '1.0.0' }))
      await keep()
      write(manifest, JSON.stringify({ version: '1.1.0' }))

      expect((await open()).holds(BASE)).toBe(false)
    },
  )

  it('should hold after a tool rewrites its cache under node_modules', async () => {
    write('node_modules/.vite/vitest/results.json', '{"version":"1"}')
    await keep()
    write('node_modules/.vite/vitest/results.json', '{"version":"2"}')

    expect((await open()).holds(BASE)).toBe(true)
  })

  it('should keep no pass when a declared package is not installed', async () => {
    write('package.json', JSON.stringify({ devDependencies: { oxlint: '1' } }))

    expect(await (await open()).keep(BASE)).toContain('oxlint')
  })

  it('should keep no pass when the content changed during the run', async () => {
    const pass = await open()
    write('src/a.ts', 'two\n')

    expect(await pass.keep(BASE)).toContain('changed')
    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should keep no pass over a nested repository, whose content git cannot hold', async () => {
    const nested = join(root, 'nested')
    write('b.ts', 'inner\n', nested)
    git(nested, 'init', '-q')
    git(nested, 'add', '--all')
    git(nested, 'commit', '-q', '-m', 'inner')

    expect(await (await open()).keep(BASE)).toContain('git')
  })

  it('should not hold once dropped', async () => {
    await keep()
    ;(await open()).drop()

    expect((await open()).holds(BASE)).toBe(false)
  })

  it('should never read a pass another worktree kept', async () => {
    const linked = join(scratch, 'linked')
    git(root, 'worktree', 'add', '-q', '-b', 'side', linked)
    await keep()

    expect((await open(linked)).holds(BASE)).toBe(false)
    expect((await open()).holds(BASE)).toBe(true)
  })

  it('should leave the index and the working tree as it found them', async () => {
    write('src/b.ts', 'new\n')
    const before = git(root, 'status', '--porcelain')
    await keep()

    expect(git(root, 'status', '--porcelain')).toBe(before)
    expect(existsSync(join(root, '.git/index.lock'))).toBe(false)
  })
})
