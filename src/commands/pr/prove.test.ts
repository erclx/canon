import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, PROXY_GH, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'
import { scanReel } from '@/pr/frames'

const encoders = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], {
  encoding: 'utf8',
})
const canEncode =
  encoders.status === 0 && encoders.stdout.includes('libwebp_anim')

const MACHINE = { home: '/home/someone', user: 'someone', jobs: '/jobs' }

describe('canon pr prove', () => {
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

  /** Commits the config and the script, and points pull request 7 at that commit. */
  function pull(
    config: string,
    script = '',
    author_association = 'OWNER',
  ): string {
    write('canon/config/app.toml', config)
    write('prove.sh', script)
    git('add', '.')
    git('commit', '-q', '-m', 'change')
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

  function start(number = '7', ...flags: string[]) {
    return execa(
      process.execPath,
      [CLI, 'pr', 'prove', number, '--json', '--root', repo, ...flags],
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
  }

  async function run(...flags: string[]) {
    const result = await start('7', ...flags)
    return { record: JSON.parse(result.stdout), exit: result.exitCode }
  }

  beforeEach(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), 'canon-pr-prove-')))
    repo = join(temp, 'repo')
    mkdirSync(repo)
    mkdirSync(join(temp, 'bin'))
    writeFileSync(join(temp, 'bin', 'gh'), PROXY_GH, { mode: 0o755 })
    git('init', '-q', '-b', 'feat/x')
    write('.gitignore', '.canon/\n')
  })

  afterEach(() => {
    rmSync(temp, { recursive: true, force: true })
  })

  const PICTURES =
    '[prove]\nrun = ["sh", "prove.sh"]\npictures = ["shots/*.png"]\n'

  it('should name the head it ran, the command, and each picture it left', async () => {
    const head = pull(
      PICTURES,
      'mkdir shots; printf b > shots/b.png; printf a > shots/a.png; echo shot',
    )

    const { record, exit } = await run()

    expect(exit).toBe(0)
    expect(record).toMatchObject({
      reason: 'ok',
      number: 7,
      head,
      run: {
        command: ['sh', 'prove.sh'],
        exit: 0,
        timedOut: false,
        output: ['shot'],
      },
      pictures: [{ name: 'shots/a.png' }, { name: 'shots/b.png' }],
      clips: [],
      reelSkip: { reason: 'no-clip' },
    })
    expect(readFileSync(record.pictures[0].path, 'utf8')).toBe('a')
    expect(record).not.toHaveProperty('passedOver')
    expect(record).not.toHaveProperty('checkout')
  })

  it('should say the command stands in for a preview the head declares too', async () => {
    pull(
      `${PICTURES}\n[preview]\nwrites = ["data"]\n`,
      'mkdir shots; printf a > shots/a.png',
    )

    const { record } = await run()

    expect(record).toMatchObject({ reason: 'ok', passedOver: ['preview'] })
  })

  describe('with an author from outside the repository', () => {
    const SHOT = 'mkdir shots; printf a > shots/a.png'

    it.each(['CONTRIBUTOR', 'NONE'])(
      'should refuse a %s and name the commit to read',
      async (association) => {
        const marker = join(temp, 'ran')
        const head = pull(PICTURES, `touch ${marker}; ${SHOT}`, association)

        const { record, exit } = await run()

        expect(exit).toBe(1)
        expect(record).toMatchObject({ reason: 'unread-author', head })
        expect(existsSync(marker)).toBe(false)
      },
    )

    it('should run the commit a person read', async () => {
      const head = pull(PICTURES, SHOT, 'NONE')

      const { record, exit } = await run('--head', head)

      expect(exit).toBe(0)
      expect(record).toMatchObject({ reason: 'ok', head })
    })

    it('should refuse a push that landed after the read', async () => {
      const marker = join(temp, 'ran')
      const read = pull(PICTURES, SHOT, 'NONE')
      const head = pull(PICTURES, `touch ${marker}`, 'NONE')

      const { record, exit } = await run('--head', read)

      expect(exit).toBe(1)
      expect(record).toMatchObject({ reason: 'head-moved', head, read })
      expect(existsSync(marker)).toBe(false)
    })

    it('should refuse a short commit, which another commit can be made to match', async () => {
      const head = pull(PICTURES, SHOT, 'NONE')

      const { record, exit } = await run('--head', head.slice(0, 7))

      expect({ reason: record.reason, exit }).toEqual({
        reason: 'bad-head',
        exit: 1,
      })
    })
  })

  it("should hold a member's change to the commit --head names too", async () => {
    const read = pull(PICTURES, 'exit 0')
    pull(PICTURES, 'exit 1')

    const { record } = await run('--head', read)

    expect(record.reason).toBe('head-moved')
  })

  it('should run nothing and pass when the head declares no command', async () => {
    pull('[drive]\naccess = "/"\n')

    const { record, exit } = await run()

    expect({ reason: record.reason, exit }).toEqual({
      reason: 'no-config',
      exit: 0,
    })
  })

  it.each([
    ['no-proof', 'echo done'],
    ['run-failed', 'exit 3'],
  ])(
    'should refuse as %s with what the command printed',
    async (reason, script) => {
      pull(PICTURES, `echo said; ${script}`)

      const { record, exit } = await run()

      expect(exit).toBe(1)
      expect(record.reason).toBe(reason)
      expect(record.run.output).toContain('said')
    },
  )

  it('should refuse a failing install and name the install as what ran', async () => {
    pull(`${PICTURES}install = ["sh", "-c", "exit 4"]\n`)

    const { record } = await run()

    expect(record).toMatchObject({
      reason: 'install-failed',
      run: { command: ['sh', '-c', 'exit 4'], exit: 4 },
    })
  })

  it('should refuse a command with nowhere to leave its proof', async () => {
    pull('[prove]\nrun = ["sh", "prove.sh"]\n')

    const { record, exit } = await run()

    expect({ reason: record.reason, exit }).toEqual({
      reason: 'bad-config',
      exit: 1,
    })
  })

  it('should clean up and say so when it is told to stop', async () => {
    const started = join(temp, 'started')
    pull(
      PICTURES,
      `pwd > ${started}.tmp; mv ${started}.tmp ${started}; sleep 60`,
    )

    const running = start()
    while (!existsSync(started)) await Bun.sleep(20)
    running.kill('SIGTERM')
    const result = await running

    expect(JSON.parse(result.stdout)).toMatchObject({ reason: 'interrupted' })
    expect(existsSync(readFileSync(started, 'utf8').trim())).toBe(false)
    expect(git('worktree', 'list').split('\n')).toHaveLength(1)
  })

  describe.skipIf(!canEncode)('with a clip', () => {
    const CLIPS = '[prove]\nrun = ["sh", "prove.sh"]\nclips = ["clips/*.mp4"]\n'
    const FILM =
      'mkdir clips; ffmpeg -loglevel error -f lavfi -i testsrc=s=320x200:d=0.3:r=30 -pix_fmt yuv420p clips/a.mp4'

    it('should make a reel whose text a push can scan', async () => {
      pull(CLIPS, `${FILM}; echo "Rows" > clips/a.mp4.txt`)

      const { record } = await run()

      expect(record).toMatchObject({
        reason: 'ok',
        clips: [{ name: 'clips/a.mp4' }],
        reel: { clip: 'clips/a.mp4', postable: true },
      })
      expect(scanReel(record.reel.path, MACHINE)).toEqual({ kind: 'clean' })
    })

    it('should leave a reel with no text unscanned, so no push takes it', async () => {
      pull(CLIPS, FILM)

      const { record } = await run()

      expect(record).toMatchObject({ reason: 'ok', reel: { postable: false } })
      expect(scanReel(record.reel.path, MACHINE)).toEqual({
        kind: 'unscanned',
        strings: 'missing',
      })
    })

    it('should still hand back the clip when it cannot be made into a reel', async () => {
      pull(CLIPS, 'mkdir clips; echo no > clips/a.mp4')

      const { record, exit } = await run()

      expect(exit).toBe(0)
      expect(record).toMatchObject({
        reason: 'ok',
        clips: [{ name: 'clips/a.mp4' }],
        reelSkip: { reason: 'reel-failed' },
      })
    })
  })
})
