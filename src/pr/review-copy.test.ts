import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  installFor,
  makeReviewCopy,
  removeReviewCopies,
  type ReviewCopy,
} from '@/pr/review-copy'

const IDENTITY = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
}

const TOOL = '#!/bin/sh\necho "branch $*"\n'

let temp: string
let repo: string

function git(...args: string[]): string {
  return execaSync('git', ['-C', repo, ...args], { env: IDENTITY }).stdout
}

function write(path: string, text: string, mode = 0o644): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), text, { mode })
}

function commit(): string {
  git('add', '.')
  git('commit', '-q', '-m', 'change')
  return git('rev-parse', 'HEAD')
}

function make(head: string) {
  return makeReviewCopy({ repo, number: 7, commit: head })
}

async function ready(head: string): Promise<ReviewCopy> {
  const made = await make(head)
  if (made.kind !== 'ready') throw new Error(JSON.stringify(made))
  return made.copy
}

/** The first `node_modules/.bin/<name>` from `from` up, the way npm and lint-staged look a command up. */
function searchUp(from: string, name: string): string | undefined {
  const here = join(from, 'node_modules', '.bin', name)
  if (existsSync(here)) return here
  return dirname(from) === from ? undefined : searchUp(dirname(from), name)
}

/** The folders this repository's copies hold, read off git so another run's folders never count. */
function copies(): string[] {
  return git('worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
    .filter((path) => path !== repo)
}

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'canon-review-test-')))
  repo = join(temp, 'repo')
  mkdirSync(repo)
  git('init', '-q', '-b', 'feat/x')
  write('package.json', '{"name":"@scope/tool","bin":{"tool":"cli.sh"}}')
  write('cli.sh', TOOL, 0o755)
})

afterEach(async () => {
  await removeReviewCopies(repo, 7)
  await removeReviewCopies(repo, 8)
  rmSync(temp, { recursive: true, force: true })
})

describe('the copy', () => {
  it('should hold the commit and an empty scratch folder outside the repository', async () => {
    const head = commit()
    write('cli.sh', 'uncommitted')

    const copy = await ready(head)

    expect(dirname(copy.folder)).toBe(realpathSync(tmpdir()))
    expect(readFileSync(join(copy.checkout, 'cli.sh'), 'utf8')).toBe(TOOL)
    expect(readdirSync(copy.scratch)).toEqual([])
    expect(copy).toMatchObject({ commands: ['tool'], missing: [] })
  })

  it("should fetch a fork's commit, which only the pull request's own ref holds", async () => {
    commit()
    const origin = join(temp, 'origin.git')
    execaSync('git', ['clone', '-q', '--bare', repo, origin])
    git('remote', 'add', 'origin', origin)
    const fork = join(temp, 'fork')
    execaSync('git', ['clone', '-q', origin, fork])
    const inFork = (...args: string[]) =>
      execaSync('git', ['-C', fork, ...args], { env: IDENTITY }).stdout
    inFork('commit', '-q', '--allow-empty', '-m', 'from a fork')
    inFork('push', '-q', 'origin', 'HEAD:refs/pull/7/head')

    const made = await make(inFork('rev-parse', 'HEAD'))

    expect(made.kind).toBe('ready')
  })

  it("should give a tool searching up from a scratch repository the branch's command", async () => {
    const copy = await ready(commit())
    const scratchRepo = join(copy.scratch, 'repo')
    mkdirSync(scratchRepo)

    const found = searchUp(scratchRepo, 'tool')

    expect(found).toBe(join(copy.bin, 'tool'))
    expect(execaSync(found ?? '', ['run']).stdout).toBe('branch run')
  })

  it("should give a tool searching up from the checkout the branch's command", async () => {
    const copy = await ready(commit())

    expect(searchUp(copy.checkout, 'tool')).toBe(join(copy.bin, 'tool'))
  })

  it('should give a plain call the command once the bin folder is first on PATH', async () => {
    const copy = await ready(commit())

    const run = execaSync('tool', ['x'], {
      cwd: copy.scratch,
      env: { PATH: `${copy.bin}${delimiter}${process.env.PATH}` },
    })

    expect(run.stdout).toBe('branch x')
  })

  it('should run a command committed without its executable bit', async () => {
    write('plain.sh', TOOL)
    write('package.json', '{"bin":{"plain":"plain.sh"}}')

    const copy = await ready(commit())

    expect(execaSync(join(copy.bin, 'plain'), []).stdout).toBe('branch ')
  })

  it('should name a single command after the package without its scope', async () => {
    write('package.json', '{"name":"@scope/solo","bin":"./cli.sh"}')

    const copy = await ready(commit())

    expect(copy.commands).toEqual(['solo'])
  })

  it('should list a command whose file is not there as missing', async () => {
    write('package.json', '{"bin":{"built":"dist/cli.js","tool":"cli.sh"}}')

    const copy = await ready(commit())

    expect(copy).toMatchObject({ commands: ['tool'], missing: ['built'] })
    expect(readdirSync(copy.bin)).toEqual(['tool'])
  })

  it('should list a command pointing out of the checkout as missing', async () => {
    writeFileSync(join(temp, 'outside.sh'), TOOL)
    write(
      'package.json',
      JSON.stringify({
        bin: { out: join('..', 'outside.sh'), '../up': 'cli.sh' },
      }),
    )

    const copy = await ready(commit())

    expect(copy).toMatchObject({ commands: [], missing: ['../up', 'out'] })
  })

  it.each([
    ['a package file declaring none', '{"name":"x"}'],
    ['a package file that does not parse', '{'],
  ])('should provide no command on %s', async (_, text) => {
    write('package.json', text)

    const copy = await ready(commit())

    expect(copy).toMatchObject({ commands: [], missing: [] })
  })

  it('should run the install the commit declares and name it', async () => {
    write(
      'canon/config/app.toml',
      '[prove]\nrun = ["true"]\npictures = ["a"]\ninstall = ["sh", "-c", "pwd > installed"]\n',
    )

    const copy = await ready(commit())

    expect(copy.install).toEqual(['sh', '-c', 'pwd > installed'])
    expect(readFileSync(join(copy.checkout, 'installed'), 'utf8').trim()).toBe(
      copy.checkout,
    )
  })

  it('should install nothing without a lockfile and say so', async () => {
    const copy = await ready(commit())

    expect(copy.install).toBeUndefined()
  })

  it('should leave nothing behind when the install fails', async () => {
    // A number no other suite uses, since every run shares one temp root.
    const number = 990417
    write(
      'canon/config/app.toml',
      '[prove]\nrun = ["true"]\npictures = ["a"]\ninstall = ["sh", "-c", "exit 4"]\n',
    )

    const made = await makeReviewCopy({
      repo,
      number,
      commit: commit(),
    })

    expect(made).toMatchObject({
      kind: 'failed',
      cause: 'install',
      install: ['sh', '-c', 'exit 4'],
      run: { exit: 4 },
    })
    expect(copies()).toEqual([])
    expect(
      readdirSync(tmpdir()).filter((name) => name.includes(`-${number}-`)),
    ).toEqual([])
  })
})

