import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handOver, readMainCode } from '@/commands/pr/main-code'

const IDENTITY = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
}

let temp: string
let main: string
let other: string

const git = (cwd: string, ...args: string[]): void => {
  execaSync('git', ['-C', cwd, ...args], { env: IDENTITY })
}

function commit(cwd: string, path: string, text: string): void {
  mkdirSync(join(cwd, path, '..'), { recursive: true })
  writeFileSync(join(cwd, path), text)
  git(cwd, 'add', '.')
  git(cwd, 'commit', '-q', '-m', path)
}

/** Lands a change on origin/main from a second clone, as a merge on GitHub does. */
function landOnOrigin(path: string): void {
  commit(other, path, 'changed\n')
  git(other, 'push', '-q', 'origin', 'main')
}

beforeEach(async () => {
  temp = realpathSync(await mkdtemp(join(tmpdir(), 'canon-main-code-')))
  const origin = join(temp, 'origin.git')
  main = join(temp, 'main')
  other = join(temp, 'other')
  execaSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execaSync('git', ['init', '-q', '-b', 'main', main])
  git(main, 'remote', 'add', 'origin', origin)
  commit(main, 'package.json', '{"name":"@erclx/canon"}\n')
  commit(main, 'src/cli.ts', 'process.exit(0)\n')
  git(main, 'push', '-q', '-u', 'origin', 'main')
  execaSync('git', ['clone', '-q', origin, other])
})

afterEach(() => rm(temp, { recursive: true, force: true }))

describe('readMainCode', () => {
  it('should leave another project on the code already running', async () => {
    commit(main, 'package.json', '{"name":"widgets"}\n')

    expect(await readMainCode(main)).toEqual({ kind: 'running' })
  })

  it('should leave a folder outside git on the code already running', async () => {
    expect(await readMainCode(temp)).toEqual({ kind: 'running' })
  })

  it("should hand an installed canon over to main's own CLI", async () => {
    expect(await readMainCode(main)).toEqual({
      kind: 'hand-over',
      cli: join(main, 'src', 'cli.ts'),
    })
  })

  it("should hand a linked worktree's canon over to main's own CLI", async () => {
    const linked = join(temp, 'linked')
    git(main, 'worktree', 'add', '-q', '-b', 'feat/x', linked)
    commit(linked, 'src/cli.ts', 'process.exit(1)\n')

    expect(await readMainCode(linked, linked)).toEqual({
      kind: 'hand-over',
      cli: join(main, 'src', 'cli.ts'),
    })
  })

  it("should keep running when the code already is main's", async () => {
    expect(await readMainCode(main, main)).toEqual({ kind: 'running' })
  })

  it('should refuse a checkout behind on code and name the pull', async () => {
    landOnOrigin('src/pr/merge.ts')

    const read = await readMainCode(main, main)

    expect(read).toMatchObject({ kind: 'behind', files: ['src/pr/merge.ts'] })
    expect(read).toHaveProperty(
      'message',
      expect.stringContaining(`git -C ${main} pull --ff-only`),
    )
  })

  it('should pass a checkout behind on a document alone', async () => {
    landOnOrigin('docs/a.md')

    expect(await readMainCode(main, main)).toEqual({ kind: 'running' })
  })

  it('should refuse edited code and name the file', async () => {
    writeFileSync(join(main, 'src', 'cli.ts'), 'edited\n')

    const read = await readMainCode(main, main)

    expect(read).toMatchObject({ kind: 'behind', files: ['src/cli.ts'] })
    expect(read).toHaveProperty('message', expect.stringContaining('edited'))
  })

  it('should refuse another branch and name the switch', async () => {
    git(main, 'switch', '-q', '-c', 'feat/y')

    const read = await readMainCode(main, main)

    expect(read).toMatchObject({ kind: 'behind', files: [] })
    expect(read).toHaveProperty(
      'message',
      expect.stringContaining(`git -C ${main} switch main`),
    )
  })

  it('should refuse when origin cannot be read', async () => {
    git(main, 'remote', 'set-url', 'origin', join(temp, 'gone.git'))

    expect(await readMainCode(main, main)).toMatchObject({ kind: 'behind' })
  })
})

describe('handOver', () => {
  it("should answer the CLI's own exit code and pass the arguments on", async () => {
    const cli = join(temp, 'exit.ts')
    writeFileSync(cli, 'process.exit(Number(process.argv[2]))\n')

    expect(await handOver(cli, ['3'])).toBe(3)
  })
})
