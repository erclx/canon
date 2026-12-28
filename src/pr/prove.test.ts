import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadProveConfig, type Proof, prove } from '@/pr/prove'

const PICTURES = 'pictures = ["shots/**/*.png"]'

let temp: string
let repo: string
let out: string

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'canon-prove-')))
  repo = join(temp, 'repo')
  out = join(temp, 'out')
  mkdirSync(repo)
  mkdirSync(out)
  git('init', '-q', '-b', 'feat/x')
})

afterEach(() => {
  rmSync(temp, { recursive: true, force: true })
})

function git(...args: string[]): string {
  return execaSync('git', ['-C', repo, ...args], {
    env: {
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    },
  }).stdout
}

function write(path: string, text: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), text)
}

/** Commits a `[prove]` table whose command is `script` and returns the commit. */
function commit(script: string, keys: string = PICTURES): string {
  write('prove.sh', script)
  write('canon/config/app.toml', `[prove]\nrun = ["sh", "prove.sh"]\n${keys}\n`)
  git('add', '.')
  git('commit', '-q', '-m', 'change')
  return git('rev-parse', 'HEAD')
}

function run(
  head: string,
  over: Partial<Parameters<typeof prove>[0]> = {},
): Promise<Proof> {
  return prove({ repo, branch: 'feat/x', commit: head, out, ...over })
}

/** The worktrees git still knows, which a leftover checkout would add to. */
function worktrees(): number {
  return git('worktree', 'list').split('\n').length
}

/** What the command saw as its folder, which is the checkout it ran in. */
function ranIn(proof: Proof): string {
  return 'run' in proof ? (proof.run.output.at(-1) ?? '') : ''
}

