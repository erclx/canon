import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'
import {
  lastRecord,
  pickBranchPull,
  pluginRows,
  waveInputProblem,
} from '@/commands/pr/merge-wave'
import { rowMessage } from '@/commands/pr/wave-text'
import {
  failureLines,
  ghAnswer,
  messageText,
  refusalText,
} from '@/commands/pr/merge'

describe('refusalText for standing-stale', () => {
  it('should name gh pr update-branch for a release-please pull request', () => {
    const text = refusalText({
      reason: 'standing-stale',
      number: 3512,
      bot: 'release-please',
    })

    expect(text).toContain('gh pr update-branch 3512')
    expect(text).toContain('release tool will not refresh')
  })

  it('should keep the general hint for a Dependabot pull request', () => {
    const text = refusalText({
      reason: 'standing-stale',
      number: 40,
      bot: 'dependabot',
    })

    expect(text).toContain('Update the branch and wait for CI')
    expect(text).not.toContain('gh pr update-branch')
  })

  it('should keep the general hint for an ordinary pull request', () => {
    const text = refusalText({
      reason: 'standing-stale',
      number: 41,
    })

    expect(text).toContain('Update the branch and wait for CI')
    expect(text).not.toContain('gh pr update-branch')
  })
})

describe('messageText', () => {
  it('should print the title over the description on a refused draft', () => {
    const record = {
      reason: 'pull-draft',
      title: 'feat: x (#7)',
      description: 'body',
    }

    expect(messageText(record)).toBe('feat: x (#7)\n\nbody\n')
  })

  it('should print nothing when the body composed to no message', () => {
    expect(messageText({ title: 'feat: x (#7)' })).toBeUndefined()
  })
})

describe('ghAnswer', () => {
  it('should read the status and message off the spelling gh prints for a JSON error', () => {
    expect(ghAnswer('gh: Bad gateway (HTTP 502)\n')).toEqual({
      status: 502,
      message: 'Bad gateway',
    })
  })

  it('should read the status off the bare spelling gh prints for any other body, with no message', () => {
    expect(ghAnswer('gh: HTTP 502\n')).toEqual({ status: 502 })
  })

  it('should keep the first line alone when gh adds a scope hint under the error', () => {
    const stderr = [
      'gh: Resource not accessible by integration (HTTP 403)',
      "This API operation needs the 'repo' scope. To request it, run:  gh auth refresh -h github.com -s repo",
    ].join('\n')

    expect(ghAnswer(stderr)).toEqual({
      status: 403,
      message: 'Resource not accessible by integration',
    })
  })

  it('should read the status off the last line of a multi-line ruleset refusal and keep the whole message', () => {
    const stderr = [
      'gh: Repository rule violations found',
      '',
      'New changes require approval from someone other than the last pusher. (HTTP 405)',
    ].join('\n')

    expect(ghAnswer(stderr)).toEqual({
      status: 405,
      message:
        'Repository rule violations found New changes require approval from someone other than the last pusher.',
    })
  })

  it('should drop the hint lines after a multi-line message', () => {
    const stderr = [
      'gh: Repository rule violations found',
      'Required status check "check" is expected. (HTTP 405)',
      'This API operation needs the "repo" scope.',
    ].join('\n')

    expect(ghAnswer(stderr)).toEqual({
      status: 405,
      message:
        'Repository rule violations found Required status check "check" is expected.',
    })
  })

  it('should keep a message with no status when gh names none', () => {
    expect(ghAnswer('error connecting to api.github.com\n')).toEqual({
      message: 'error connecting to api.github.com',
    })
  })

  it('should answer nothing for an empty stderr', () => {
    expect(ghAnswer('')).toEqual({})
  })
})

describe('failureLines', () => {
  it('should name the step, the status, and the message', () => {
    expect(
      failureLines({
        reason: 'not-mergeable',
        failure: {
          step: 'merge',
          status: 405,
          message: 'Required status check "check" is expected.',
        },
      }),
    ).toEqual([
      'merge call answered HTTP 405: Required status check "check" is expected.',
    ])
  })

  it('should warn that the merge may have landed when the write got no clear answer', () => {
    const lines = failureLines({
      reason: 'gh-failed',
      failure: { step: 'merge', message: 'No answer came within 30 seconds' },
    })

    expect(lines[0]).toBe('merge call: No answer came within 30 seconds')
    expect(lines[1]).toContain('may have landed')
    expect(lines[1]).toContain('before trying again')
  })

  it('should warn on a server error from the write, since it may have landed behind it', () => {
    const lines = failureLines({
      reason: 'gh-failed',
      failure: { step: 'merge', status: 502 },
    })

    expect(lines).toEqual([
      'merge call answered HTTP 502',
      expect.stringContaining('may have landed'),
    ])
  })

  it('should give no landed warning on a failed read', () => {
    expect(
      failureLines({ reason: 'gh-failed', failure: { step: 'checks' } }),
    ).toEqual(['checks call got no answer it could read'])
  })

  it('should add no line under a rate limit, whose own message stands', () => {
    expect(
      failureLines({
        reason: 'rate-limited',
        failure: { step: 'merge', status: 403 },
      }),
    ).toEqual([])
  })

  it('should add no line to a refusal no call made', () => {
    expect(failureLines({ reason: 'pull-draft' })).toEqual([])
  })
})

