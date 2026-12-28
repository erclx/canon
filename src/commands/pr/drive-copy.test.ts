import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, PROXY_GH, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'
import { PASS_OFFSET_SHIFT, stopEveryPass } from '@/pr/drive-copy'
import { freeBasePort } from '@/pr/fixtures/free-base-port'

/**
 * Ends a served stub once this vitest worker is gone. It names the worker
 * rather than the CLI, which exits right after `--serve` while its server
 * must keep answering.
 */
const RUNNER_WATCH = `setInterval(() => { try { process.kill(${process.pid}, 0) } catch { process.exit(0) } }, 500)`

describe('canon pr drive-copy', () => {
  let tempDir: string
  let repoRoot: string
  /** Every pid a run reported, for the pass server backstop to check. */
  const reportedPids: number[] = []
  /** Every pinned checkout a run reported, removed by hand if a failing test skipped the stop. */
  const reportedCheckouts: string[] = []

  function git(...args: string[]): string {
    return execaSync('git', ['-C', repoRoot, ...args], {
      env: {
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@t',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@t',
      },
    }).stdout
  }

  function writeRepoFile(path: string, text: string): void {
    mkdirSync(dirname(join(repoRoot, path)), { recursive: true })
    writeFileSync(join(repoRoot, path), text)
  }

  function writePull(headRef: string, sha = 'a'.repeat(40)): void {
    writeFileSync(
      join(tempDir, 'pull.json'),
      JSON.stringify({
        number: 7,
        head: { ref: headRef, sha },
      }),
    )
  }

  function baselineFile(): string {
    return join(repoRoot, '.canon/tmp/pr/review-ui/7/drive-baseline.json')
  }

  function execDriveCopy(args: string[]) {
    return execa(
      process.execPath,
      [CLI, 'pr', 'drive-copy', ...args, '--json', '--root', repoRoot],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(tempDir, 'bin')}:${process.env.PATH}`,
          FAKE_DIR: tempDir,
        },
      },
    )
  }

  async function runDriveCopy(args: string[]): Promise<{
    readonly record: Record<string, unknown>
    readonly exit: number
  }> {
    const result = await execDriveCopy(args)
    const record: Record<string, unknown> = JSON.parse(result.stdout)
    if (typeof record.pid === 'number') reportedPids.push(record.pid)
    if (typeof record.checkout === 'string') {
      reportedCheckouts.push(record.checkout)
    }
    return { record, exit: result.exitCode ?? -1 }
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-drive-copy-'))
    repoRoot = join(tempDir, 'repo')
    mkdirSync(repoRoot)
    mkdirSync(join(tempDir, 'bin'))
    writeFileSync(join(tempDir, 'bin', 'gh'), PROXY_GH, { mode: 0o755 })
    git('init', '-q', '-b', 'feat/x')
    writeRepoFile('.gitignore', '.canon/\n')
    writeRepoFile('board/frames.json', '{"x":0}')
    git('add', '.')
    git('commit', '-q', '-m', 'init')
    writePull('feat/x')
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
    for (const path of reportedCheckouts.splice(0)) {
      rmSync(path, { recursive: true, force: true })
    }
  })

  it('should report no-config and copy nothing when the project declares no preview', async () => {
    const outcome = await runDriveCopy(['7'])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'no-config' }),
      exit: 0,
    })
    expect(existsSync(join(repoRoot, '.canon/tmp/pr/review-ui/x'))).toBe(false)
  })

  it('should copy the declared folders under the branch slug and name the variable', async () => {
    writeRepoFile('canon/config/preview.json', '{"writes":["board"]}')

    const outcome = await runDriveCopy(['7'])

    expect(outcome.record).toMatchObject({
      reason: 'copied',
      env: 'CANON_PREVIEW_ROOT',
      copyRoot: expect.stringMatching(/\.canon\/tmp\/pr\/review-ui\/x\/board$/),
    })
    expect(
      readFileSync(
        join(repoRoot, '.canon/tmp/pr/review-ui/x/board/board/frames.json'),
        'utf8',
      ),
    ).toBe('{"x":0}')
  })

  it('should copy the folders the [preview] table of app.toml declares', async () => {
    writeRepoFile('canon/config/app.toml', '[preview]\nwrites = ["board"]\n')

    const outcome = await runDriveCopy(['7'])

    expect(outcome.record).toMatchObject({
      reason: 'copied',
      copied: ['board'],
    })
  })

  describe('with a target per app', () => {
    function writeTargets(flat = '[preview]\nwrites = ["board"]\n'): void {
      writeRepoFile(
        'canon/config/app.toml',
        `${flat}[preview.targets.web]\nroot = "web"\nwrites = ["web/data"]\n`,
      )
      writeRepoFile('web/data/posts.json', '[]')
    }

    function writeFiles(...paths: readonly string[]): void {
      writeFileSync(
        join(tempDir, 'files.json'),
        JSON.stringify(
          paths.map((filename) => ({ filename, status: 'modified' })),
        ),
      )
    }

    it('should copy the site alone for a site-only change', async () => {
      writeTargets()
      writeFiles('web/index.html')

      const outcome = await runDriveCopy(['7'])

      expect(outcome.record).toMatchObject({
        reason: 'copied',
        target: 'web',
        targets: ['web'],
        copied: ['web/data'],
        copyRoot: expect.stringMatching(/review-ui\/x\/targets\/web\/board$/),
      })
    })

    it('should copy the main app first and name both for a change to both', async () => {
      writeTargets()
      writeFiles('web/index.html', 'src/app.ts')

      const outcome = await runDriveCopy(['7'])

      expect(outcome.record).toMatchObject({
        target: 'main',
        targets: ['main', 'web'],
        copied: ['board'],
        copyRoot: expect.stringMatching(/review-ui\/x\/board$/),
      })
    })

    it('should let --target override the pick', async () => {
      writeTargets()
      writeFiles('src/app.ts')

      const outcome = await runDriveCopy(['7', '--target', 'web'])

      expect(outcome.record).toMatchObject({
        target: 'web',
        copied: ['web/data'],
      })
    })

    it('should refuse an unknown target, naming the declared ones', async () => {
      writeTargets()

      const outcome = await runDriveCopy(['7', '--target', 'site'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'unknown-target',
          declared: ['main', 'web'],
        }),
        exit: 1,
      })
    })

    it('should read no-config for a change under no target when no flat table exists', async () => {
      writeTargets('')
      writeFiles('src/app.ts')

      const outcome = await runDriveCopy(['7'])

      expect(outcome.record).toMatchObject({
        reason: 'no-config',
        target: null,
        targets: [],
      })
    })

    it('should refuse rather than guess when the changed files cannot be read', async () => {
      writeTargets()
      writeFileSync(join(tempDir, 'files-fail'), '')

      const outcome = await runDriveCopy(['7'])

      expect(outcome).toEqual({
        record: expect.objectContaining({ reason: 'gh-failed' }),
        exit: 1,
      })
    })

    it('should carry no target field for a project that declares none', async () => {
      writeRepoFile('canon/config/app.toml', '[preview]\nwrites = ["board"]\n')

      const outcome = await runDriveCopy(['7', '--target', 'main'])

      expect(outcome.record).toMatchObject({ reason: 'copied' })
      expect(outcome.record).not.toHaveProperty('target')
      expect(outcome.record).not.toHaveProperty('targets')
    })

    it.each([['--check'], ['--stop']])(
      'should refuse --target combined with %s',
      async (flag) => {
        const outcome = await runDriveCopy(['7', '--target', 'web', flag])

        expect(outcome.record).toMatchObject({ reason: 'bad-flags' })
      },
    )
  })

  it('should keep a declared keep path and a root-level file through a --baseline rebuild', async () => {
    writeRepoFile(
      'canon/config/preview.json',
      '{"writes":["board"],"keep":["board/.run"]}',
    )
    const first = await runDriveCopy(['7', '--baseline'])
    const copyRoot = String(first.record.copyRoot)
    mkdirSync(join(copyRoot, 'board/.run'), { recursive: true })
    writeFileSync(join(copyRoot, 'board/.run/address.json'), '{"pid":1}')
    writeFileSync(join(copyRoot, 'server-state.json'), '{}')
    writeFileSync(join(copyRoot, 'board/dragged.json'), '{}')

    await runDriveCopy(['7', '--baseline'])

    expect(
      readFileSync(join(copyRoot, 'board/.run/address.json'), 'utf8'),
    ).toBe('{"pid":1}')
    expect(existsSync(join(copyRoot, 'server-state.json'))).toBe(true)
    expect(existsSync(join(copyRoot, 'board/dragged.json'))).toBe(false)
  })

  describe('with a seed', () => {
    function writeSeed(script: string): void {
      writeRepoFile(
        'canon/config/preview.json',
        JSON.stringify({
          writes: ['board'],
          seed: [process.execPath, '-e', script],
        }),
      )
      git('add', '.')
      git('commit', '-q', '-m', 'seed')
    }

    it('should run the seed into the copy and report it on the record', async () => {
      writeSeed(
        "console.log('seeding'); require('fs').writeFileSync(process.env.CANON_PREVIEW_ROOT + '/board/seeded.json', '{}')",
      )

      const outcome = await runDriveCopy(['7'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'copied',
          seed: { ran: true, exit: 0 },
        }),
        exit: 0,
      })
      expect(
        existsSync(join(String(outcome.record.copyRoot), 'board/seeded.json')),
      ).toBe(true)
    })

    it('should carry no seed key when the project declares none', async () => {
      writeRepoFile('canon/config/preview.json', '{"writes":["board"]}')

      const outcome = await runDriveCopy(['7'])

      expect(outcome.record).not.toHaveProperty('seed')
    })

    it('should refuse as seed-failed when the seed exits non-zero', async () => {
      writeSeed("console.error('no fixtures'); process.exit(2)")

      const outcome = await runDriveCopy(['7'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'seed-failed',
          seed: {
            ran: true,
            exit: 2,
            timedOut: false,
            stderr: ['no fixtures'],
          },
        }),
        exit: 1,
      })
    })

    it('should refuse as seed-failed with the cause and ran false when the seed command does not exist', async () => {
      writeRepoFile(
        'canon/config/preview.json',
        '{"writes":["board"],"seed":["canon-no-such-seed-command"]}',
      )

      const outcome = await runDriveCopy(['7'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'seed-failed',
          message: expect.stringContaining('could not start'),
          seed: expect.objectContaining({
            ran: false,
            exit: null,
            error: expect.stringContaining('canon-no-such-seed-command'),
          }),
        }),
        exit: 1,
      })
    })

    it('should refuse as seed-wrote-worktree, naming the path, when the seed edits a tracked file', async () => {
      writeSeed("require('fs').writeFileSync('board/frames.json', '{}')")

      const outcome = await runDriveCopy(['7', '--baseline'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'seed-wrote-worktree',
          paths: ['board/frames.json'],
        }),
        exit: 1,
      })
    })

    it('should run no seed under --check', async () => {
      writeSeed(
        "require('fs').appendFileSync(process.env.FAKE_DIR + '/seed-runs', 'x')",
      )
      await runDriveCopy(['7', '--baseline'])

      await runDriveCopy(['7', '--check'])

      expect(readFileSync(join(tempDir, 'seed-runs'), 'utf8')).toBe('x')
    })
  })

  it('should land the worker, named by no number, on the copy the reviewer rebuilds', async () => {
    writeRepoFile('canon/config/preview.json', '{"writes":["board"]}')

    const worker = await runDriveCopy([])
    const reviewer = await runDriveCopy(['7'])

    expect(worker.record.copyRoot).toBe(reviewer.record.copyRoot)
  })

  it('should exit with the changed path when a drive wrote a tracked file after the baseline', async () => {
    await runDriveCopy(['7', '--baseline'])
    writeRepoFile('board/frames.json', '{"x":40}')

    const outcome = await runDriveCopy(['7', '--check'])

    expect(outcome).toEqual({
      record: expect.objectContaining({
        reason: 'changed',
        paths: ['board/frames.json'],
      }),
      exit: 1,
    })
  })

  it('should read clean when nothing changed since the baseline', async () => {
    writeRepoFile('board/frames.json', '{"worker":1}')
    await runDriveCopy(['7', '--baseline'])

    const outcome = await runDriveCopy(['7', '--check'])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'clean' }),
      exit: 0,
    })
  })

  describe('pinned to the head', () => {
    it('should record the worktree commit and read atHead true at the pull request head', async () => {
      const head = git('rev-parse', 'HEAD')
      writePull('feat/x', head)

      const outcome = await runDriveCopy(['7', '--baseline'])

      expect(outcome.record).toMatchObject({
        worktreeHead: head,
        pullHead: head,
        atHead: true,
      })
      expect(JSON.parse(readFileSync(baselineFile(), 'utf8'))).toMatchObject({
        head,
        status: [],
      })
    })

    it('should read atHead false naming both commits when the worktree is off the head', async () => {
      const outcome = await runDriveCopy(['7', '--baseline'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          worktreeHead: git('rev-parse', 'HEAD'),
          pullHead: 'a'.repeat(40),
          atHead: false,
        }),
        exit: 0,
      })
    })

    it('should report head-moved with both commits when a commit lands after the baseline', async () => {
      await runDriveCopy(['7', '--baseline'])
      const from = git('rev-parse', 'HEAD')
      writeRepoFile('board/frames.json', '{"x":1}')
      git('commit', '-q', '-am', 'mid-pass')

      const outcome = await runDriveCopy(['7', '--check'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'head-moved',
          from,
          to: git('rev-parse', 'HEAD'),
          paths: [],
        }),
        exit: 1,
      })
    })

    it('should report head-moved on an amend that leaves the status clean', async () => {
      await runDriveCopy(['7', '--baseline'])
      git('commit', '-q', '--amend', '--allow-empty', '-m', 'amended')

      const outcome = await runDriveCopy(['7', '--check'])

      expect(outcome).toEqual({
        record: expect.objectContaining({ reason: 'head-moved' }),
        exit: 1,
      })
    })

    it('should record the commit alone with no pull request head when no number is named', async () => {
      writeFileSync(
        join(tempDir, 'listing.json'),
        JSON.stringify([
          { number: 7, head: { ref: 'feat/x', sha: 'a'.repeat(40) } },
        ]),
      )

      const outcome = await runDriveCopy(['--baseline'])

      expect(outcome.record).toMatchObject({
        worktreeHead: git('rev-parse', 'HEAD'),
      })
      expect(outcome.record).not.toHaveProperty('atHead')
      expect(outcome.record).not.toHaveProperty('pullHead')
    })

    it('should read an older bare-array baseline as status with no commit', async () => {
      mkdirSync(dirname(baselineFile()), { recursive: true })
      writeFileSync(baselineFile(), '[]\n')
      git('commit', '-q', '--allow-empty', '-m', 'after the old baseline')

      const outcome = await runDriveCopy(['7', '--check'])

      expect(outcome).toEqual({
        record: expect.objectContaining({ reason: 'clean' }),
        exit: 0,
      })
    })
  })

  it('should refuse --check with no baseline recorded', async () => {
    const outcome = await runDriveCopy(['7', '--check'])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'no-baseline' }),
      exit: 1,
    })
  })

  it('should refuse as no-worktree when no local worktree holds the branch', async () => {
    writePull('feat/elsewhere')

    const outcome = await runDriveCopy(['7', '--baseline'])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'no-worktree' }),
      exit: 1,
    })
  })

  describe('with a pass server', () => {
    /** The main app's port, with the second app's one above it. */
    let base: number
    let passPort: number
    let webPort: number

    beforeEach(async () => {
      base = await freeBasePort([1, PASS_OFFSET_SHIFT, 1 + PASS_OFFSET_SHIFT])
      passPort = base + PASS_OFFSET_SHIFT
      webPort = base + 1 + PASS_OFFSET_SHIFT
    })

    function writeServe(status = 200, extra: Record<string, unknown> = {}) {
      writeRepoFile(
        'canon/config/preview.json',
        JSON.stringify({
          writes: ['board'],
          port: base,
          serve: [
            process.execPath,
            '-e',
            `${RUNNER_WATCH}\nBun.serve({ port: ${base} + Number(process.env.WORKTREE_PORT_OFFSET), fetch: () => new Response('<p>', { status: ${status}, headers: { 'content-type': 'text/html' } }) })`,
          ],
          ...extra,
        }),
      )
    }

    async function answers(port: number): Promise<boolean> {
      try {
        const response = await fetch(`http://localhost:${port}/`)
        await response.body?.cancel()
        return true
      } catch {
        return false
      }
    }

    function isGroupAlive(pid: number): boolean {
      try {
        process.kill(-pid, 0)
        return true
      } catch {
        return false
      }
    }

    function killGroup(pid: number): void {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        // The group ended between the liveness read and the kill.
      }
    }

    /** The pid the server record names, read before a stop deletes it. */
    function recordedPid(): readonly number[] {
      const path = join(repoRoot, '.canon/tmp/pr/review-ui/x/server.json')
      if (!existsSync(path)) return []
      const { pid } = JSON.parse(readFileSync(path, 'utf8')) as {
        pid?: unknown
      }
      return typeof pid === 'number' && pid > 0 ? [pid] : []
    }

    /** Kills what the stop left alive before throwing, since a throw skips the temp-folder cleanup. */
    afterEach(async () => {
      const recorded = recordedPid()
      await stopEveryPass(join(repoRoot, '.canon/tmp/pr/review-ui/x'))
      const survivors = [...new Set([...reportedPids, ...recorded])].filter(
        (pid) => pid > 0 && isGroupAlive(pid),
      )
      reportedPids.length = 0
      survivors.forEach(killGroup)
      if (survivors.length > 0) {
        throw new Error(
          `The stop left server group ${survivors.join(', ')} alive, so the backstop killed it.`,
        )
      }
    })

    it('should build a --serve pass under its own copy and leave the worker copy alone', async () => {
      writeServe()
      const worker = await runDriveCopy(['7', '--baseline'])
      const workerRoot = String(worker.record.copyRoot)
      writeFileSync(join(workerRoot, 'board/held-open.db'), 'worker')

      const served = await runDriveCopy(['7', '--baseline', '--serve'])

      expect(String(served.record.copyRoot)).toMatch(
        /\.canon\/tmp\/pr\/review-ui\/x\/pass$/,
      )
      expect(workerRoot).toMatch(/\.canon\/tmp\/pr\/review-ui\/x\/board$/)
      expect(readFileSync(join(workerRoot, 'board/held-open.db'), 'utf8')).toBe(
        'worker',
      )
      expect(
        existsSync(join(String(served.record.copyRoot), 'board/frames.json')),
      ).toBe(true)
    })

    it('should start a server on the rebuilt copy under --serve and end it under --stop', async () => {
      writeServe()

      const served = await runDriveCopy(['7', '--baseline', '--serve'])
      const stopped = await runDriveCopy(['7', '--stop'])

      expect(served).toEqual({
        record: expect.objectContaining({
          reason: 'copied',
          url: `http://localhost:${passPort}`,
          port: passPort,
          pid: expect.any(Number),
        }),
        exit: 0,
      })
      expect(stopped).toEqual({
        record: expect.objectContaining({
          reason: 'stopped',
          pid: served.record.pid,
        }),
        exit: 0,
      })
      expect(served.record).not.toHaveProperty('checkout')
      expect(stopped.record).not.toHaveProperty('checkout')
      expect(await answers(passPort)).toBe(false)
    })

    describe('for two apps', () => {
      /** Two apps, each answering with its cwd. The main app declares a health path the site does not serve. */
      function writeTwoApps(): void {
        const serveOn = (port: number, health: number) =>
          JSON.stringify([
            process.execPath,
            '-e',
            `${RUNNER_WATCH}; Bun.serve({ port: ${port}, fetch: (req) => new Response(process.cwd(), { status: new URL(req.url).pathname === '/health' ? ${health} : 200 }) })`,
          ])
        writeRepoFile(
          'canon/config/app.toml',
          [
            '[health]',
            'paths = ["/health"]',
            '[preview]',
            'writes = ["board"]',
            `port = ${base}`,
            `serve = ${serveOn(passPort, 200)}`,
            '[preview.targets.web]',
            'root = "web"',
            `port = ${base + 1}`,
            `serve = ${serveOn(webPort, 404)}`,
            '',
          ].join('\n'),
        )
        writeRepoFile('web/index.html', '<p>')
        writeFileSync(
          join(tempDir, 'files.json'),
          JSON.stringify([
            { filename: 'src/app.ts', status: 'modified' },
            { filename: 'web/index.html', status: 'modified' },
          ]),
        )
      }

      it('should serve each app in turn, ending the first, and stop with nothing left running', async () => {
        writeTwoApps()
        const main = await runDriveCopy(['7', '--baseline', '--serve'])

        const web = await runDriveCopy(['7', '--serve', '--target', 'web'])
        const cwd = await (await fetch(`http://localhost:${webPort}/`)).text()
        const mainAnswers = await answers(passPort)
        const stopped = await runDriveCopy(['7', '--stop'])

        expect(main.record).toMatchObject({
          target: 'main',
          targets: ['main', 'web'],
          port: passPort,
        })
        expect(web.record).toMatchObject({ target: 'web', port: webPort })
        expect(cwd).toMatch(/\/repo\/web$/)
        expect(mainAnswers).toBe(false)
        expect(stopped.record).toMatchObject({
          reason: 'stopped',
          pid: web.record.pid,
          target: 'web',
          servers: [
            { target: 'main' },
            { target: 'web', pid: web.record.pid, port: webPort },
          ],
        })
        expect(await answers(webPort)).toBe(false)
      })
    })

    it('should serve an empty copy when the worktree holds no writes path', async () => {
      writeServe(200, { writes: ['gone'] })

      const served = await runDriveCopy(['7', '--serve'])

      expect(served).toEqual({
        record: expect.objectContaining({
          reason: 'copied',
          copied: [],
          missing: ['gone'],
          url: `http://localhost:${passPort}`,
        }),
        exit: 0,
      })
    })

    describe('pinned by an install command', () => {
      const INSTALL = [
        process.execPath,
        '-e',
        "require('fs').writeFileSync('installed', '')",
      ]
      /** Answers `/` with the frames file read from the server's own cwd. */
      const serveCwdFrames = () => [
        process.execPath,
        '-e',
        `${RUNNER_WATCH}\nBun.serve({ port: ${base} + Number(process.env.WORKTREE_PORT_OFFSET), fetch: () => new Response(require('fs').readFileSync('board/frames.json', 'utf8'), { headers: { 'content-type': 'text/html' } }) })`,
      ]

      function registered(): string {
        return git('worktree', 'list', '--porcelain')
      }

      beforeEach(() => {
        writePull('feat/x', git('rev-parse', 'HEAD'))
      })

      /** A run that throws reports no checkout, so git names the one a failing test left. */
      afterEach(() => {
        const left = registered().match(/(?<=^worktree ).*canon-pass-.*$/gm)
        reportedCheckouts.push(...(left ?? []))
      })

      it('should serve the pull request head while the worktree holds a later commit', async () => {
        writePull('feat/x', git('rev-parse', 'HEAD'))
        writeRepoFile('board/frames.json', '{"x":"later"}')
        git('commit', '-q', '-am', 'mid-pass fix')
        writeServe(200, { install: INSTALL, serve: serveCwdFrames() })

        const served = await runDriveCopy(['7', '--baseline', '--serve'])

        expect(served).toEqual({
          record: expect.objectContaining({
            reason: 'copied',
            port: passPort,
            checkout: expect.any(String),
          }),
          exit: 0,
        })
        const checkout = String(served.record.checkout)
        expect(existsSync(join(checkout, 'installed'))).toBe(true)
        expect(
          readFileSync(
            join(String(served.record.copyRoot), 'board/frames.json'),
            'utf8',
          ),
        ).toBe('{"x":0}')
        const page = await fetch(`http://localhost:${passPort}/`)
        expect(await page.text()).toBe('{"x":0}')
      })

      it('should remove the checkout on --stop after the server ends', async () => {
        writeServe(200, { install: INSTALL })
        const served = await runDriveCopy(['7', '--serve'])
        const checkout = String(served.record.checkout)

        const stopped = await runDriveCopy(['7', '--stop'])

        expect(stopped).toEqual({
          record: expect.objectContaining({
            reason: 'stopped',
            checkout: { path: checkout, removed: true },
          }),
          exit: 0,
        })
        expect(existsSync(checkout)).toBe(false)
        expect(registered()).not.toContain(checkout)
      })

      it('should refuse as install-failed with the output tail and leave no checkout registered', async () => {
        writeServe(200, {
          install: [
            process.execPath,
            '-e',
            "console.error('lockfile drift'); process.exit(5)",
          ],
        })
        const before = registered()

        const outcome = await runDriveCopy(['7', '--serve'])

        expect(outcome).toEqual({
          record: expect.objectContaining({
            reason: 'install-failed',
            install: expect.objectContaining({
              exit: 5,
              timedOut: false,
              output: ['lockfile drift'],
            }),
          }),
          exit: 1,
        })
        expect(registered()).toBe(before)
        expect(await answers(passPort)).toBe(false)
      })

      it('should refuse as checkout-failed naming a head nobody holds', async () => {
        const missing = 'f'.repeat(40)
        writePull('feat/x', missing)
        writeServe(200, { install: INSTALL })

        const outcome = await runDriveCopy(['7', '--serve'])

        expect(outcome).toEqual({
          record: expect.objectContaining({
            reason: 'checkout-failed',
            commit: missing,
          }),
          exit: 1,
        })
      })

      it('should remove the checkout when the server it served fails', async () => {
        writeServe(500, { install: INSTALL })
        const before = registered()

        const outcome = await runDriveCopy(['7', '--serve'])

        expect(outcome.record).toMatchObject({ reason: 'preview-stale' })
        expect(registered()).toBe(before)
      })

      it('should remove the checkout and surface the error when the copy root cannot be made', async () => {
        writeServe(200, { install: INSTALL })
        const before = registered()
        writeRepoFile(
          '.canon/tmp/pr/review-ui/x',
          'a file where the folder goes',
        )

        const result = await execDriveCopy(['7', '--serve'])

        expect(result.exitCode).toBe(1)
        expect(result.stderr).toContain('ENOTDIR')
        expect(registered()).toBe(before)
      })

      it('should stop the server and remove the checkout when the page check throws', async () => {
        // The server turns the config into a folder, so reading the health paths after the start throws.
        const config = join(repoRoot, 'canon/config/app.toml')
        const pidFile = join(tempDir, 'server-pid')
        writeServe(200, {
          install: INSTALL,
          serve: [
            process.execPath,
            '-e',
            `${RUNNER_WATCH}\nconst fs = require('fs'); fs.mkdirSync(${JSON.stringify(config)}); fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); Bun.serve({ port: ${passPort}, fetch: () => new Response('<p>') })`,
          ],
        })
        const before = registered()

        const result = await execDriveCopy(['7', '--serve'])

        const pid = Number(readFileSync(pidFile, 'utf8'))
        reportedPids.push(pid)
        expect(result.exitCode).toBe(1)
        expect(result.stderr).toContain('EISDIR')
        expect(isGroupAlive(pid)).toBe(false)
        expect(registered()).toBe(before)
      })
    })

    it('should drive as before with no url when the project declares no serve', async () => {
      writeRepoFile('canon/config/preview.json', '{"writes":["board"]}')

      const outcome = await runDriveCopy(['7', '--baseline', '--serve'])

      expect(outcome).toEqual({
        record: expect.objectContaining({ reason: 'copied' }),
        exit: 0,
      })
      expect(outcome.record).not.toHaveProperty('url')
    })

    it('should keep the worker copy under --serve when the project declares no serve', async () => {
      writeRepoFile('canon/config/preview.json', '{"writes":["board"]}')

      const outcome = await runDriveCopy(['7', '--baseline', '--serve'])

      expect(String(outcome.record.copyRoot)).toMatch(
        /\.canon\/tmp\/pr\/review-ui\/x\/board$/,
      )
    })

    it('should stop the last pass server before starting the next one', async () => {
      writeServe()
      const first = await runDriveCopy(['7', '--serve'])

      const second = await runDriveCopy(['7', '--serve'])

      expect(second.record).toMatchObject({ reason: 'copied', port: passPort })
      expect(second.record.pid).not.toBe(first.record.pid)
      expect(() => process.kill(-Number(first.record.pid), 0)).toThrow()
    })

    it('should refuse as serve-failed with the output tail when the serve command exits early', async () => {
      writeServe(200, {
        serve: [
          process.execPath,
          '-e',
          "console.error('missing dev dependency'); process.exit(4)",
        ],
      })

      const outcome = await runDriveCopy(['7', '--serve'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'serve-failed',
          serve: expect.objectContaining({
            cause: 'exited',
            exit: 4,
            output: ['missing dev dependency'],
          }),
        }),
        exit: 1,
      })
    })

    it('should refuse as preview-stale and stop the server when the page answers 500', async () => {
      writeServe(500)

      const outcome = await runDriveCopy(['7', '--serve'])

      expect(outcome).toEqual({
        record: expect.objectContaining({
          reason: 'preview-stale',
          path: '/',
          status: 500,
          stopped: true,
        }),
        exit: 1,
      })
      expect(await answers(passPort)).toBe(false)
    })

    it('should stop the server once no worktree holds the branch any more', async () => {
      writeServe()
      const served = await runDriveCopy(['7', '--serve'])
      git('checkout', '-q', '-b', 'chore/elsewhere')

      const stopped = await runDriveCopy(['7', '--stop'])

      expect(stopped).toEqual({
        record: expect.objectContaining({
          reason: 'stopped',
          pid: served.record.pid,
        }),
        exit: 0,
      })
      expect(await answers(passPort)).toBe(false)
    })

    it('should read as not-running on a --stop with no server started', async () => {
      const outcome = await runDriveCopy(['7', '--stop'])

      expect(outcome).toEqual({
        record: expect.objectContaining({ reason: 'not-running' }),
        exit: 0,
      })
    })

    it.each([['--check'], ['--baseline']])(
      'should refuse --stop combined with %s',
      async (flag) => {
        const outcome = await runDriveCopy(['7', '--stop', flag])

        expect(outcome.record).toMatchObject({ reason: 'bad-flags' })
      },
    )

    it('should refuse --serve combined with --check', async () => {
      const outcome = await runDriveCopy(['7', '--serve', '--check'])

      expect(outcome.record).toMatchObject({ reason: 'bad-flags' })
    })
  })
})
