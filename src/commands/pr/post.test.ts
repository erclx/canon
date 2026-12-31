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

describe('canon pr post', () => {
  const PINNED = 'b'.repeat(40)
  const REVIEW = '## Review\n\n`$HOME` and "quotes" stay.\n\n<!-- m -->\n\n'
  let dir: string
  let bodyFile: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canon-pr-post-'))
    const bin = join(dir, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh-post.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
    bodyFile = join(dir, 'body.md')
    writeFileSync(bodyFile, REVIEW)
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  async function runPost(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'post', ...args, '--json'],
      {
        cwd: dir,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
          XDG_CACHE_HOME: join(dir, 'cache'),
          GH_REPO: 'o/r',
          FAKE_GH_DIR: dir,
        },
      },
    )
    return {
      record: JSON.parse(result.stdout) as Record<string, unknown>,
      exit: result.exitCode,
    }
  }
  const payload = (): unknown =>
    JSON.parse(readFileSync(join(dir, 'payload.json'), 'utf8'))
  const payloads = (): unknown[] =>
    readFileSync(join(dir, 'payloads'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  const writes = (): string[] =>
    existsSync(join(dir, 'writes'))
      ? readFileSync(join(dir, 'writes'), 'utf8').trim().split('\n')
      : []

  it('should post a comment from a relative path and exit 0', async () => {
    const outcome = await runPost(['7', '--body-file', 'body.md'])

    expect(outcome).toEqual({
      record: expect.objectContaining({
        number: 7,
        reason: 'posted',
        id: 11,
        url: 'https://github.com/o/r/pull/7#x',
        linked: 0,
        threads: { opened: [], replied: [], edited: [], kept: [] },
        density: [],
      }),
      exit: 0,
    })
    expect(writes()).toEqual([
      'api -X POST repos/{owner}/{repo}/issues/7/comments --input -',
    ])
    expect(payload()).toEqual({ body: REVIEW })
  })

  it('should post a review as COMMENT pinned to its commit', async () => {
    await runPost([
      '7',
      '--body-file',
      bodyFile,
      '--review',
      '--commit',
      PINNED,
    ])

    expect(writes()).toEqual([
      'api -X POST repos/{owner}/{repo}/pulls/7/reviews --input -',
    ])
    expect(payload()).toEqual({
      event: 'COMMENT',
      commit_id: PINNED,
      body: REVIEW,
    })
  })

  it.each([
    [
      '--edit-comment',
      'api -X PATCH repos/{owner}/{repo}/issues/comments/11 --input -',
    ],
    [
      '--edit-review',
      'api -X PUT repos/{owner}/{repo}/pulls/7/reviews/11 --input -',
    ],
  ])('should replace the named text on %s', async (flag, call) => {
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify([{ id: 11, user: { login: 'me' }, body: '## Review\n' }]),
    )

    const { record } = await runPost(['7', '--body-file', bodyFile, flag, '11'])

    expect(record.reason).toBe('edited')
    expect(writes()).toEqual([call])
    expect(payload()).toEqual({ body: REVIEW })
  })

  it('should turn blue the box on the earlier review its own account wrote, after the close', async () => {
    const row = (id: number, login: string) => ({
      id,
      user: { login },
      body: `## Review\n\n> [!WARNING]\n> **1 finding to fix**\n\nCounts.\n\n<!-- review-pr: commit=${PINNED} read-at=2026-12-28T10:00:00Z -->`,
      submitted_at: '2026-12-28T10:00:00Z',
    })
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify([row(4, 'stranger'), row(5, 'me')]),
    )
    writeFileSync(bodyFile, '## Review closed\n\nAll fixed.\n')

    const { record, exit } = await runPost([
      '7',
      '--body-file',
      bodyFile,
      '--review',
    ])

    expect(exit).toBe(0)
    expect(record.callouts).toEqual({ cleared: [5], left: [] })
    expect(writes()).toEqual([
      'api -X POST repos/{owner}/{repo}/pulls/7/reviews --input -',
      'api -X PUT repos/{owner}/{repo}/pulls/7/reviews/5 --input -',
    ])
    expect(payload()).toEqual({
      body: `## Review\n\n> [!NOTE]\n> **Settled: 1 finding, see the [closing review](https://github.com/o/r/pull/7#x)**\n\nCounts.\n\n<!-- review-pr: commit=${PINNED} read-at=2026-12-28T10:00:00Z -->`,
    })
  })

  it('should refuse a second close with the review to rewrite and the command that does it', async () => {
    const row = (id: number, login: string) => ({
      id,
      user: { login },
      body: '## Review closed\n\nAll fixed.\n',
    })
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify([row(5, 'me'), row(6, 'stranger')]),
    )
    writeFileSync(join(dir, 'a close.md'), '## Review closed\n\nHolds.\n')

    const { record, exit } = await runPost([
      '7',
      '--body-file',
      'a close.md',
      '--review',
      '--root',
      dir,
    ])

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      number: 7,
      reason: 'already-closed',
      standing: 5,
      message: expect.stringContaining(
        `canon pr post 7 --body-file 'a close.md' --edit-review 5 --root '${dir}' --json`,
      ),
    })
    expect(writes()).toEqual([])
  })

  it('should refuse an edit that closes an open review with the command that posts a new one', async () => {
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify([{ id: 5, user: { login: 'me' }, body: '## Review\n' }]),
    )
    writeFileSync(bodyFile, '## Review closed\n\nHolds.\n')

    const { record, exit } = await runPost([
      '7',
      '--body-file',
      bodyFile,
      '--edit-review',
      '5',
    ])

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      number: 7,
      reason: 'heading-changed',
      message: expect.stringContaining(
        `canon pr post 7 --body-file '${bodyFile}' --review --json`,
      ),
    })
    expect(writes()).toEqual([])
  })

  it('should post a close over one the operator dismissed', async () => {
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify([
        {
          id: 5,
          user: { login: 'me' },
          body: '## Review closed\n',
          state: 'DISMISSED',
        },
      ]),
    )
    writeFileSync(bodyFile, '## Review closed\n\nHolds.\n')

    const { record } = await runPost(['7', '--body-file', bodyFile, '--review'])

    expect(record.reason).toBe('posted')
  })

  describe('links', () => {
    const RESPONSE =
      '## Review response\n\n- `a.ts` line 4: fixed in `bbbbbbb`, not `deadbeef`.\n'
    const address = (commit: string): string =>
      `https://github.com/o/r/blob/${commit}/src/a.ts#L4`
    const review = (commit: string, submitted_at: string, login = 'me') => ({
      user: { login },
      body: `## Review\n\n- **minor** ([line 4](${address(commit)})): no.\n`,
      submitted_at,
    })
    const linkedTo = (commit: string): string =>
      `## Review response\n\n- [\`a.ts\` line 4](${address(commit)}): fixed in [\`bbbbbbb\`](https://github.com/o/r/commit/${PINNED}), not \`deadbeef\`.\n`
    const writeReviews = (): void =>
      writeFileSync(
        join(dir, 'reviews.json'),
        JSON.stringify([
          review('1'.repeat(40), '2026-12-27T10:00:00Z'),
          review('2'.repeat(40), '2026-12-27T12:00:00Z'),
          review('3'.repeat(40), '2026-12-27T10:30:00Z', 'stranger'),
        ]),
      )

    beforeEach(() => writeFileSync(bodyFile, RESPONSE))

    it('should link a response to the newest review its own account posted', async () => {
      writeReviews()

      const { record } = await runPost(['7', '--body-file', bodyFile])

      expect(record).toMatchObject({ reason: 'posted', linked: 2 })
      expect(payload()).toEqual({ body: linkedTo('2'.repeat(40)) })
    })

    it('should link an edited response to the review it answered', async () => {
      writeReviews()

      const { record } = await runPost([
        '7',
        '--body-file',
        bodyFile,
        '--edit-comment',
        '11',
      ])

      expect(record).toMatchObject({ reason: 'edited', linked: 2 })
      expect(payload()).toEqual({ body: linkedTo('1'.repeat(40)) })
    })

    it('should post the text as written when the reviews cannot be read', async () => {
      const { record, exit } = await runPost(['7', '--body-file', bodyFile])

      expect(record).toMatchObject({ reason: 'posted', linked: 0 })
      expect(record.linkFailure).toEqual(expect.any(String))
      expect(payload()).toEqual({ body: RESPONSE })
      expect(exit).toBe(0)
    })
  })

  describe('threads', () => {
    const HEAD = 'a'.repeat(40)
    const link = (lines: string): string =>
      `[line](https://github.com/o/r/blob/${HEAD}/src/a.ts#${lines})`
    const inline = (id: number, over: Record<string, unknown> = {}) => ({
      id,
      pull_request_review_id: 11,
      in_reply_to_id: null,
      path: 'src/a.ts',
      line: null,
      start_line: null,
      original_line: 4,
      original_start_line: null,
      body: '**minor**: no.',
      html_url: `https://github.com/o/r/pull/7#discussion_r${id}`,
      created_at: '2026-12-27T10:00:00Z',
      user: { login: 'me' },
      ...over,
    })

    beforeEach(() => writeFileSync(join(dir, 'reviews.json'), '[]'))

    it('should post a review with a thread per finding in the diff', async () => {
      writeFileSync(
        bodyFile,
        `## Review\n\n0 critical, 0 should-fix, 3 minor.\n\n**\`src/a.ts\`**\n\n- **minor** (${link('L4')}): one.\n- **minor** (${link('L2-L3')}): two.\n- **minor** (${link('L90')}): far.\n`,
      )

      const { record } = await runPost([
        '7',
        '--body-file',
        bodyFile,
        '--review',
        '--commit',
        HEAD,
      ])

      expect(payload()).toEqual({
        event: 'COMMENT',
        commit_id: HEAD,
        body: `## Review\n\n0 critical, 0 should-fix, 3 minor.\n\n**\`src/a.ts\`**\n\n- **minor** (${link('L90')}): far.\n`,
        comments: [
          {
            path: 'src/a.ts',
            line: 4,
            side: 'RIGHT',
            body: '**minor**: one.',
          },
          {
            path: 'src/a.ts',
            line: 3,
            side: 'RIGHT',
            start_line: 2,
            start_side: 'RIGHT',
            body: '**minor**: two.',
          },
        ],
      })
      expect(record.threads).toEqual({
        opened: [
          { severity: 'minor', file: 'src/a.ts', line: 4 },
          { severity: 'minor', file: 'src/a.ts', line: 2 },
        ],
        replied: [],
        edited: [],
        kept: [{ severity: 'minor', file: 'src/a.ts', line: 90 }],
      })
    })

    it('should reply on the original line of its own thread, then post the response', async () => {
      writeFileSync(
        join(dir, 'inline.json'),
        JSON.stringify([
          inline(30),
          inline(31, { user: { login: 'stranger' } }),
        ]),
      )
      writeFileSync(
        bodyFile,
        '## Review response\n\nFixed.\n\n- **minor**, `a.ts` line 4: declined. It is asked for.\n',
      )

      const { record } = await runPost(['7', '--body-file', bodyFile])

      expect(writes()).toEqual([
        'api -X POST repos/{owner}/{repo}/pulls/7/comments/30/replies --input -',
        'api -X POST repos/{owner}/{repo}/issues/7/comments --input -',
      ])
      expect(payloads()).toEqual([
        {
          body: 'Declined. It is asked for.\n\n<!-- review-address: reply -->',
        },
        { body: '## Review response\n\nFixed.\n' },
      ])
      expect(record).toMatchObject({
        threads: { replied: [{ severity: 'minor', file: 'a.ts', line: 4 }] },
      })
    })

    it('should update the reply a response sent when the response is edited', async () => {
      writeFileSync(
        join(dir, 'inline.json'),
        JSON.stringify([
          inline(30),
          inline(40, {
            in_reply_to_id: 30,
            body: 'Fixed.\n\n<!-- review-address: reply -->',
          }),
        ]),
      )
      writeFileSync(
        bodyFile,
        '## Review response\n\nFixed.\n\n- **minor**, `a.ts` line 4: declined.\n',
      )

      await runPost(['7', '--body-file', bodyFile, '--edit-comment', '11'])

      expect(writes()).toEqual([
        'api -X PATCH repos/{owner}/{repo}/pulls/comments/40 --input -',
        'api -X PATCH repos/{owner}/{repo}/issues/comments/11 --input -',
      ])
    })

    it('should try the comment after a refused reply and claim no reply landed', async () => {
      writeFileSync(join(dir, 'inline.json'), JSON.stringify([inline(30)]))
      writeFileSync(join(dir, 'fail'), 'gh: Forbidden (HTTP 403)')
      writeFileSync(
        bodyFile,
        '## Review response\n\n- **minor**, `a.ts` line 4: declined.\n',
      )

      const { record, exit } = await runPost(['7', '--body-file', bodyFile])

      expect(record).toMatchObject({
        reason: 'post-failed',
        mayHaveLanded: false,
      })
      expect(record).not.toHaveProperty('threads')
      expect(writes()).toEqual([
        'api -X POST repos/{owner}/{repo}/pulls/7/comments/30/replies --input -',
        'api -X POST repos/{owner}/{repo}/issues/7/comments --input -',
      ])
      expect(exit).toBe(1)
    })

    it('should send one reply to the comment that opened the thread', async () => {
      writeFileSync(bodyFile, 'It still breaks.\n')

      const { record } = await runPost([
        '7',
        '--body-file',
        bodyFile,
        '--reply',
        '44',
      ])

      expect(record.reason).toBe('posted')
      expect(writes()).toEqual([
        'api -X POST repos/{owner}/{repo}/pulls/7/comments/30/replies --input -',
      ])
      expect(payload()).toEqual({ body: 'It still breaks.\n' })
    })

    it.each([
      ['another pull request', '45'],
      ['nothing', '46'],
    ])('should refuse a reply to a comment on %s', async (_name, id) => {
      const { record } = await runPost([
        '7',
        '--body-file',
        bodyFile,
        '--reply',
        id,
      ])

      expect(record.reason).toBe('bad-input')
      expect(writes()).toEqual([])
    })
  })

  it('should send the text it scanned when the file changes after the read', async () => {
    writeFileSync(join(dir, 'rewrite'), bodyFile)

    await runPost(['7', '--body-file', bodyFile])

    expect(readFileSync(bodyFile, 'utf8')).toBe('swapped')
    expect(payload()).toEqual({ body: REVIEW })
  })

  it('should name the hits on scan-failed and write nothing', async () => {
    writeFileSync(bodyFile, 'Ships the v228.6 track.\n')

    const outcome = await runPost(['7', '--body-file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({
        reason: 'scan-failed',
        phaseLabels: ['v228.6'],
      }),
      exit: 1,
    })
    expect(writes()).toEqual([])
  })

  it('should say how to reword a refused version and that the tags went unread', async () => {
    writeFileSync(bodyFile, 'Broken since v9.9.9.\n')

    const { record } = await runPost(['7', '--body-file', bodyFile])

    expect(record.message).toContain('without its `v`')
    expect(record.message).toContain('could not be read')
  })

  it('should post a review naming a release the repository tagged', async () => {
    execaSync('git', ['-C', dir, 'init', '-q'])
    execaSync('git', [
      '-C',
      dir,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'x',
    ])
    execaSync('git', ['-C', dir, 'tag', 'v5.178.0'])
    writeFileSync(bodyFile, 'Broken since v5.178.0.\n')

    const { record } = await runPost(['7', '--body-file', bodyFile, '--review'])

    expect(record.reason).toBe('posted')
  })

  it('should post past a density finding and carry it in the record', async () => {
    writeFileSync(bodyFile, `## Review\n\n- ${'word '.repeat(60)}\n`)

    const { record, exit } = await runPost(['7', '--body-file', bodyFile])

    expect(record.reason).toBe('posted')
    expect(record.density).toEqual([
      expect.objectContaining({ kind: 'bullet-length', line: 3 }),
    ])
    expect(exit).toBe(0)
  })

  it.each([
    [
      'a refused pin',
      ['--review', '--commit', PINNED],
      'gh: Unprocessable Entity (HTTP 422)',
      { reason: 'pin-refused' },
    ],
    [
      'a server error',
      [],
      'gh: Bad Gateway (HTTP 502)',
      { reason: 'post-failed', mayHaveLanded: true },
    ],
    [
      'a refused login',
      [],
      'gh: Forbidden (HTTP 403)',
      { reason: 'post-failed', mayHaveLanded: false },
    ],
  ])(
    'should report %s and write once',
    async (_name, flags, stderr, expected) => {
      writeFileSync(join(dir, 'fail'), stderr)

      const outcome = await runPost(['7', '--body-file', bodyFile, ...flags])

      expect(outcome).toEqual({
        record: expect.objectContaining({ ...expected, detail: stderr }),
        exit: 1,
      })
      expect(writes()).toHaveLength(1)
    },
  )

  it('should carry the errors GitHub gave in detail', async () => {
    writeFileSync(join(dir, 'fail'), 'gh: Validation Failed (HTTP 422)')
    writeFileSync(
      join(dir, 'fail-body'),
      '{"message":"Validation Failed","errors":["was submitted too quickly"]}',
    )

    const { record } = await runPost(['7', '--body-file', bodyFile])

    expect(record.detail).toBe(
      'gh: Validation Failed (HTTP 422) ["was submitted too quickly"]',
    )
  })

  it('should refuse a missing file as file-missing with the path it tried', async () => {
    const outcome = await runPost(['7', '--body-file', 'absent.md'])

    expect(outcome.record).toMatchObject({ reason: 'file-missing' })
    expect(outcome.record.file).toMatch(/\/absent\.md$/)
    expect(outcome.exit).toBe(1)
  })

  it('should refuse a number naming no pull request as no-pull', async () => {
    const { record } = await runPost(['8', '--body-file', bodyFile])

    expect(record.reason).toBe('no-pull')
    expect(writes()).toEqual([])
  })

  it.each([
    ['a malformed number', ['7x']],
    ['a pin with no review', ['7', '--commit', PINNED]],
    ['a short commit', ['7', '--review', '--commit', 'abc1234']],
    ['two targets', ['7', '--review', '--edit-comment', '11']],
    ['a reply beside a review', ['7', '--reply', '44', '--review']],
    ['a reply beside an edit', ['7', '--reply', '44', '--edit-review', '11']],
    ['a malformed id', ['7', '--edit-comment', '#11']],
    ['a malformed reply id', ['7', '--reply', 'r44']],
  ])('should refuse %s as bad-input and write nothing', async (_name, args) => {
    const { record, exit } = await runPost([...args, '--body-file', bodyFile])

    expect(record.reason).toBe('bad-input')
    expect(exit).toBe(1)
    expect(writes()).toEqual([])
  })
})
