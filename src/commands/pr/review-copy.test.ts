import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, PROXY_GH, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

describe('canon pr review-copy', () => {
  let temp: string
  let repo: string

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

  /** Commits what is written and points pull request 7 at that commit. */
  function pull(author_association = 'OWNER'): string {
    git('add', '.')
    git('commit', '-q', '--allow-empty', '-m', 'change')
    const sha = git('rev-parse', 'HEAD')
    writeFileSync(
      join(temp, 'pull.json'),
      JSON.stringify({
        number: 7,
        author_association,
        head: { ref: 'feat/x', sha },
      }),
    )
    return sha
  }

  async function run(number: string, ...flags: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'review-copy', number, '--json', '--root', repo, ...flags],
      {
        cwd: repo,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(temp, 'bin')}:${process.env.PATH}`,
          FAKE_DIR: temp,
        },
      },
    )
    return { record: JSON.parse(result.stdout), exit: result.exitCode }
  }

  function worktrees(): number {
    return git('worktree', 'list').split('\n').length
  }

  beforeEach(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'canon-pr-review-copy-')))
    repo = join(temp, 'repo')
    mkdirSync(repo)
    mkdirSync(join(temp, 'bin'))
    writeFileSync(join(temp, 'bin', 'gh'), PROXY_GH, { mode: 0o755 })
    git('init', '-q', '-b', 'feat/x')
    write('tool.sh', '#!/bin/sh\n')
    write('package.json', '{"bin":{"tool":"tool.sh","built":"dist/x.js"}}')
  })

  afterEach(async () => {
    await run('7', '--remove')
    rmSync(temp, { recursive: true, force: true })
  })

  it('should name the head, each folder, and what a call by name reaches', async () => {
    const head = pull()

    const { record, exit } = await run('7')

    expect(exit).toBe(0)
    expect(record).toEqual({
      root: repo,
      reason: 'ok',
      number: 7,
      head,
      folder: dirname(record.checkout),
      checkout: expect.any(String),
      scratch: join(record.folder, 'scratch'),
      bin: join(record.folder, 'node_modules', '.bin'),
      commands: ['tool'],
      missing: ['built'],
      install: null,
      replaced: [],
    })
    expect(existsSync(join(record.checkout, 'tool.sh'))).toBe(true)
  })

  it('should replace the copy an earlier run left', async () => {
    pull()
    const first = await run('7')
    const head = pull()

    const { record } = await run('7')

    expect(record).toMatchObject({ head, replaced: [first.record.folder] })
    expect(existsSync(first.record.folder)).toBe(false)
    expect(worktrees()).toBe(2)
  })

  it('should clear the copy with --remove, and pass when none is left', async () => {
    pull()
    const { record: made } = await run('7')

    const first = await run('7', '--remove')
    const second = await run('7', '--remove')

    expect(first).toEqual({
      record: {
        root: repo,
        reason: 'removed',
        number: 7,
        removed: [made.folder],
      },
      exit: 0,
    })
    expect(second).toMatchObject({ record: { reason: 'no-copy' }, exit: 0 })
    expect(existsSync(made.folder)).toBe(false)
  })

  it('should refuse a removal that leaves a folder, naming it', async () => {
    pull()
    const folder = join(temp, 'canon-review-7-x')
    mkdirSync(folder)
    git('worktree', 'add', '-q', '--detach', join(folder, 'canon-pass-x'))

    const { record, exit } = await run('7', '--remove')

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      reason: 'remove-failed',
      left: [{ path: folder }],
    })
  })

  it('should refuse a failing install and name what ran', async () => {
    write(
      'canon/config/app.toml',
      '[prove]\nrun = ["true"]\npictures = ["a"]\ninstall = ["sh", "-c", "echo no >&2; exit 4"]\n',
    )
    const head = pull()

    const { record, exit } = await run('7')

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      reason: 'install-failed',
      head,
      run: {
        command: ['sh', '-c', 'echo no >&2; exit 4'],
        exit: 4,
        timedOut: false,
        output: ['no'],
      },
    })
    expect(worktrees()).toBe(1)
  })

  it('should refuse a head it cannot fetch', async () => {
    pull()
    writeFileSync(
      join(temp, 'pull.json'),
      JSON.stringify({
        number: 7,
        author_association: 'OWNER',
        head: { ref: 'feat/x', sha: 'f'.repeat(40) },
      }),
    )

    const { record, exit } = await run('7')

    expect({ reason: record.reason, exit }).toEqual({
      reason: 'checkout-failed',
      exit: 1,
    })
  })

  it.each([[[]], [['--remove']]])(
    'should refuse a number that is not one with %j',
    async (flags) => {
      const { record, exit } = await run('../7', ...flags)

      expect({ reason: record.reason, exit }).toEqual({
        reason: 'bad-input',
        exit: 1,
      })
    },
  )

  describe('with an author from outside the repository', () => {
    it('should make nothing and name the commit to read', async () => {
      const head = pull('CONTRIBUTOR')

      const { record, exit } = await run('7')

      expect(exit).toBe(1)
      expect(record).toMatchObject({ reason: 'unread-author', head })
      expect(worktrees()).toBe(1)
    })

    it('should copy the commit a person read', async () => {
      const head = pull('NONE')

      const { record } = await run('7', '--head', head)

      expect(record).toMatchObject({ reason: 'ok', head })
    })

    it('should make nothing once a push moved past the commit read', async () => {
      const read = pull('NONE')
      const head = pull('NONE')

      const { record, exit } = await run('7', '--head', read)

      expect(exit).toBe(1)
      expect(record).toMatchObject({ reason: 'head-moved', head, read })
      expect(worktrees()).toBe(1)
    })
  })
})
