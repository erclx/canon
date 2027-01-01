import {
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
import {
  CLI,
  PROXY_GH,
  RUN_TIMEOUT_MS,
  markedCommentBody,
} from '@/commands/pr/fixture'

describe('canon pr reads through REST alone', () => {
  let tempDir: string
  let repoRoot: string
  let tip: string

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

  function writeFixture(name: string, value: unknown): void {
    writeFileSync(
      join(tempDir, name),
      typeof value === 'string' ? value : JSON.stringify(value),
    )
  }

  function pullRow(overrides: Record<string, unknown> = {}) {
    return {
      number: 7,
      body: '## Key changes\n\n- Add `src/a.ts`.\n',
      head: { ref: 'feat/x', sha: tip },
      base: { ref: 'main' },
      mergeable_state: 'clean',
      ...overrides,
    }
  }

  function markedReview(commit: string, submittedAt: string) {
    return {
      body: `## Review\n\nbody\n\n<!-- review-pr: commit=${commit} read-at=2026-10-03T10:00:00Z -->`,
      commit_id: 'f'.repeat(40),
      submitted_at: submittedAt,
    }
  }

  async function runVerb(
    verb: string,
    args: string[],
  ): Promise<Record<string, unknown>> {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', verb, ...args, '--json', '--root', repoRoot],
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
    return JSON.parse(result.stdout)
  }

  function spendCore(on = ''): void {
    writeFixture('rate-limited', {
      resources: {
        core: { limit: 5000, remaining: 0, reset: 1795321310, used: 5000 },
        graphql: { limit: 5000, remaining: 4978, reset: 1795321445 },
      },
    })
    if (on !== '') writeFixture('rate-limited-on', on)
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-rest-'))
    repoRoot = join(tempDir, 'repo')
    mkdirSync(repoRoot)
    mkdirSync(join(tempDir, 'bin'))
    writeFileSync(join(tempDir, 'bin', 'gh'), PROXY_GH, { mode: 0o755 })
    git('init', '-q', '-b', 'feat/x')
    writeFileSync(join(repoRoot, 'a.txt'), 'a')
    git('add', 'a.txt')
    git('commit', '-q', '-m', 'init')
    const bare = join(tempDir, 'origin.git')
    execaSync('git', ['init', '-q', '--bare', bare])
    git('remote', 'add', 'origin', bare)
    git('push', '-q', 'origin', 'feat/x')
    tip = git('rev-parse', 'HEAD').trim()
    writeFixture('pull.json', pullRow())
    writeFixture('listing.json', [pullRow()])
    writeFixture('reviews.json', [])
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  describe('a named number', () => {
    const VERBS: readonly (readonly string[])[] = [
      ['head'],
      ['checks'],
      ['review-state'],
      ['lift', '--check'],
      ['merge', '--dry-run'],
      ['evidence'],
      ['key-changes'],
    ]

    function pullCalls(): string[] {
      return readFileSync(join(tempDir, 'gh.log'), 'utf8')
        .split('\n')
        .filter((line) => line.includes('/pulls/'))
    }

    it.each(VERBS)(
      'should refuse a malformed number on %s before any pull read',
      async (verb, ...flags) => {
        writeFixture('gh.log', '')

        const record = await runVerb(verb, ['33x8', ...flags])

        expect(record).toMatchObject({ reason: 'bad-input', input: '33x8' })
        expect(String(record.message)).toContain('"33x8"')
        expect(pullCalls()).toEqual([])
      },
    )

    it.each(VERBS)(
      'should refuse a number naming no pull request on %s as no-pull',
      async (verb, ...flags) => {
        const record = await runVerb(verb, ['404', ...flags])

        expect(record).toMatchObject({ reason: 'no-pull', number: 404 })
        expect(String(record.message)).toContain('#404')
      },
    )
  })

  it('should read the head of a named pull request', async () => {
    const record = await runVerb('head', ['7'])

    expect(record).toMatchObject({ number: 7, state: 'fresh', tip })
  })

  it('should resolve the pull request open on the checkout branch', async () => {
    const record = await runVerb('head', [])

    expect(record).toMatchObject({ number: 7, branch: 'feat/x' })
  })

  it('should refuse as ambiguous-pull when two open pull requests share the branch', async () => {
    writeFixture('listing.json', [
      pullRow(),
      pullRow({ number: 8, base: { ref: 'release' } }),
    ])

    const record = await runVerb('head', [])

    expect(record.reason).toBe('ambiguous-pull')
  })

  it('should read a dirty pull request with no run as conflicted', async () => {
    writeFixture('pull.json', pullRow({ mergeable_state: 'dirty' }))

    const record = await runVerb('checks', ['7'])

    expect(record).toMatchObject({ conflicted: true, mergeState: 'DIRTY' })
  })

  it('should read a pending status beside a passing run as pending', async () => {
    writeFixture('checks.json', {
      total_count: 1,
      check_runs: [
        {
          head_sha: tip,
          status: 'completed',
          conclusion: 'success',
          name: 'check',
          id: 1,
        },
      ],
    })
    writeFixture('status.json', {
      total_count: 1,
      statuses: [{ context: 'vercel', state: 'pending' }],
    })

    const record = await runVerb('checks', ['7'])

    expect(record).toMatchObject({ state: 'pending', statuses: 1 })
  })

  it('should refuse runs-unreadable when the statuses cannot be read', async () => {
    writeFixture('status-fail', '')

    const record = await runVerb('checks', ['7'])

    expect(record.reason).toBe('runs-unreadable')
  })

  it('should not read an unknown merge state as conflicted', async () => {
    writeFixture('pull.json', pullRow({ mergeable_state: 'unknown' }))

    const record = await runVerb('checks', ['7'])

    expect(record).toMatchObject({ conflicted: false, mergeState: 'UNKNOWN' })
  })

  describe('checks with a job left out and its logs read', () => {
    const job = (id: number, name: string, over = {}) => ({
      head_sha: tip,
      status: 'completed',
      conclusion: 'success',
      name,
      id,
      app: { slug: 'github-actions' },
      ...over,
    })
    const flakyLog = [
      '2026-12-28T09:20:30.8Z   1 flaky',
      '2026-12-28T09:20:30.8Z     [chromium] › tests/a.spec.ts:2:31 › opens ───',
      '2026-12-28T09:20:30.8Z   3 passed (2s)',
      '',
    ].join('\n')

    beforeEach(() => {
      const runs = [
        job(1, 'E2E'),
        job(2, 'Unit'),
        job(3, 'Changes', { conclusion: 'skipped' }),
        job(4, 'Preview', { app: { slug: 'vercel' } }),
        job(5, '🍎 macOS Tests', { status: 'in_progress', conclusion: null }),
      ]
      writeFixture('checks.json', {
        total_count: runs.length,
        check_runs: runs,
      })
      writeFixture('log-1.txt', flakyLog)
    })

    it('should finish past the skipped job, listing the retried test and the unread log', async () => {
      const record = await runVerb('checks', [
        '7',
        '--wait',
        '1',
        '--skip',
        'macos',
        '--skip',
        'widnows',
        '--retried',
      ])

      expect(record).toMatchObject({
        reason: 'finished',
        state: 'passing',
        skipped: ['🍎 macOS Tests'],
        unfinished: [],
        unmatchedSkips: ['widnows'],
        retried: [
          {
            file: 'tests/a.spec.ts',
            line: 2,
            title: 'opens',
            project: 'chromium',
            job: 'E2E',
          },
        ],
        logsRead: 1,
        unreadLogs: ['Unit'],
      })
    })

    it('should name a job still going when the time runs out, and its log as unread', async () => {
      const record = await runVerb('checks', ['7', '--wait', '0', '--retried'])

      expect(record).toMatchObject({
        reason: 'timeout',
        unfinished: ['🍎 macOS Tests'],
        unreadLogs: ['Unit', '🍎 macOS Tests'],
      })
    })

    describe('over an earlier run of the job still going', () => {
      beforeEach(() => {
        const inRun = {
          details_url: 'https://github.com/acme/widgets/actions/runs/100/job/5',
        }
        writeFixture('checks.json', {
          total_count: 2,
          check_runs: [
            job(1, 'E2E', inRun),
            job(5, 'Unit', {
              ...inRun,
              status: 'in_progress',
              conclusion: null,
            }),
          ],
        })
        writeFixture('runs.json', {
          workflow_runs: [{ id: 100, workflow_id: 9, status: 'in_progress' }],
        })
        writeFixture('workflow-runs.json', { workflow_runs: [{ id: 90 }] })
        writeFixture('jobs.json', {
          total_count: 1,
          jobs: [
            {
              id: 95,
              name: 'Unit',
              conclusion: 'success',
              steps: [{ conclusion: 'success' }],
            },
          ],
        })
        writeFixture(
          'log-95.txt',
          ' Test Files  15 passed (15)\nCleaning up orphan processes\n',
        )
      })

      it('should finish with the job named apart from the unread logs', async () => {
        const record = await runVerb('checks', [
          '7',
          '--wait',
          '1',
          '--retried',
        ])

        expect(record).toMatchObject({
          reason: 'finished',
          state: 'pending',
          unfinished: ['Unit'],
          withoutPlaywright: ['Unit'],
          retried: [{ title: 'opens', job: 'E2E' }],
          logsRead: 1,
          unreadLogs: [],
        })
      })

      it('should wait for the job when its earlier log started Playwright', async () => {
        writeFixture(
          'log-95.txt',
          'Running 3 tests using 1 worker\nCleaning up orphan processes\n',
        )

        const record = await runVerb('checks', [
          '7',
          '--wait',
          '0',
          '--retried',
        ])

        expect(record).toMatchObject({
          reason: 'timeout',
          withoutPlaywright: [],
          unreadLogs: ['Unit'],
        })
      })

      it('should wait for the job when the retried tests are not asked for', async () => {
        const record = await runVerb('checks', ['7', '--wait', '0'])

        expect(record).toMatchObject({
          reason: 'timeout',
          unfinished: ['Unit'],
        })
        expect(record).not.toHaveProperty('withoutPlaywright')
      })
    })

    it('should leave a failed job it skips out of the state', async () => {
      writeFixture('checks.json', {
        total_count: 2,
        check_runs: [
          job(1, 'Unit'),
          job(2, 'macOS', { conclusion: 'failure' }),
        ],
      })

      const record = await runVerb('checks', ['7', '--skip', 'macos'])

      expect(record).toMatchObject({ state: 'passing', skipped: ['macOS'] })
      expect(record.failed).toBeUndefined()
    })

    it('should keep the plain record as it was', async () => {
      const record = await runVerb('checks', ['7'])

      expect(Object.keys(record).sort()).toEqual([
        'branch',
        'collapsed',
        'conflicted',
        'foreign',
        'matched',
        'mergeState',
        'number',
        'reported',
        'root',
        'state',
        'statuses',
        'tip',
      ])
    })

    it.each([
      ['bad-wait', ['--wait', 'soon']],
      ['bad-skip', ['--skip', '']],
    ])('should refuse %s', async (reason, flags) => {
      const record = await runVerb('checks', ['7', ...flags])

      expect(record.reason).toBe(reason)
    })
  })

  describe('checks over the required set', () => {
    function stageRuns(checkConclusion: string): void {
      writeFixture('checks.json', {
        total_count: 2,
        check_runs: [
          {
            head_sha: tip,
            status: 'completed',
            conclusion: checkConclusion,
            name: 'check',
            id: 1,
          },
          {
            head_sha: tip,
            status: 'queued',
            conclusion: null,
            name: 'macOS',
            id: 2,
          },
        ],
      })
    }

    function requireCheck(): void {
      writeFixture('rules.json', [
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: [{ context: 'check' }] },
        },
      ])
    }

    // The worker's watch stops on this reading while the poll still holds READY on the queued job.
    it('should read passing with a non-required check still queued', async () => {
      stageRuns('success')
      requireCheck()

      const record = await runVerb('checks', ['7', '--required'])

      expect(record).toMatchObject({
        state: 'passing',
        gating: 'required',
        advisory: [],
        running: ['macOS'],
      })
    })

    it('should read failing when a required check failed', async () => {
      stageRuns('failure')
      requireCheck()

      const record = await runVerb('checks', ['7', '--required'])

      expect(record).toMatchObject({ state: 'failing', gating: 'required' })
    })

    it('should read pending when a required check has no run yet', async () => {
      stageRuns('success')
      writeFixture('rules.json', [
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: [{ context: 'deploy' }] },
        },
      ])

      const record = await runVerb('checks', ['7', '--required'])

      expect(record).toMatchObject({ state: 'pending', gating: 'required' })
    })

    it('should gate on every check and say so when the rules cannot be read', async () => {
      stageRuns('success')

      const record = await runVerb('checks', ['7', '--required'])

      expect(record).toMatchObject({
        state: 'pending',
        gating: 'every',
        advisory: [],
        running: [],
      })
    })

    it('should gate on every check when the rules require nothing', async () => {
      stageRuns('success')
      writeFixture('rules.json', [])

      const record = await runVerb('checks', ['7', '--required'])

      expect(record).toMatchObject({ state: 'pending', gating: 'every' })
    })

    it('should keep the record unchanged without the flag', async () => {
      stageRuns('success')
      requireCheck()

      const record = await runVerb('checks', ['7'])

      expect(record.state).toBe('pending')
      expect(record).not.toHaveProperty('gating')
      expect(record).not.toHaveProperty('advisory')
      expect(record).not.toHaveProperty('running')
    })
  })

  it('should take the covered range from the newest marker across pages', async () => {
    const unmarked = Array.from({ length: 99 }, (_, i) => ({
      body: `note ${i}`,
      commit_id: 'f'.repeat(40),
      submitted_at: '2026-10-03T08:00:00Z',
    }))
    const pages = [
      [...unmarked, markedReview('aaaaaaa', '2026-10-03T09:00:00Z')],
      [
        markedReview('bbbbbbb', '2026-10-03T10:01:00Z'),
        {
          body: `## UI review closed\n\nall boxes\n\n<!-- review-ui: head=${tip} -->`,
          commit_id: 'f'.repeat(40),
          submitted_at: '2026-10-03T10:02:00Z',
        },
      ],
    ]
    writeFixture(
      'reviews.json',
      pages.map((page) => JSON.stringify(page)).join('\n'),
    )

    const record = await runVerb('review-state', ['7'])

    expect(record).toMatchObject({
      number: 7,
      state: 'open',
      commit: 'bbbbbbb',
      source: 'marker',
      head: tip,
      review: { reason: 'review-open', isCovered: false },
      ui: { state: 'closed', commit: tip, isBound: false, isCovered: true },
    })
  })

  it('should report timeout with the waited seconds when no pass covers the tip by the deadline', async () => {
    writeFixture('reviews.json', [
      markedReview('bbbbbbb', '2026-10-03T10:01:00Z'),
    ])

    const record = await runVerb('review-state', ['7', '--wait', '0'])

    expect(record).toMatchObject({
      reason: 'timeout',
      waitedSeconds: expect.any(Number),
      review: { isCovered: false },
    })
  })

  it('should refuse a review-state --wait that is not a whole number', async () => {
    const record = await runVerb('review-state', ['7', '--wait', 'soon'])

    expect(record.reason).toBe('bad-wait')
  })

  it('should refuse --wait beside --wait-standing, since one wait has one ending', async () => {
    const record = await runVerb('review-state', [
      '7',
      '--wait',
      '60',
      '--wait-standing',
      '60',
    ])

    expect(record.reason).toBe('bad-wait')
  })

  it('should refuse a --wait-standing that is not a whole number', async () => {
    const record = await runVerb('review-state', [
      '7',
      '--wait-standing',
      'soon',
    ])

    expect(record.reason).toBe('bad-wait')
  })

  it('should end a standing wait as timeout on an open pull request whose base never read', async () => {
    writeFixture('pull.json', pullRow({ state: 'open' }))

    const record = await runVerb('review-state', ['7', '--wait-standing', '0'])

    expect(record).toMatchObject({
      number: 7,
      reason: 'timeout',
      head: tip,
      standing: 'unknown',
      waitedSeconds: expect.any(Number),
    })
  })

  it('should end a standing wait as closed on a closed pull request', async () => {
    writeFixture('pull.json', pullRow({ state: 'closed' }))

    const record = await runVerb('review-state', ['7', '--wait-standing', '0'])

    expect(record).toMatchObject({ number: 7, reason: 'closed' })
  })

  it('should refuse rather than report a first pass when the reviews read is refused', async () => {
    writeFixture('reviews-fail', '')

    const record = await runVerb('review-state', ['7'])

    expect(record.reason).toBe('gh-failed')
  })

  describe('a spent quota', () => {
    it('should refuse rate-limited with the bucket and reset rather than gh-failed', async () => {
      spendCore()

      const record = await runVerb('head', ['7'])

      expect(record).toMatchObject({
        reason: 'rate-limited',
        bucket: 'core',
        resetAt: '2026-11-22T04:21:50.000Z',
      })
    })

    it('should refuse rate-limited on a review-state read the quota refused', async () => {
      spendCore('/reviews')

      const record = await runVerb('review-state', ['7'])

      expect(record).toMatchObject({ reason: 'rate-limited', bucket: 'core' })
    })
  })

  it('should compare a live pull request body against its files', async () => {
    const record = await runVerb('key-changes', ['7'])

    expect(record).toMatchObject({ unmet: [] })
  })

  describe('key-changes links', () => {
    const A_ANCHOR =
      'diff-072fc23b941d05af2383888f292b78e406e0e82a4a3f8ee698113dd9bcc79e5f'
    const B_ANCHOR =
      'diff-363f5941f4d8df68d4bd5a6a9fa72f57f452e7ea9880d3a622cdaae065f1b5fb'
    const FILES = 'https://github.com/acme/widgets/pull/7/files'

    async function runRaw(args: string[]) {
      return execa(process.execPath, [CLI, 'pr', 'key-changes', ...args], {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(tempDir, 'bin')}:${process.env.PATH}`,
          FAKE_DIR: tempDir,
        },
      })
    }

    it('should print the body with a changed path linked to its diff', async () => {
      const result = await runRaw(['7', '--link', '--root', repoRoot])

      expect(result.stdout).toContain(
        `- Add [\`src/a.ts\`](${FILES}#${A_ANCHOR}).`,
      )
    })

    it('should rewrite a link whose anchor opens another file', async () => {
      writeFixture(
        'pull.json',
        pullRow({
          body: `## Key changes\n\n- Add [\`src/a.ts\`](${FILES}#${B_ANCHOR}).\n`,
        }),
      )

      const result = await runRaw(['7', '--link', '--root', repoRoot])

      expect(result.stdout).toContain(`(${FILES}#${A_ANCHOR})`)
    })

    it('should report a mislinked path and exit 2', async () => {
      writeFixture(
        'pull.json',
        pullRow({
          body: `## Key changes\n\n- Add [\`src/a.ts\`](${FILES}#${B_ANCHOR}).\n`,
        }),
      )

      const result = await runRaw(['7', '--json', '--root', repoRoot])

      expect(result.exitCode).toBe(2)
      expect(JSON.parse(result.stdout)).toMatchObject({
        mislinked: [{ path: 'src/a.ts', anchor: B_ANCHOR }],
      })
    })

    it('should refuse --link beside --json', async () => {
      const result = await runRaw(['7', '--link', '--json', '--root', repoRoot])

      expect(JSON.parse(result.stdout)).toMatchObject({ reason: 'link-json' })
    })
  })

  describe('lift', () => {
    function stageClearPull(): void {
      git('push', '-q', 'origin', 'feat/x:main')
      git('fetch', '-q', 'origin')
      writeClearRows()
    }

    /** The rows GitHub serves for a draft every gate clears at `tip`. */
    function writeClearRows(): void {
      writeFixture(
        'pull.json',
        pullRow({ draft: true, state: 'open', node_id: 'PR_7' }),
      )
      writeFixture('reviews.json', [
        {
          body: `## Review closed\n\nclean\n\n<!-- review-pr: commit=${tip} read-at=2026-10-12T10:00:00Z -->`,
          commit_id: tip,
          submitted_at: '2026-10-12T10:01:00Z',
        },
      ])
      writeFixture('checks.json', {
        total_count: 1,
        check_runs: [
          {
            head_sha: tip,
            status: 'completed',
            conclusion: 'success',
            name: 'check',
            id: 1,
          },
        ],
      })
    }

    async function runLift(
      args: string[],
    ): Promise<{ record: Record<string, unknown>; exit: number }> {
      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'lift', ...args, '--json', '--root', repoRoot],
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
      return { record: JSON.parse(result.stdout), exit: result.exitCode ?? -1 }
    }

    function mutationCalls(): number {
      return readFileSync(join(tempDir, 'gh.log'), 'utf8')
        .split('\n')
        .filter((line) => line.includes('markPullRequestReadyForReview')).length
    }

    it('should lift the mark when every gate reads clear, over REST and one mutation', async () => {
      stageClearPull()

      const { record, exit } = await runLift(['7'])

      expect(record).toMatchObject({ reason: 'lifted', isLifted: true })
      expect(exit).toBe(0)
      expect(mutationCalls()).toBe(1)
    })

    describe('over a pending measurement', () => {
      const RUN = 'https://github.com/acme/widgets/actions/runs/45560474777'

      function stagePending(): void {
        stageClearPull()
        writeFixture(
          'pull.json',
          pullRow({
            draft: true,
            state: 'open',
            node_id: 'PR_7',
            body: `## Outcome\n\n| what | Result | baseline | conditions |\n| --- | --- | --- | --- |\n| scan | pending | 4 ms | [run](${RUN}) |\n`,
          }),
        )
      }

      it('should refuse a pending row read from the REST body and name its run state', async () => {
        stagePending()
        writeFixture('run.json', { status: 'in_progress', conclusion: null })

        const { record, exit } = await runLift(['7'])

        expect(record).toMatchObject({
          reason: 'measurement-pending',
          pending: [{ row: 'scan', run: RUN, state: 'in_progress' }],
        })
        expect(exit).toBe(1)
        expect(mutationCalls()).toBe(0)
      })

      it('should read a Dependabot pull request as a bot and clear it past the pending row', async () => {
        stagePending()
        writeFixture(
          'pull.json',
          pullRow({
            draft: true,
            state: 'open',
            node_id: 'PR_7',
            head: { ref: 'dependabot/bun/zod-4.1.2', sha: tip },
            user: { type: 'Bot' },
            body: `## Outcome\n\n| what | Result | baseline | conditions |\n| --- | --- | --- | --- |\n| scan | pending | 4 ms | [run](${RUN}) |\n`,
          }),
        )

        const { record } = await runLift(['7', '--check'])

        expect(record.pending).toBeUndefined()
      })

      it('should list the row without a state when the run cannot be read', async () => {
        stagePending()

        const { record } = await runLift(['7'])

        expect(record).toMatchObject({
          reason: 'measurement-pending',
          pending: [{ row: 'scan', run: RUN }],
        })
        expect(
          (record.pending as Record<string, unknown>[])[0].state,
        ).toBeUndefined()
      })
    })

    it('should report every gate under --check and call no mutation', async () => {
      stageClearPull()

      const { record, exit } = await runLift(['7', '--check'])

      expect(record).toMatchObject({ reason: 'clear', isLifted: false })
      expect(exit).toBe(0)
      expect(mutationCalls()).toBe(0)
    })

    describe('over a required set', () => {
      function stageMacRunning(): void {
        stageClearPull()
        writeFixture('rules.json', [
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: [{ context: 'check' }] },
          },
        ])
        writeFixture('checks.json', {
          total_count: 2,
          check_runs: [
            {
              head_sha: tip,
              status: 'completed',
              conclusion: 'success',
              name: 'check',
              id: 1,
            },
            {
              head_sha: tip,
              status: 'in_progress',
              conclusion: null,
              name: 'macOS',
              id: 2,
            },
          ],
        })
      }

      // The poll holds READY on this field, so the read from the check rows to the record is what it rests on.
      it('should name a non-required check still running and stay clear', async () => {
        stageMacRunning()
        writeFixture('status.json', { statuses: [] })

        const { record } = await runLift(['7', '--check'])

        expect(record).toMatchObject({ reason: 'clear', running: ['macOS'] })
      })

      it('should read a partial status list as it did before when a set is required', async () => {
        stageMacRunning()
        writeFixture('status.json', {
          total_count: 3,
          statuses: [{ context: 'vercel', state: 'success' }],
        })

        const { record } = await runLift(['7', '--check'])

        expect(record).toMatchObject({ reason: 'clear', running: ['macOS'] })
      })

      // An unread status list could hide a pending context, so the record cannot read as settled.
      it('should name the unread commit statuses as running when that read fails', async () => {
        stageMacRunning()
        writeFixture('status-fail', '')

        const { record } = await runLift(['7', '--check'])

        expect(record).toMatchObject({
          reason: 'clear',
          running: ['macOS', 'commit statuses (unread)'],
        })
      })
    })

    it('should refuse ci-failing on a failed status when the rules require nothing', async () => {
      stageClearPull()
      writeFixture('status.json', {
        total_count: 1,
        statuses: [{ context: 'vercel', state: 'failure' }],
      })

      const { record } = await runLift(['7', '--check'])

      expect(record).toMatchObject({ reason: 'ci-failing' })
    })

    describe('over a job GitHub never started', () => {
      const MESSAGE = 'The job was not started because payments have failed.'
      const failedRun = (id: number) => ({
        head_sha: tip,
        status: 'completed',
        conclusion: 'failure',
        name: 'check',
        id,
        app: { slug: 'github-actions' },
      })
      const job = (steps: unknown[], runner: number) => ({
        conclusion: 'failure',
        steps,
        runner_id: runner,
        runner_name: runner === 0 ? '' : `Actions ${runner}`,
      })

      function stageUnstarted(): void {
        stageClearPull()
        writeFixture('checks.json', {
          total_count: 1,
          check_runs: [failedRun(9)],
        })
        writeFixture('job-9.json', job([], 0))
        writeFixture('annotations.json', [{ message: MESSAGE }])
      }

      it('should refuse ci-not-started with the message GitHub gave', async () => {
        stageUnstarted()

        const { record, exit } = await runLift(['7', '--check'])

        expect(record).toMatchObject({ reason: 'ci-not-started' })
        const gates = record.gates as readonly Record<string, unknown>[]
        expect(gates.find((gate) => gate.gate === 'ci')).toMatchObject({
          failed: [{ name: 'check', conclusion: 'failure', message: MESSAGE }],
        })
        expect(exit).toBe(1)
      })

      it('should lift past it under --allow-ci-not-started', async () => {
        stageUnstarted()

        const { record, exit } = await runLift(['7', '--allow-ci-not-started'])

        expect(record).toMatchObject({
          reason: 'lifted',
          notStarted: [{ name: 'check', message: MESSAGE }],
        })
        expect(exit).toBe(0)
      })

      it.each<[string, () => void]>([
        ['the job ran', () => writeFixture('job-9.json', job([{}], 4))],
        ['the job cannot be read', () => rmSync(join(tempDir, 'job-9.json'))],
        [
          'the message cannot be read',
          () => rmSync(join(tempDir, 'annotations.json')),
        ],
        [
          'an earlier attempt ran and failed',
          () => {
            writeFixture('checks-all.json', {
              total_count: 2,
              check_runs: [failedRun(9), failedRun(4)],
            })
            writeFixture('job-4.json', job([{}], 4))
          },
        ],
        [
          'the rerun skipped a check that failed before',
          () => {
            const skipped = {
              ...failedRun(8),
              name: 'tests',
              conclusion: 'skipped',
            }
            writeFixture('checks.json', {
              total_count: 2,
              check_runs: [failedRun(9), skipped],
            })
            writeFixture('checks-all.json', {
              total_count: 3,
              check_runs: [
                failedRun(9),
                skipped,
                { ...failedRun(4), name: 'tests' },
              ],
            })
            writeFixture('job-4.json', job([{}], 4))
          },
        ],
      ])(
        'should stay ci-failing under the flag when %s',
        async (_name, stage) => {
          stageUnstarted()
          stage()

          const { record } = await runLift(['7', '--allow-ci-not-started'])

          expect(record.reason).toBe('ci-failing')
          expect(mutationCalls()).toBe(0)
        },
      )
    })

    describe('over a full run the base branch names', () => {
      const START = 'gh workflow run verify.yml --ref feat/x'

      function commitFile(path: string, text: string | undefined): void {
        mkdirSync(join(repoRoot, path, '..'), { recursive: true })
        if (text === undefined) rmSync(join(repoRoot, path))
        else writeFileSync(join(repoRoot, path), text)
        git('add', '-A')
        git('commit', '-q', '-m', path)
        tip = git('rev-parse', 'HEAD').trim()
      }

      /** Puts a config on the base, then one change on the branch past it. */
      function stageBase(
        config: string,
        change: readonly [string, string | undefined] = ['src/a.ts', 'a'],
      ): void {
        commitFile('canon/config/app.toml', config)
        git('push', '-q', 'origin', 'feat/x:main')
        commitFile(...change)
        git('push', '-q', 'origin', 'feat/x')
        git('fetch', '-q', 'origin')
        writeClearRows()
      }

      function writeRuns(...runs: Record<string, unknown>[]): void {
        writeFixture('workflow-runs.json', {
          total_count: runs.length,
          workflow_runs: runs.map((run) => ({
            id: 5,
            event: 'workflow_dispatch',
            head_sha: tip,
            status: 'completed',
            conclusion: 'success',
            run_attempt: 1,
            html_url: 'https://github.com/acme/widgets/actions/runs/5',
            ...run,
          })),
        })
      }

      const TABLE = '[full-run]\nworkflow = "verify.yml"\n'
      const NARROWED = `${TABLE}paths = ["src/**"]\n`

      function workflowReads(): string[] {
        return readFileSync(join(tempDir, 'gh.log'), 'utf8')
          .split('\n')
          .filter((line) => line.includes('/actions/workflows/'))
      }

      it('should refuse a head with no run and print the command that starts one', async () => {
        stageBase(TABLE)
        writeRuns()

        const { record, exit } = await runLift(['7'])

        expect(record).toMatchObject({
          reason: 'full-run-missing',
          next: START,
        })
        expect(exit).toBe(1)
        expect(mutationCalls()).toBe(0)
      })

      it('should lift once a run passed at the head, naming that it took a rerun', async () => {
        stageBase(TABLE)
        writeRuns({ run_attempt: 2 })

        const { record } = await runLift(['7'])

        expect(record).toMatchObject({
          reason: 'lifted',
          rerun: 'https://github.com/acme/widgets/actions/runs/5',
        })
        expect(workflowReads()[0]).toContain(
          `/actions/workflows/verify.yml/runs?event=workflow_dispatch&head_sha=${tip}`,
        )
      })

      it('should still owe the run on a branch that deletes the table', async () => {
        stageBase(TABLE, ['canon/config/app.toml', undefined])
        writeRuns()

        const { record } = await runLift(['7', '--check'])

        expect(record.reason).toBe('full-run-missing')
      })

      it.each<[string, string, string]>([
        ['the base holds no table', '[drive]\n', 'src/a.ts'],
        ['the change is outside the paths', NARROWED, 'docs/a.md'],
      ])(
        'should ask GitHub for no run when %s',
        async (_name, config, path) => {
          stageBase(config, [path, 'a'])

          const { record } = await runLift(['7', '--check'])

          expect(record.reason).toBe('clear')
          expect(workflowReads()).toEqual([])
        },
      )

      it('should owe the run when a change sits under a path', async () => {
        stageBase(NARROWED)
        writeRuns()

        const { record } = await runLift(['7', '--check'])

        expect(record.reason).toBe('full-run-missing')
      })

      it('should refuse gh-failed when GitHub does not answer the runs read', async () => {
        stageBase(TABLE)

        const { record, exit } = await runLift(['7'])

        expect(record.reason).toBe('gh-failed')
        expect(exit).toBe(1)
        expect(mutationCalls()).toBe(0)
      })

      it.each<[string, string, string]>([
        [
          'the table names no workflow',
          '[full-run]\npaths = ["src/**"]\n',
          'full-run.workflow',
        ],
        ['the config does not parse', '[full-run\n', 'is not valid TOML'],
        ['GitHub has no such workflow', TABLE, 'verify.yml'],
      ])(
        'should refuse full-run-misconfigured with the cause when %s',
        async (_name, config, cause) => {
          stageBase(config)
          writeFixture('workflow-404', '')

          const { record, exit } = await runLift(['7'])

          expect(record).toMatchObject({
            reason: 'full-run-misconfigured',
            message: expect.stringContaining(cause),
          })
          expect(exit).toBe(1)
          expect(mutationCalls()).toBe(0)
        },
      )
    })

    it('should refuse ci-pending on a partial status list when the rules require nothing', async () => {
      stageClearPull()
      writeFixture('status.json', {
        total_count: 3,
        statuses: [{ context: 'vercel', state: 'success' }],
      })

      const { record } = await runLift(['7', '--check'])

      expect(record).toMatchObject({ reason: 'ci-pending' })
    })

    it('should read the same failing state off the checks verb over that head', async () => {
      stageClearPull()
      writeFixture('status.json', {
        total_count: 1,
        statuses: [{ context: 'vercel', state: 'failure' }],
      })

      const record = await runVerb('checks', ['7'])

      expect(record).toMatchObject({ state: 'failing', statuses: 1 })
    })

    it('should read the posted reel skip off the evidence check into the gate', async () => {
      stageClearPull()
      writeFixture('comments.json', [
        {
          id: 1,
          body: markedCommentBody().replace(
            '## What to look at',
            '**No reel:** not-filmed: hand-written\n\n## What to look at',
          ),
        },
      ])

      const { record } = await runLift(['7', '--check'])

      const gates = record.gates as readonly Record<string, unknown>[]
      expect(gates.find((gate) => gate.gate === 'evidence')).toMatchObject({
        isOk: false,
        reason: 'reel-unsettled',
        reelSkip: 'not-filmed: hand-written',
      })
    })

    it('should refuse gh-failed on a blocked mutation rather than reporting a lift', async () => {
      stageClearPull()
      writeFixture('mutation-fail', '')

      const { record, exit } = await runLift(['7'])

      expect(record).toMatchObject({ reason: 'gh-failed', isLifted: false })
      expect(exit).toBe(1)
    })

    it('should refuse rate-limited when the quota refuses the check runs read', async () => {
      stageClearPull()
      spendCore('/check-runs')

      const { record, exit } = await runLift(['7', '--check'])

      expect(record).toMatchObject({
        reason: 'rate-limited',
        bucket: 'core',
        isLifted: false,
      })
      expect(exit).toBe(1)
    })

    it('should refuse an open review and call no mutation', async () => {
      stageClearPull()
      writeFixture('reviews.json', [
        {
          body: `## Review\n\n1 finding\n\n<!-- review-pr: commit=${tip} read-at=2026-10-12T10:00:00Z -->`,
          commit_id: tip,
          submitted_at: '2026-10-12T10:01:00Z',
        },
      ])

      const { record, exit } = await runLift(['7'])

      expect(record).toMatchObject({ reason: 'review-open' })
      expect(exit).toBe(1)
      expect(mutationCalls()).toBe(0)
    })

    it('should refuse a --wait that is not a whole number', async () => {
      stageClearPull()

      const { record } = await runLift(['7', '--wait', 'soon'])

      expect(record.reason).toBe('bad-wait')
    })

    it('should report a tip run queued with no job as ci-stalled with its id', async () => {
      stageClearPull()
      writeFixture('checks.json', { total_count: 0, check_runs: [] })
      writeFixture('runs.json', {
        total_count: 1,
        workflow_runs: [
          {
            id: 43095326656,
            workflow_id: 7,
            name: 'Verify',
            event: 'pull_request',
            status: 'queued',
            head_sha: tip,
            created_at: '2026-11-11T20:19:24Z',
          },
        ],
      })
      writeFixture('jobs.json', { total_count: 0, jobs: [] })

      const { record, exit } = await runLift(['7', '--check'])

      expect(record).toMatchObject({
        reason: 'ci-stalled',
        stalled: [{ id: 43095326656, workflow: 'Verify' }],
      })
      expect(exit).toBe(1)
    })
  })

  describe('merge', () => {
    function stageReadyPull(): void {
      git('push', '-q', 'origin', 'feat/x:main')
      git('fetch', '-q', 'origin')
      writeFixture(
        'pull.json',
        pullRow({
          draft: false,
          state: 'open',
          node_id: 'PR_7',
          title: 'feat(pr): add a merge verb',
          body: '## Summary\n\n- Merge one pull request\n\n## Key changes\n\n- Add `src/a.ts`\n\n## Testing\n\n- [x] check\n',
        }),
      )
      writeFixture('checks.json', {
        total_count: 1,
        check_runs: [
          {
            head_sha: tip,
            status: 'completed',
            conclusion: 'success',
            name: 'check',
            id: 1,
          },
        ],
      })
    }

    async function runMerge(
      args: string[],
      root = repoRoot,
    ): Promise<{
      record: Record<string, unknown>
      exit: number
      stderr: string
    }> {
      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'merge', ...args, '--json', '--root', root],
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
      return {
        record: JSON.parse(result.stdout),
        exit: result.exitCode ?? -1,
        stderr: String(result.stderr),
      }
    }

    /** The human run, whose refusal line --json keeps quiet. */
    async function runMergeHuman(args: string[]): Promise<string> {
      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'merge', ...args, '--root', repoRoot],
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
      return String(result.stderr)
    }

    /** The log from the merge call on, since its multiline message spans lines. */
    function mergeCall(): string | undefined {
      const log = readFileSync(join(tempDir, 'gh.log'), 'utf8')
      const at = log.indexOf('-X PUT repos/{owner}/{repo}/pulls/7/merge')
      return at === -1 ? undefined : log.slice(at)
    }

    it('should refuse rate-limited when the quota refuses the check runs read', async () => {
      stageReadyPull()
      spendCore('/check-runs')

      const { record, exit } = await runMerge(['7'])

      expect(record).toMatchObject({ reason: 'rate-limited', bucket: 'core' })
      expect(exit).toBe(1)
    })

    it('should refuse rate-limited when the quota refuses the merge call itself', async () => {
      stageReadyPull()
      spendCore('/pulls/7/merge')

      const { record } = await runMerge(['7'])

      expect(record).toMatchObject({ reason: 'rate-limited', bucket: 'core' })
    })

    it('should squash-merge over REST pinned to the head it read', async () => {
      stageReadyPull()

      const { record, exit } = await runMerge(['7'])

      expect(record).toMatchObject({
        reason: 'merged',
        number: 7,
        title: 'feat(pr): add a merge verb (#7)',
        description:
          '## Summary\n\n- Merge one pull request\n\n## Key changes\n\n- Add `src/a.ts`',
        sha: 'c0ffee0000000000000000000000000000000000',
      })
      expect(exit).toBe(0)
      const call = mergeCall()
      expect(call).toContain(`sha=${tip}`)
      expect(call).toContain('merge_method=squash')
      expect(call).toContain('commit_title=feat(pr): add a merge verb (#7)')
    })

    it('should refuse a held pull request and name the command that takes the hold off', async () => {
      stageReadyPull()
      const ready = JSON.parse(readFileSync(join(tempDir, 'pull.json'), 'utf8'))
      writeFixture('pull.json', { ...ready, labels: [{ name: 'hold' }] })

      const { record, exit } = await runMerge(['7'])
      const human = await runMergeHuman(['7'])

      expect(record).toMatchObject({ reason: 'held', number: 7 })
      expect(exit).toBe(1)
      expect(human).toContain('canon pr hold 7 --off')
      expect(mergeCall()).toBeUndefined()
    })

    it('should ask GitHub again and refuse a hold placed while the checks were read', async () => {
      stageReadyPull()
      const ready = JSON.parse(readFileSync(join(tempDir, 'pull.json'), 'utf8'))
      writeFixture('pull-later.json', { ...ready, labels: [{ name: 'hold' }] })

      const { record } = await runMerge(['7'])

      expect(record).toMatchObject({ reason: 'held', number: 7 })
      expect(mergeCall()).toBeUndefined()
    })

    it('should print the commit message on stderr under --json', async () => {
      stageReadyPull()

      const { stderr } = await runMerge(['7'])

      expect(stderr).toContain(
        'feat(pr): add a merge verb (#7)\n\n## Summary\n\n- Merge one pull request',
      )
    })

    describe('the board', () => {
      const TASK = 'v1.0-merge-verb'

      function seedBoard(): void {
        const dir = join(repoRoot, '.canon', 'tasks')
        mkdirSync(dir, { recursive: true })
        writeFileSync(
          join(dir, `${TASK}.md`),
          '# v1.0: A merge verb\n\nPull request: #7\n\n## Outcomes\n\n- [x] Outcome: it merges\n',
        )
      }

      it('should name the finished task and its archive command when the pull was skipped', async () => {
        stageReadyPull()
        seedBoard()

        const { record, exit } = await runMerge(['7'])

        expect(record).toMatchObject({
          reason: 'merged',
          pull: { outcome: 'skipped', reason: 'off-trunk' },
          board: {
            state: 'ready',
            tasks: [TASK],
            next: expect.stringContaining(
              'canon tasks archive --pull-request 7',
            ),
          },
        })
        expect(exit).toBe(0)
      })

      it('should find the main board when --root names a linked worktree', async () => {
        stageReadyPull()
        seedBoard()
        const linked = join(tempDir, 'linked')
        git('worktree', 'add', '-q', '-b', 'side', linked)

        const { record } = await runMerge(['7'], linked)

        expect(record).toMatchObject({
          pull: { outcome: 'skipped', reason: 'linked-worktree' },
          board: { state: 'ready', tasks: [TASK] },
        })
      })

      it('should print the task and the command under the pull line', async () => {
        stageReadyPull()
        seedBoard()

        const stderr = await runMergeHuman(['7'])

        expect(stderr).toMatch(
          /main worktree skipped: off-trunk[\s\S]*board ready: v1\.0-merge-verb[\s\S]*canon tasks archive --pull-request 7/,
        )
      })

      it('should merge with no-board in a repository without one', async () => {
        stageReadyPull()

        const { record, exit } = await runMerge(['7'])

        expect(record).toMatchObject({
          reason: 'merged',
          board: { state: 'no-board' },
        })
        expect(exit).toBe(0)
      })
    })

    it('should call no merge under --dry-run and exit 0', async () => {
      stageReadyPull()

      const { record, exit } = await runMerge(['7', '--dry-run'])

      expect(record).toMatchObject({
        reason: 'dry-run',
        title: 'feat(pr): add a merge verb (#7)',
      })
      expect(exit).toBe(0)
      expect(mergeCall()).toBeUndefined()
    })

    it('should print the message on stdout and still exit 1 on a dry run over a draft', async () => {
      stageReadyPull()
      writeFixture(
        'pull.json',
        pullRow({
          draft: true,
          state: 'open',
          title: 'feat(pr): add a merge verb',
          body: '## Summary\n\n- One\n\n## Key changes\n\n- Two\n',
        }),
      )

      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'merge', '7', '--dry-run', '--root', repoRoot],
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

      expect(result.stdout).toBe(
        'feat(pr): add a merge verb (#7)\n\n## Summary\n\n- One\n\n## Key changes\n\n- Two',
      )
      expect(result.exitCode).toBe(1)
    })

    it('should refuse head-moved when the merge answers 409', async () => {
      stageReadyPull()
      writeFixture('merge-409', '')

      const { record, exit } = await runMerge(['7'])

      expect(record).toMatchObject({
        reason: 'head-moved',
        failure: {
          step: 'merge',
          status: 409,
          message: 'Head branch was modified. Review and try the merge again.',
        },
      })
      expect(record.sha).toBeUndefined()
      expect(exit).toBe(1)
    })

    it('should refuse not-mergeable on a 405 with the message GitHub gave', async () => {
      stageReadyPull()
      writeFixture(
        'merge-stderr',
        'gh: Required status check "check" is expected. (HTTP 405)\n',
      )

      const { record } = await runMerge(['7'])

      expect(record).toMatchObject({
        reason: 'not-mergeable',
        failure: {
          step: 'merge',
          status: 405,
          message: 'Required status check "check" is expected.',
        },
      })
    })

    it('should refuse not-mergeable on a multi-line ruleset 405 with no landed warning', async () => {
      stageReadyPull()
      writeFixture(
        'merge-stderr',
        'gh: Repository rule violations found\n\nNew changes require approval from someone other than the last pusher. (HTTP 405)\n',
      )

      const { record } = await runMerge(['7'])
      const stderr = await runMergeHuman(['7'])

      expect(record).toMatchObject({
        reason: 'not-mergeable',
        failure: { step: 'merge', status: 405 },
      })
      expect(stderr).toContain('New changes require approval')
      expect(stderr).not.toContain('may have landed')
    })

    it('should refuse gh-failed on a bare 502 and say the merge may have landed', async () => {
      stageReadyPull()
      writeFixture('merge-stderr', 'gh: HTTP 502\n')

      const { record } = await runMerge(['7'])
      const stderr = await runMergeHuman(['7'])

      expect(record).toMatchObject({
        reason: 'gh-failed',
        failure: { step: 'merge', status: 502 },
      })
      expect(stderr).toContain('merge call answered HTTP 502')
      expect(stderr).toContain('may have landed')
    })

    /** Forks the branch and a sibling on one file, so the base moved under a green head. */
    function stageStalePull(body: string, headRef = 'feat/x'): void {
      writeFileSync(join(repoRoot, 'c.txt'), '1\n2\n3\n4\n5\n')
      git('add', 'c.txt')
      git('commit', '-q', '-m', 'fork')
      git('push', '-q', 'origin', 'feat/x:main')
      git('checkout', '-q', '-b', 'sibling')
      writeFileSync(join(repoRoot, 'c.txt'), '1\n2\n3\n4\nfive\n')
      git('commit', '-q', '-am', 'sibling')
      git('push', '-q', 'origin', 'sibling:main')
      git('checkout', '-q', 'feat/x')
      writeFileSync(join(repoRoot, 'c.txt'), 'one\n2\n3\n4\n5\n')
      git('commit', '-q', '-am', 'branch')
      tip = git('rev-parse', 'HEAD').trim()
      writeFixture(
        'pull.json',
        pullRow({
          draft: false,
          state: 'open',
          title: 'feat(pr): add a merge verb',
          head: { ref: headRef, sha: tip },
          body,
        }),
      )
      writeFixture('checks.json', {
        total_count: 1,
        check_runs: [
          {
            head_sha: tip,
            status: 'completed',
            conclusion: 'success',
            name: 'check',
            id: 1,
          },
        ],
      })
    }

    it('should refuse standing-stale naming the file a sibling merged into, and call no merge', async () => {
      stageStalePull(
        '## Summary\n\n- Merge one pull request\n\n## Key changes\n\n- Add `src/a.ts`\n',
      )

      const { record, exit } = await runMerge(['7'])

      expect(record).toMatchObject({
        reason: 'standing-stale',
        moved: ['c.txt'],
      })
      expect(exit).toBe(1)
      expect(mergeCall()).toBeUndefined()
    })

    it('should name gh pr update-branch on a stale release-please pull request', async () => {
      stageStalePull(
        [
          ':robot: I have created a release *beep* *boop*',
          '---',
          '',
          '## [1.0.0](https://example.test/compare/v0.9.0...v1.0.0) (2026-10-24)',
          '',
          '### Features',
          '',
          '* add a thing',
          '',
          '---',
          'This PR was generated with [Release Please](https://example.test).',
        ].join('\n'),
        'release-please--branches--main--components--canon',
      )

      const { record } = await runMerge(['7'])
      const stderr = await runMergeHuman(['7'])

      expect(record).toMatchObject({
        reason: 'standing-stale',
        bot: 'release-please',
      })
      expect(stderr).toContain('gh pr update-branch 7')
      expect(mergeCall()).toBeUndefined()
    })

    describe('--when-ready', () => {
      /** A pull request the lift reads as ready, its code review closed at the tip. */
      function stageLiftedPull(): void {
        stageReadyPull()
        writeFixture('reviews.json', [
          {
            body: `## Review closed\n\nclean\n\n<!-- review-pr: commit=${tip} read-at=2026-10-12T10:00:00Z -->`,
            commit_id: tip,
            submitted_at: '2026-10-12T10:01:00Z',
          },
        ])
      }

      const releasePull = (number: number) => ({
        number,
        title: 'chore(main): release 1.1.0',
        body: ':robot: I have created a release *beep* *boop*\n\n* a change (#7)',
        head: { ref: `release-please--branches--main--${number}` },
        merged_at: null,
      })

      it('should merge a ready row through its own calls and name the release left open', async () => {
        stageLiftedPull()
        writeFixture('releases.json', [releasePull(50)])

        const { record, exit, stderr } = await runMerge([
          '7',
          '--when-ready',
          '--wait',
          '0',
        ])

        expect(record).toMatchObject({
          reason: 'merged',
          isOk: true,
          stage: 'rows',
          rows: [
            {
              name: '7',
              state: 'merged',
              sha: 'c0ffee0000000000000000000000000000000000',
            },
          ],
          release: { reason: 'not-asked', open: [50] },
        })
        expect(exit).toBe(0)
        expect(stderr).toContain('Commit message for #7')
      })

      it('should merge nothing under an open review and say why the row is left', async () => {
        stageReadyPull()

        const { record, exit } = await runMerge([
          '7',
          '--when-ready',
          '--wait',
          '0',
        ])

        expect(record).toMatchObject({
          reason: 'timeout',
          isOk: false,
          rows: [{ state: 'left', reason: 'review-missing' }],
        })
        expect(exit).toBe(1)
        expect(mergeCall()).toBeUndefined()
      })

      describe('over a board a stopped run left', () => {
        const ROW = '| [v1.0-left](v1.0-left.md) | |\n'
        const board = (...parts: string[]) =>
          join(repoRoot, '.canon', 'tasks', ...parts)

        /** Pull request 7 merged already, with its task live or archived and its row still there. */
        function stageLeftover(folder: string): void {
          stageLiftedPull()
          const merged = JSON.parse(
            readFileSync(join(tempDir, 'pull.json'), 'utf8'),
          )
          writeFixture('pull.json', {
            ...merged,
            state: 'closed',
            merged_at: '2026-10-01T00:00:00Z',
          })
          mkdirSync(board(folder), { recursive: true })
          writeFileSync(
            board(folder, 'v1.0-left.md'),
            '# v1.0: Left\n\nPull request: #7\n\n## Outcomes\n\n- [x] Outcome: it merges\n',
          )
          writeFileSync(board('priority.md'), ROW)
        }

        it.each(['', 'archive'])(
          'should clear the row of a merged pull request whose task sits in tasks/%s',
          async (folder) => {
            stageLeftover(folder)

            const { stderr } = await runMerge(['7', '--when-ready'])

            expect(stderr).toContain('Cleared v1.0-left off the board')
            expect(readFileSync(board('priority.md'), 'utf8')).not.toContain(
              'v1.0-left',
            )
            expect(existsSync(board('archive', 'v1.0-left.md'))).toBe(true)
          },
        )

        it('should leave the board alone under --no-pull', async () => {
          stageLeftover('archive')

          await runMerge(['7', '--when-ready', '--no-pull'])

          expect(readFileSync(board('priority.md'), 'utf8')).toBe(ROW)
        })
      })

      it('should merge no release while several are open', async () => {
        stageLiftedPull()
        writeFixture('releases.json', [releasePull(50), releasePull(51)])

        const { record, exit } = await runMerge([
          '7',
          '--when-ready',
          '--release',
        ])

        expect(record).toMatchObject({
          reason: 'several-releases',
          stage: 'release',
          rows: [{ state: 'merged' }],
          release: { open: [50, 51] },
        })
        expect(exit).toBe(1)
      })

      it('should merge nothing under --release when a branch matches a shipped merge', async () => {
        stageLiftedPull()
        writeFixture('listing.json', [
          pullRow({
            number: 3,
            state: 'closed',
            merged_at: '2026-10-01T00:00:00Z',
          }),
        ])
        writeFixture('releases.json', [
          {
            ...releasePull(30),
            merged_at: '2026-10-02T00:00:00Z',
            merge_commit_sha: 'shipped',
          },
        ])

        const { record, exit } = await runMerge([
          '7',
          'feat/reused',
          '--when-ready',
          '--release',
        ])

        expect(record).toMatchObject({
          reason: 'already-released',
          isOk: false,
          rows: [{ name: 'feat/reused', number: 3 }],
        })
        expect(exit).toBe(1)
        expect(mergeCall()).toBeUndefined()
      })

      it('should merge nothing when one number names no pull request', async () => {
        stageLiftedPull()

        const { record } = await runMerge(['7', '404', '--when-ready'])

        expect(record).toMatchObject({ reason: 'no-pull', isOk: false })
        expect(mergeCall()).toBeUndefined()
      })
    })
  })
})