describe('prove', () => {
  it('should copy out a picture the command wrote and name it by its path', async () => {
    const head = commit('mkdir -p shots/row && printf new > shots/row/a.png')

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/row/a.png' }],
      clips: [],
    })
    if (proof.kind !== 'proved') return
    expect(readFileSync(proof.pictures[0]?.path ?? '', 'utf8')).toBe('new')
  })

  it('should run the commit it was given rather than what the repository holds', async () => {
    const head = commit('mkdir shots && printf head > shots/a.png')
    write('prove.sh', 'mkdir shots && printf edited > shots/a.png')

    const proof = await run(head)

    if (proof.kind !== 'proved') throw new Error(proof.kind)
    expect(readFileSync(proof.pictures[0]?.path ?? '', 'utf8')).toBe('head')
  })

  it('should leave out a committed picture the command did not write', async () => {
    write('shots/old.png', 'old')
    const head = commit('printf new > shots/new.png')

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/new.png' }],
    })
  })

  it('should take a committed picture the command wrote again unchanged', async () => {
    write('shots/same.png', 'same')
    const head = commit('printf same > shots/same.png')

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/same.png' }],
    })
  })

  it('should leave out a picture the install wrote', async () => {
    const head = commit(
      'printf new > shots/run.png',
      `install = ["sh", "-c", "mkdir shots && printf x > shots/install.png"]\n${PICTURES}`,
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/run.png' }],
    })
  })

  it('should leave out a link and an empty file', async () => {
    const secret = join(temp, 'secret')
    writeFileSync(secret, 'secret')
    const head = commit(
      `mkdir shots && ln -s ${secret} shots/link.png && : > shots/empty.png && printf new > shots/real.png`,
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/real.png' }],
    })
  })

  it('should leave out a picture under a folder linked outside the checkout', async () => {
    const outside = join(temp, 'outside')
    mkdirSync(outside)
    mkdirSync(join(repo, 'shots'))
    symlinkSync(outside, join(repo, 'shots', 'away'))
    const head = commit(
      'printf new > shots/away/a.png && printf new > shots/b.png',
      'pictures = ["shots/away/*.png", "shots/*.png"]',
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      pictures: [{ name: 'shots/b.png' }],
    })
  })

  it('should carry the text the command left beside a clip', async () => {
    const head = commit(
      'mkdir clips && printf film > clips/a.webm && printf "Rows\\n\\n  Focus  \\n" > clips/a.webm.txt',
      'clips = ["clips/*.webm"]',
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'proved',
      clips: [{ name: 'clips/a.webm', text: ['Rows', 'Focus'] }],
    })
  })

  it.each([
    ['no text file', ''],
    ['a blank text file', ' && printf "\\n" > clips/a.webm.txt'],
  ])('should name no text for a clip with %s', async (_name, more) => {
    const head = commit(
      `mkdir clips && printf film > clips/a.webm${more}`,
      'clips = ["clips/*.webm"]',
    )

    const proof = await run(head)

    if (proof.kind !== 'proved') throw new Error(proof.kind)
    expect(proof.clips[0]?.text).toBeUndefined()
  })

  it('should name no text for a clip whose text file was committed', async () => {
    write('clips/a.webm.txt', 'Old rows')
    const head = commit(
      'printf film > clips/a.webm',
      'clips = ["clips/*.webm"]',
    )

    const proof = await run(head)

    if (proof.kind !== 'proved') throw new Error(proof.kind)
    expect(proof.clips[0]?.text).toBeUndefined()
  })

  it('should refuse a command that exits 0 and writes nothing', async () => {
    write('shots/old.png', 'old')
    const head = commit('echo done')

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'empty',
      run: { exit: 0, output: ['done'] },
    })
  })

  it('should report a failing command with its exit, its last lines, and what it left', async () => {
    const head = commit(
      'mkdir shots && printf new > shots/a.png; echo out; echo err >&2; exit 3',
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'failed',
      stage: 'run',
      run: { exit: 3, timedOut: false, output: ['out', 'err'] },
      pictures: [{ name: 'shots/a.png' }],
    })
  })

  it('should stop a hanging command at the limit and call it timed out', async () => {
    const head = commit('sleep 60')

    const proof = await run(head, { timeoutMs: 300 })

    expect(proof).toMatchObject({
      kind: 'failed',
      stage: 'run',
      run: { exit: null, timedOut: true },
    })
  })

  it('should report a command that never started', async () => {
    write('canon/config/app.toml', `[prove]\nrun = ["no-such-x"]\n${PICTURES}`)
    git('add', '.')
    git('commit', '-q', '-m', 'change')

    const proof = await run(git('rev-parse', 'HEAD'))

    expect(proof).toMatchObject({
      kind: 'failed',
      stage: 'run',
      run: { exit: null, error: expect.stringContaining('no-such-x') },
    })
  })

  it('should stop at a failing install and never run the command', async () => {
    const marker = join(temp, 'ran')
    const head = commit(
      `touch ${marker}`,
      `install = ["sh", "-c", "exit 4"]\n${PICTURES}`,
    )

    const proof = await run(head)

    expect(proof).toMatchObject({
      kind: 'failed',
      stage: 'install',
      run: { exit: 4 },
    })
    expect(existsSync(marker)).toBe(false)
  })

  it('should stop the command and remove its checkout when interrupted', async () => {
    const started = join(temp, 'started')
    const head = commit(`touch ${started}; sleep 60`)
    const abort = new AbortController()

    const running = run(head, { signal: abort.signal })
    while (!existsSync(started)) await Bun.sleep(20)
    abort.abort()

    expect(await running).toMatchObject({ kind: 'interrupted' })
    expect(worktrees()).toBe(1)
  })

  it('should end a process the command left running', async () => {
    const pidFile = join(temp, 'pid')
    const head = commit(
      `sleep 60 & echo $! > ${pidFile}; mkdir shots; printf new > shots/a.png`,
    )

    await run(head)

    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it('should end an app in its own process group when it stops the command', async () => {
    const pidFile = join(temp, 'pid')
    write(
      'launch.ts',
      `import { spawn } from 'node:child_process'
       import { renameSync, writeFileSync } from 'node:fs'
       const app = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
       writeFileSync('pid.tmp', String(app.pid))
       renameSync('pid.tmp', '${pidFile}')
       setInterval(() => {}, 1000)`,
    )
    const head = commit(`${process.execPath} launch.ts`)
    const abort = new AbortController()

    const running = run(head, { signal: abort.signal })
    while (!existsSync(pidFile)) await Bun.sleep(20)
    abort.abort()
    await running

    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it.each([
    ['a pass', 'mkdir shots; printf new > shots/a.png; pwd'],
    ['a failure', 'pwd; exit 1'],
    ['an empty run', 'pwd'],
  ])('should leave no checkout behind after %s', async (_name, script) => {
    const proof = await run(commit(script))

    expect(ranIn(proof)).toContain('canon-pass-')
    expect(existsSync(ranIn(proof))).toBe(false)
    expect(worktrees()).toBe(1)
  })

  it('should report a head that is not there as no checkout', async () => {
    commit('exit 0')

    const proof = await run('b'.repeat(40))

    expect(proof).toMatchObject({ kind: 'no-checkout' })
  })

  it('should run nothing for a head with no [prove] table', async () => {
    write('README.md', '# r\n')
    git('add', '.')
    git('commit', '-q', '-m', 'init')

    const proof = await run(git('rev-parse', 'HEAD'))

    expect(proof).toEqual({ kind: 'absent' })
    expect(worktrees()).toBe(1)
    expect(readdirSync(out)).toEqual([])
  })
})

describe('loadProveConfig', () => {
  function load(text: string) {
    write('canon/config/app.toml', text)
    return loadProveConfig(repo)
  }

  it('should read a table with only a command and its pictures', () => {
    expect(load(`[prove]\nrun = ["bun", "shots"]\n${PICTURES}\n`)).toEqual({
      kind: 'read',
      config: {
        run: ['bun', 'shots'],
        pictures: ['shots/**/*.png'],
        clips: [],
      },
    })
  })

  it.each([
    ['no run', PICTURES, 'prove.run'],
    ['an empty run', `run = []\n${PICTURES}`, 'prove.run'],
    [
      'an install that is one string',
      `run = ["x"]\ninstall = "bun install"\n${PICTURES}`,
      'prove.install',
    ],
    ['nowhere to look', 'run = ["x"]', 'prove.pictures'],
    [
      'globs that are not text',
      'run = ["x"]\npictures = [1]',
      'prove.pictures',
    ],
  ])('should refuse %s, naming the key', (_name, keys, named) => {
    expect(load(`[prove]\n${keys}\n`)).toEqual({
      kind: 'refused',
      reason: 'bad-config',
      detail: expect.stringContaining(named),
    })
  })

  it.each(['../shots/*.png', '/tmp/*.png'])(
    'should refuse the glob %s, which leaves the checkout',
    (glob) => {
      expect(
        load(`[prove]\nrun = ["x"]\npictures = ["${glob}"]\n`),
      ).toMatchObject({ kind: 'refused', reason: 'unsafe-path' })
    },
  )
})
