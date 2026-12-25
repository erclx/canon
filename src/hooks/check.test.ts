import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Check, type CheckAnswer, runCheck } from '@/hooks/check'
import { stampPaths } from '@/sync/stamp'

const CLI = join(import.meta.dirname, '../cli.ts')

let project: string

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'hooks-check-'))
})

afterEach(() => {
  rmSync(project, { force: true, recursive: true })
})

const answering =
  (answer: CheckAnswer): Check =>
  () =>
    Promise.resolve(answer)

const runAnswer = (answer: CheckAnswer) =>
  runCheck('sample', '{}', {
    canon: () => Promise.resolve(undefined),
    checks: { sample: answering(answer) },
    project,
  })

function decline(path: string, script: string, disposition: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(
    path,
    JSON.stringify({
      covers: ['claude'],
      domains: {
        claude: {
          dispositions: { [`.claude/hooks/${script}`]: { disposition } },
          files: {},
          syncedAt: '2026-12-25T00:00:00.000Z',
        },
      },
    }),
  )
}

interface CliRun {
  readonly code: number | null
  readonly stderr: string
  readonly stdout: string
}

const runCli = (
  name: string,
  payload: string,
  env: Record<string, string> = {},
): Promise<CliRun> =>
  new Promise((resolve) => {
    const child = spawn('bun', [CLI, 'hooks', 'check', name], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: project, ...env },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.on('close', (code) => resolve({ code, stderr, stdout }))
    child.stdin.end(payload)
  })

describe('runCheck', () => {
  describe('answers', () => {
    it('should print nothing and exit 0 on a pass', async () => {
      expect(await runAnswer({ kind: 'pass' })).toEqual({
        code: 0,
        stderr: '',
        stdout: '',
      })
    })

    it('should print one JSON object and exit 0 on a note', async () => {
      const output = await runAnswer({
        event: 'PostToolUse',
        kind: 'note',
        text: 'a "quoted"\nline',
      })

      expect(output.code).toBe(0)
      expect(output.stderr).toBe('')
      expect(JSON.parse(output.stdout)).toEqual({
        hookSpecificOutput: {
          additionalContext: 'a "quoted"\nline',
          hookEventName: 'PostToolUse',
        },
      })
    })

    it('should keep stdout empty and exit 2 on a block', async () => {
      expect(await runAnswer({ kind: 'block', reason: 'no' })).toEqual({
        code: 2,
        stderr: 'no\n',
        stdout: '',
      })
    })

    it('should exit 1 rather than 2 when nothing was judged', async () => {
      expect(await runAnswer({ kind: 'unjudged', reason: 'unread' })).toEqual({
        code: 1,
        stderr: 'unread\n',
        stdout: '',
      })
    })

    it('should exit 0 with the line on stderr when the answer is only logged', async () => {
      expect(await runAnswer({ kind: 'logged', line: 'later' })).toEqual({
        code: 0,
        stderr: 'later\n',
        stdout: '',
      })
    })
  })

  describe('declined checks', () => {
    const runDeclined = (input = '{}') =>
      runCheck('sample', input, {
        canon: () => Promise.resolve(undefined),
        checks: { sample: answering({ kind: 'block', reason: 'no' }) },
        project,
      })

    it.each([0, 1, 2, 3])(
      'should give no output when stamp spelling %i declines the script',
      async (index) => {
        const path = stampPaths(project)[index] ?? ''
        decline(path, 'sample.sh', 'declined')

        expect(await runDeclined()).toEqual({ code: 0, stderr: '', stdout: '' })
      },
    )

    it('should give no output on a payload that does not parse either', async () => {
      decline(stampPaths(project)[0], 'sample.sh', 'declined')

      expect((await runDeclined('not json')).code).toBe(0)
    })

    it('should still run a check whose script the project customized', async () => {
      decline(stampPaths(project)[0], 'sample.sh', 'customized')

      expect((await runDeclined()).code).toBe(2)
    })

    it('should still run a check when another script is declined', async () => {
      decline(stampPaths(project)[0], 'other.sh', 'declined')

      expect((await runDeclined()).code).toBe(2)
    })
  })

  describe('payloads it cannot read', () => {
    it.each(['not json', '', '[]', 'null', '{"tool_name":"Write"'])(
      'should report %j as unread rather than pass it',
      async (input) => {
        const output = await runCheck('sample', input, {
          canon: () => Promise.resolve(undefined),
          checks: { sample: answering({ kind: 'pass' }) },
          project,
        })

        expect(output.code).toBe(1)
        expect(output.stderr).toContain('could not parse its payload')
        expect(output.stdout).toBe('')
      },
    )

    it('should name the checks it knows on a name it does not', async () => {
      const output = await runCheck('constructor', '{}', {
        canon: () => Promise.resolve(undefined),
        checks: { sample: answering({ kind: 'pass' }) },
        project,
      })

      expect(output.code).toBe(1)
      expect(output.stderr).toContain('constructor')
      expect(output.stderr).toContain('sample')
    })
  })
})

describe('canon hooks check', () => {
  it('should refuse a plan written with no invocation', async () => {
    const transcript = join(project, 'transcript.jsonl')
    writeFileSync(
      transcript,
      `${JSON.stringify({
        message: {
          content: [
            { input: { command: 'ls' }, name: 'Bash', type: 'tool_use' },
          ],
        },
        type: 'assistant',
      })}\n`,
    )

    const result = await runCli(
      'plan-guard',
      JSON.stringify({
        cwd: project,
        session_id: 'hooks-check',
        tool_input: { command: 'echo x > .canon/plans/feature-new.md' },
        tool_name: 'Bash',
        transcript_path: transcript,
      }),
    )

    expect(result.stderr).toContain('Invoke the canon:plan-change skill')
    expect(result.stdout).toBe('')
    expect(result.code).toBe(2)
  })

  it('should block a final reply linking to a file that is not there', async () => {
    const result = await runCli(
      'reply-check',
      JSON.stringify({
        cwd: project,
        hook_event_name: 'Stop',
        last_assistant_message: 'See [it](src/gone.ts).',
      }),
    )

    expect(result.stderr).toContain('src/gone.ts')
    expect(result.code).toBe(2)
  })

  it('should pass the continuation a block forced', async () => {
    const result = await runCli(
      'reply-check',
      JSON.stringify({
        cwd: project,
        hook_event_name: 'Stop',
        last_assistant_message: 'See [it](src/gone.ts).',
        stop_hook_active: true,
      }),
    )

    expect(result).toEqual({ code: 0, stderr: '', stdout: '' })
  })

  it('should report a reply whose session ids it could not look up', async () => {
    const result = await runCli(
      'reply-check',
      JSON.stringify({
        cwd: project,
        hook_event_name: 'Stop',
        last_assistant_message: 'Launched 631880bb.',
      }),
      { CLAUDE_CONFIG_DIR: join(project, 'no-registry') },
    )

    expect(result.stderr).toContain('The sessions check could not run')
    expect(result.stdout).toBe('')
    expect(result.code).toBe(1)
  })

  it('should report a reply it has no folder to check links against', async () => {
    const result = await runCli(
      'reply-check',
      JSON.stringify({
        cwd: join(project, 'missing'),
        hook_event_name: 'Stop',
        last_assistant_message: 'See [it](src/gone.ts).',
      }),
    )

    expect(result.stderr).toContain('was not checked')
    expect(result.code).toBe(1)
  })
})