describe('installFor', () => {
  it.each([
    [['bun.lock'], ['bun', 'install', '--frozen-lockfile']],
    [['pnpm-lock.yaml'], ['pnpm', 'install', '--frozen-lockfile']],
    [['yarn.lock'], ['yarn', 'install', '--frozen-lockfile']],
    [
      ['yarn.lock', '.yarnrc.yml'],
      ['yarn', 'install', '--immutable'],
    ],
    [['package-lock.json'], ['npm', 'ci']],
    [['uv.lock'], ['uv', 'sync', '--frozen']],
  ])('should pick the locked install for %s', (files, argv) => {
    for (const file of files) write(file, '')

    expect(installFor(repo)).toEqual(argv)
  })

  it("should take the preview's install over the lockfile", () => {
    write('bun.lock', '')
    write(
      'canon/config/app.toml',
      '[preview]\nwrites = ["a"]\ninstall = ["make", "deps"]\n',
    )

    expect(installFor(repo)).toEqual(['make', 'deps'])
  })
})

describe('removal', () => {
  it('should take the whole folder and its registration', async () => {
    const copy = await ready(commit())
    writeFileSync(join(copy.scratch, 'left'), 'x')

    const removal = await removeReviewCopies(repo, 7)

    expect(removal).toEqual({ removed: [copy.folder], left: [] })
    expect(existsSync(copy.folder)).toBe(false)
    expect(copies()).toEqual([])
  })

  it('should leave the copy of another pull request', async () => {
    const head = commit()
    const other = await makeReviewCopy({
      repo,
      number: 8,
      commit: head,
    })

    const removal = await removeReviewCopies(repo, 7)

    expect(removal).toEqual({ removed: [], left: [] })
    expect(other.kind === 'ready' && existsSync(other.copy.folder)).toBe(true)
  })

  it('should leave a worktree outside the temp root and name it', async () => {
    commit()
    const path = join(temp, 'canon-review-7-abc', 'canon-pass-x')
    mkdirSync(dirname(path))
    git('worktree', 'add', '-q', '--detach', path)

    const removal = await removeReviewCopies(repo, 7)

    expect(removal).toMatchObject({
      removed: [],
      left: [{ path: dirname(path) }],
    })
    expect(existsSync(path)).toBe(true)
  })
})
