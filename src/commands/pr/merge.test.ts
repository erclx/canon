import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'
import { failureLines, ghAnswer, refusalText } from '@/commands/pr/merge'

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