describe("pr merge in canon's own checkout", () => {
  let temp: string
  let main: string

  const git = (...args: string[]): void => {
    execaSync('git', ['-C', main, ...args], {
      env: {
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@t',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@t',
      },
    })
  }

  beforeEach(async () => {
    temp = realpathSync(await mkdtemp(join(tmpdir(), 'canon-merge-main-')))
    main = join(temp, 'main')
    const origin = join(temp, 'origin.git')
    execaSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
    execaSync('git', ['init', '-q', '-b', 'main', main])
    mkdirSync(join(main, 'src'))
    writeFileSync(join(main, 'package.json'), '{"name":"@erclx/canon"}\n')
    writeFileSync(
      join(main, 'src', 'cli.ts'),
      'console.log(JSON.stringify({ ranMain: process.argv.slice(2) }))\nprocess.exit(4)\n',
    )
    git('remote', 'add', 'origin', origin)
    git('add', '.')
    git('commit', '-q', '-m', 'init')
    git('push', '-q', 'origin', 'main')
  })

  afterEach(() => rm(temp, { recursive: true, force: true }))

  const run = () =>
    execa(process.execPath, [CLI, 'pr', 'merge', '7', '--json'], {
      cwd: main,
      reject: false,
      timeout: RUN_TIMEOUT_MS,
    })

  it("should run main's CLI with the same arguments and answer its exit code", async () => {
    const result = await run()

    expect(JSON.parse(result.stdout)).toEqual({
      ranMain: ['pr', 'merge', '7', '--json'],
    })
    expect(result.exitCode).toBe(4)
  })

  it('should refuse checkout-behind over edited code and run nothing', async () => {
    writeFileSync(join(main, 'src', 'cli.ts'), 'edited\n')

    const result = await run()

    expect(JSON.parse(result.stdout)).toMatchObject({
      reason: 'checkout-behind',
      files: ['src/cli.ts'],
    })
    expect(result.exitCode).toBe(1)
  })
})

describe('waveInputProblem', () => {
  it.each([
    [[], {}],
    [['7'], {}],
    [['7'], { dryRun: true }],
    [['7'], { allowCiNotStarted: true }],
    [['7', 'feat/next-row'], { whenReady: true }],
    [['7'], { whenReady: true, release: true, wait: '0' }],
  ])('should accept %j with %j', (pulls, opts) => {
    expect(waveInputProblem(pulls, opts)).toBeUndefined()
  })

  it.each([
    ['several pulls without the wait', ['7', '8'], {}, '--when-ready'],
    ['a release without the wait', ['7'], { release: true }, '--when-ready'],
    ['a limit without the wait', ['7'], { wait: '5' }, '--when-ready'],
    ['no pull named', [], { whenReady: true }, 'by number or branch'],
    ['a dry run', ['7'], { whenReady: true, dryRun: true }, '--dry-run'],
    [
      'a way past CI',
      ['7'],
      { whenReady: true, allowCiNotStarted: true },
      '--allow-ci-not-started',
    ],
    ['a limit in words', ['7'], { whenReady: true, wait: '2h' }, '--wait'],
    ['a # form', ['#7'], { whenReady: true }, '#7'],
    ['zero', ['0'], { whenReady: true }, '"0"'],
  ])('should refuse %s', (_name, pulls, opts, named) => {
    expect(waveInputProblem(pulls, opts)).toContain(named)
  })

  it('should refuse several pulls before anything is read', async () => {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'merge', '7', '8', '--json'],
      { cwd: tmpdir(), reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(JSON.parse(result.stdout)).toMatchObject({ reason: 'bad-input' })
    expect(result.exitCode).toBe(1)
  })
})

