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
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

const HEAD = '1111111111111111111111111111111111111111'

describe('canon pr poll', () => {
  let root: string
  let repo: string
  let pages: string
  let log: string

  const git = (cwd: string, ...args: string[]) =>
    execaSync('git', ['-C', cwd, ...args], {
      env: {
        PATH: process.env.PATH ?? '',
        GIT_AUTHOR_NAME: 'test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
      extendEnv: false,
    })

  const write = (name: string, body: unknown) =>
    writeFileSync(join(pages, `${name}.json`), JSON.stringify(body))

  /** One open pull request at HEAD with an empty thread. */
  const openPull = (number: number) => {
    write('open', [{ number, head: { ref: `feat/b${number}`, sha: HEAD } }])
    write(`pull-${number}`, {
      number,
      state: 'open',
      head: { ref: `feat/b${number}`, sha: HEAD },
      base: { ref: 'main' },
    })
    write(`reviews-${number}`, [])
    write(`comments-${number}`, [])
  }

  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)

  const baselinePath = () =>
    join(repo, '.canon', 'tmp', 'pr', 'poll', 'baseline.txt')

  async function poll(args: string[] = [], cwd = repo) {
    const result = await execa(process.execPath, [CLI, 'pr', 'poll', ...args], {
      cwd,
      reject: false,
      timeout: RUN_TIMEOUT_MS,
      env: {
        PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
        HOME: root,
        XDG_CACHE_HOME: join(root, 'cache'),
        GH_REPO: 'o/r',
        FAKE_GH_LOG: log,
        FAKE_GH_DIR: pages,
      },
      extendEnv: false,
    })
    return {
      exit: result.exitCode,
      stdout: String(result.stdout).trim(),
      stderr: String(result.stderr),
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-pr-poll-'))
    const bin = join(root, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh-poll.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
    pages = join(root, 'pages')
    mkdirSync(pages)
    log = join(root, 'calls')
    writeFileSync(log, '')
    repo = join(root, 'repo')
    mkdirSync(repo)
    git(repo, 'init', '-q', '-b', 'main')
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'init')
  }, RUN_TIMEOUT_MS)

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should print OPENED for a pull request first seen and record it', async () => {
    openPull(7)

    const run = await poll()

    expect(run.exit).toBe(0)
    expect(run.stdout).toBe('OPENED    #7 at 1111111')
    expect(readFileSync(baselinePath(), 'utf8')).toMatch(/^7 1{40} none 0 /)
  })

  it('should answer a second pass over an unchanged board from the etag store', async () => {
    openPull(7)
    await poll()
    const start = calls().length

    const second = await poll()

    const listed = calls()
      .slice(start)
      .filter((call) => /pulls\?state=open|\/reviews|\/comments/.test(call))
    expect(second.stdout).toBe('No movement.')
    expect(listed).toHaveLength(3)
    expect(listed.every((call) => call.includes('If-None-Match'))).toBe(true)
  })

  it('should resolve the baseline at the main root from a linked worktree', async () => {
    openPull(7)
    const linked = join(root, 'linked')
    git(repo, 'worktree', 'add', '-q', linked)

    await poll([], linked)

    expect(existsSync(baselinePath())).toBe(true)
    expect(existsSync(join(linked, '.canon'))).toBe(false)
  })

  it('should exit 1 with both poll lines and leave the baseline when the list fails', async () => {
    openPull(7)
    await poll()
    const before = readFileSync(baselinePath(), 'utf8')
    writeFileSync(join(pages, 'open.json.fail'), '')

    const run = await poll()

    expect(run.exit).toBe(1)
    expect(run.stdout).toBe('')
    expect(run.stderr).toBe(
      'poll: the open pull request list could not be read\npoll: nothing is classified this run and the baseline is unchanged',
    )
    expect(readFileSync(baselinePath(), 'utf8')).toBe(before)
  })

  it('should report a closed pull request GONE', async () => {
    openPull(7)
    await poll()
    write('open', [])

    expect((await poll()).stdout).toBe('GONE      #7 merged or closed')
  })

  it('should write neither the baseline nor held lines under --no-record', async () => {
    openPull(7)

    const run = await poll(['--no-record'])

    expect(run.stdout).toBe('OPENED    #7 at 1111111')
    expect(existsSync(join(repo, '.canon'))).toBe(false)
  })

  it('should refuse a wait that is not a positive number of seconds', async () => {
    const run = await poll(['--wait', 'soon'])

    expect(run.exit).toBe(1)
    expect(run.stderr).toBe(
      'poll: --wait and --every take a positive number of seconds',
    )
  })

  it('should refuse a reported run with no wait', async () => {
    openPull(7)

    const run = await poll(['--reported'])

    expect(run.exit).toBe(1)
    expect(run.stdout).toBe('')
    expect(run.stderr).toBe('poll: --reported needs --wait')
  })

  it('should hold a closed review to the cap only in a reported wait', async () => {
    openPull(7)
    await poll()
    write('reviews-7', [
      {
        body: '## Review closed\n\nbody',
        commit_id: HEAD,
        submitted_at: '2026-08-20T02:00:00Z',
      },
    ])

    const run = await poll(['--wait', '1', '--reported'])

    expect(run.stdout).toBe(
      'CODE-CLOSED #7 at 1111111\nHELD      1 line(s) above ended no wait',
    )
  })

  it('should refuse a standing check on a pull request it cannot read', async () => {
    const run = await poll(['--check', '9'])

    expect(run.exit).toBe(1)
    expect(run.stderr).toBe(
      'poll: #9 returned no head, so nothing is known about it',
    )
  })
})