describe('pickBranchPull', () => {
  const old = {
    number: 3,
    state: 'closed',
    merged_at: '2026-10-01T00:00:00Z',
    merge_commit_sha: 'old',
  }
  const recent = { ...old, number: 5, merged_at: '2026-12-01T00:00:00Z' }

  it('should take the open pull request over a merged one, without its test merge', () => {
    const open = { number: 9, state: 'open', merge_commit_sha: 'test-merge' }

    expect(pickBranchPull([old, open])).toEqual({
      kind: 'read',
      pull: { number: 9, title: '', state: 'open' },
    })
  })

  it('should take the newest merge of a reused branch, with its date', () => {
    expect(pickBranchPull([old, recent])).toMatchObject({
      pull: {
        number: 5,
        state: 'merged',
        mergedAt: '2026-12-01T00:00:00Z',
        sha: 'old',
      },
    })
  })

  it('should read the hold off an open pull request', () => {
    const open = { number: 9, state: 'open', labels: [{ name: 'hold' }] }

    expect(pickBranchPull([open])).toMatchObject({ pull: { isHeld: true } })
  })

  it('should read a branch closed without a merge as closed', () => {
    expect(
      pickBranchPull([{ number: 4, state: 'closed', merged_at: null }]),
    ).toMatchObject({ pull: { state: 'closed' } })
  })

  it('should answer absent for no pull request and ambiguous for two open', () => {
    const open = { number: 1, state: 'open' }

    expect(pickBranchPull([])).toEqual({ kind: 'absent' })
    expect(pickBranchPull([open, { ...open, number: 2 }])).toEqual({
      kind: 'ambiguous',
    })
  })
})

describe('lastRecord', () => {
  it('should read the record under a line a hook printed', () => {
    expect(lastRecord('noise\n{"reason":"merged"}\n')).toEqual({
      reason: 'merged',
    })
  })

  it.each(['', 'killed', '[1]', 'null'])(
    'should answer nothing for %j',
    (stdout) => {
      expect(lastRecord(stdout)).toBeUndefined()
    },
  )
})

describe('pluginRows', () => {
  it('should read the plugin and its siblings against the release', () => {
    const rows = pluginRows(
      {
        id: 'canon@canon',
        after: '5.1.0',
        message: 'ok',
        siblings: [{ id: 'canon-media@canon', state: 'failed', message: 'no' }],
      },
      '5.1.0',
    )

    expect(rows).toEqual([
      { id: 'canon@canon', after: '5.1.0', isCurrent: true, message: 'ok' },
      { id: 'canon-media@canon', isCurrent: false, message: 'no' },
    ])
  })

  it('should owe nothing on a machine without the plugin', () => {
    expect(pluginRows({ reason: 'no-plugin' }, '5.1.0')).toEqual([])
  })

  it('should read an update that gave no record as not upgraded', () => {
    expect(pluginRows(undefined, '5.1.0')).toMatchObject([{ isCurrent: false }])
  })
})

describe('rowMessage', () => {
  it('should tell a canceled check from a failed one', () => {
    const message = rowMessage(
      {
        name: '7',
        state: 'left',
        reason: 'ci-failing',
        failed: [
          { name: 'tests', conclusion: 'cancelled' },
          { name: 'lint', conclusion: 'failure' },
        ],
      },
      () => undefined,
    )

    expect(message).toMatch(/Failed: lint\..*Canceled.*rerun: tests\./)
  })

  it('should say what GitHub gave as the reason on checks it never started', () => {
    const message = rowMessage(
      {
        name: '7',
        state: 'left',
        reason: 'ci-not-started',
        failed: [
          { name: 'tests', conclusion: 'failure', message: 'Payments failed.' },
          { name: 'lint', conclusion: 'failure', message: 'Payments failed.' },
        ],
      },
      () => undefined,
    )

    expect(message).toBe(
      'GitHub never started: tests, lint. It said: Payments failed.',
    )
  })

  it('should end on the command that starts a full run nobody made', () => {
    const next = 'gh workflow run verify.yml --ref feat/x'

    expect(
      rowMessage(
        { name: '7', state: 'left', reason: 'full-run-missing', next },
        () => undefined,
      ),
    ).toMatch(new RegExp(`Run \`${next}\`\\.$`))
  })

  it('should name the command that takes the hold off a held row', () => {
    const held = {
      name: 'feat/x',
      number: 7,
      state: 'left',
      reason: 'held',
    } as const

    expect(rowMessage(held, () => 'Run `canon pr hold <number> --off`')).toBe(
      'Run `canon pr hold 7 --off`',
    )
  })

  it('should name a reason it does not know rather than hiding it', () => {
    expect(
      rowMessage(
        { name: '7', state: 'left', reason: 'from-later' },
        () => undefined,
      ),
    ).toContain('from-later')
  })
})
