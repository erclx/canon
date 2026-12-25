import { spawn } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLUGIN_RUN_HOOKS } from '@/sync/hook-sync'
import { stampPaths } from '@/sync/stamp'

const ROOT = join(import.meta.dirname, '../..')
const SCRIPT = join(ROOT, 'claude/hooks/check.sh')

let project: string
let bin: string
let log: string

beforeEach(() => {
  const fixture = mkdtempSync(join(tmpdir(), 'plugin-checks-'))
  project = join(fixture, 'project')
  bin = join(fixture, 'bin')
  log = join(fixture, 'calls.log')
  mkdirSync(bin)
  put('canon/config/config.json', '{}')
  stubCanon('exit 0')
})

afterEach(() => {
  rmSync(dirname(project), { force: true, recursive: true })
})

function put(path: string, content = ''): string {
  const file = join(project, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}

/** A `canon` logging its arguments, the project it was handed, and the bytes it read, then running `body`. */
function stubCanon(body: string): void {
  const stub = join(bin, 'canon')
  writeFileSync(
    stub,
    `#!/usr/bin/env bash\nbytes=$(wc -c | tr -d ' ')\n${body.startsWith('sleep') ? `${body}\n` : ''}printf '%s\\n' "$* in $CLAUDE_PROJECT_DIR read $bytes" >>'${log}'\n${body}\n`,
  )
  chmodSync(stub, 0o755)
}

interface HookRun {
  readonly code: number | null
  readonly stderr: string
  readonly stdout: string
}

const pathWithoutCanon = (): string =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir !== '' && !existsSync(join(dir, 'canon')))
    .join(delimiter)

/** Runs the filter as the plugin does. Leaving the payload out holds stdin open with nothing written. */
const runCheck = (
  name: string,
  payload?: string,
  { from = project, path = [bin, pathWithoutCanon()].join(delimiter) } = {},
): Promise<HookRun> =>
  new Promise((resolve) => {
    const child = spawn('bash', [SCRIPT, name], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: from, PATH: path },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.on('close', (code) => resolve({ code, stderr, stdout }))
    if (payload !== undefined) child.stdin.end(payload)
  })

const calls = (): string => (existsSync(log) ? readFileSync(log, 'utf8') : '')

const SILENT: HookRun = { code: 0, stderr: '', stdout: '' }

const SESSION = '631880bb-5e1b-4a01-a360-b4d28698a4ac'

const toolCall = (
  tool_name: string,
  tool_input: object,
  tool_response?: object,
): string =>
  JSON.stringify({
    session_id: SESSION,
    transcript_path: '/nowhere/t.jsonl',
    cwd: project,
    tool_name,
    tool_input,
    tool_response,
  })

const bash = (command: string): string => toolCall('Bash', { command })
const write = (file_path: string, content = 'x'): string =>
  toolCall('Write', { file_path, content })
const stop = (last_assistant_message: string, fields: object = {}): string =>
  JSON.stringify({
    session_id: SESSION,
    hook_event_name: 'Stop',
    stop_hook_active: false,
    last_assistant_message,
    ...fields,
  })

const REVIEW_POST =
  "gh api -X POST 'repos/o/r/pulls/7/reviews' -F body=@body.md"
const OPENED = { stdout: 'https://github.com/example/repo/pull/42\n' }

/** One payload per check that it has to see, built once the case's project exists. */
const ACTING: Readonly<Record<string, () => string>> = {
  'board-validate': () => write(join(project, '.canon/tasks/priority.md')),
  'plan-guard': () => bash('cat > .canon/plans/feature-x.md <<EOF\n# X\nEOF'),
  'pr-create-log': () =>
    toolCall('Bash', { command: 'gh pr create --title x' }, OPENED),
  'records-index': () => write(join(project, '.canon/tasks/v1.0-a.md')),
  'records-push': () => {
    mkdirSync(join(project, '.canon/.records.git'), { recursive: true })
    return JSON.stringify({ hook_event_name: 'SessionEnd' })
  },
  'reply-check': () => stop('See [it](src/a.ts).'),
  'review-post-scan': () => bash(REVIEW_POST),
  'scratch-guard': () => write('/tmp/notes.txt'),
  'search-reminder': () => toolCall('WebSearch', { query: 'x' }),
  'standards-audit': () => write(join(project, 'README.md')),
}
const CHECKS = Object.keys(ACTING)
const acting = (name: string): string => ACTING[name]?.() ?? ''

interface Settings {
  readonly hooks: Readonly<
    Record<
      string,
      readonly {
        readonly matcher?: string
        readonly hooks: readonly {
          readonly command: string
          readonly args?: readonly string[]
        }[]
      }[]
    >
  >
}

const readSettings = (path: string): Settings =>
  JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Settings

/** Each wired check as `event matcher name`, for a file wiring it by script path or by argument. */
const wiringOf = ({ hooks }: Settings): string[] =>
  Object.entries(hooks).flatMap(([event, groups]) =>
    groups.flatMap(({ hooks: entries, matcher = '' }) =>
      entries.flatMap(({ args = [], command }) => {
        const name = args[0]?.endsWith('/check.sh')
          ? args[1]
          : /hooks\/([\w-]+)\.sh$/.exec(command)?.[1]
        return name === undefined ? [] : [`${event} ${matcher} ${name}`]
      }),
    ),
  )

describe('plugin check wiring', () => {
  it('should run each check on the events and tools its project script ran on', () => {
    const plugin = wiringOf(readSettings('claude/hooks/hooks.json'))

    expect(plugin).toEqual(
      wiringOf(
        readSettings(
          'src/migrate/fixtures/seeded-hooks/tooling/claude/seeds/.claude/settings.json',
        ),
      ),
    )
    expect(new Set(plugin.map((entry) => entry.split(' ').at(-1)))).toEqual(
      new Set(CHECKS),
    )
  })

  it('should run the check named for every script the sync hands over', () => {
    expect(new Set(Object.values(PLUGIN_RUN_HOOKS))).toEqual(new Set(CHECKS))
  })
})

describe('plugin check filter', () => {
  describe('the project it runs in', () => {
    it("should start a check in this repository's own checkout", async () => {
      const search = acting('search-reminder')

      await runCheck('search-reminder', search, { from: ROOT })

      expect(calls()).toContain(`hooks check search-reminder in ${ROOT}`)
    })

    it.each(CHECKS)(
      'should start nothing for %s while the project holds its script',
      async (name) => {
        put(`.claude/hooks/${name}.sh`)

        expect(await runCheck(name, acting(name))).toEqual(SILENT)
        expect(calls()).toBe('')
      },
    )

    it.each(CHECKS)(
      'should start nothing for %s in a project with no canon config',
      async (name) => {
        rmSync(join(project, 'canon'), { recursive: true })

        expect(await runCheck(name, acting(name))).toEqual(SILENT)
        expect(calls()).toBe('')
      },
    )

    it.each([0, 1, 2, 3])(
      'should run in a project stamped at spelling %i',
      async (index) => {
        rmSync(join(project, 'canon'), { recursive: true })
        const path = stampPaths(project)[index] ?? ''
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, '{}')

        await runCheck('search-reminder', acting('search-reminder'))

        expect(calls()).toContain('hooks check search-reminder')
      },
    )

    it('should hand canon the project root from a session started in a subfolder', async () => {
      const from = join(project, 'packages/app')
      mkdirSync(from, { recursive: true })

      await runCheck('search-reminder', acting('search-reminder'), { from })

      expect(calls()).toContain(`in ${project} read`)
    })

    it('should stay quiet from a subfolder while the root holds the script', async () => {
      put('.claude/hooks/search-reminder.sh')
      const from = join(project, 'packages/app')
      mkdirSync(from, { recursive: true })

      await runCheck('search-reminder', acting('search-reminder'), { from })

      expect(calls()).toBe('')
    })

    it('should stop at a repository root that does not use canon', async () => {
      const from = join(project, 'vendor/other')
      mkdirSync(join(from, '.git'), { recursive: true })

      await runCheck('search-reminder', acting('search-reminder'), { from })

      expect(calls()).toBe('')
    })

    it('should read the project folder rather than the worktree the payload names', async () => {
      const payload = JSON.stringify({
        cwd: join(project, '.claude/worktrees/demo'),
        tool_input: { command: 'echo x > .canon/plans/feature-x.md' },
        tool_name: 'Bash',
      })

      await runCheck('plan-guard', payload)

      expect(calls()).toContain(`hooks check plan-guard in ${project} read`)
    })
  })

  describe('payloads that start canon', () => {
    it.each(CHECKS)('should hand %s its whole payload', async (name) => {
      const payload = acting(name)

      const result = await runCheck(name, payload)

      expect(result).toEqual(SILENT)
      await vi.waitFor(() =>
        expect(calls()).toBe(
          `hooks check ${name} in ${project} read ${Buffer.byteLength(payload)}\n`,
        ),
      )
    })

    it.each([
      ['a plan written by a redirect', 'echo x > .canon/plans/feature-x.md'],
      ['a plan copied into place', 'cp a.md /r/.canon/plans/feature-x.md'],
      ['a plan after a quoted word', 'echo "a" | tee .canon/plans/x.md'],
    ])('should start the plan guard on %s', async (_label, command) => {
      await runCheck('plan-guard', bash(command))

      expect(calls()).toContain('hooks check plan-guard')
    })

    it('should start the plan guard on a payload of ten megabytes', async () => {
      const payload = write(
        join(project, '.canon/plans/feature-x.md'),
        'line "quoted" \\ é\n'.repeat(500_000),
      )

      const result = await runCheck('plan-guard', payload)

      expect(result.code).toBe(0)
      expect(calls()).toContain(`read ${Buffer.byteLength(payload)}\n`)
    })

    it('should start the plan guard on a payload cut short', async () => {
      await runCheck(
        'plan-guard',
        '{"tool_input":{"command":"echo x > .canon/plans/feature-x.md',
      )

      expect(calls()).toContain('hooks check plan-guard')
    })

    it.each([
      ['a session id opening a line', 'Launched:\n631880bb'],
      ['a session id in a sentence', 'Launched 631880bb.'],
    ])('should start the reply check on %s', async (_label, reply) => {
      await runCheck('reply-check', stop(reply))

      expect(calls()).toContain('hooks check reply-check')
    })

    it.each(['Write', 'Edit', 'MultiEdit'])(
      'should start the reply check on a turn that used %s',
      async (tool) => {
        const transcript_path = put(
          'turn.jsonl',
          `{"promptId":"p1","type":"user"}\n{"message":{"content":[{"name":"${tool}"}]}}\n`,
        )

        await runCheck(
          'reply-check',
          stop('Done.', { prompt_id: 'p1', transcript_path }),
        )

        expect(calls()).toContain('hooks check reply-check')
      },
    )

    it('should start the scratch note for a project that sits under system temp', async () => {
      await runCheck('scratch-guard', write(join(project, 'tmp/notes.txt')))

      expect(calls()).toContain('hooks check scratch-guard')
    })
  })

  describe('payloads that start nothing', () => {
    const ordinary: readonly (readonly [string, string, () => string])[] = [
      ['plan-guard', 'an ordinary command', () => bash('bun run check')],
      [
        'plan-guard',
        'a file quoting a plan path',
        () => write('/r/docs/a.md', 'see .canon/plans/feature-x.md'),
      ],
      ['review-post-scan', 'an ordinary command', () => bash('git status')],
      [
        'pr-create-log',
        'an ordinary command',
        () => toolCall('Bash', { command: 'git status' }, { stdout: 'clean' }),
      ],
      [
        'pr-create-log',
        'a refused creation',
        () =>
          toolCall('Bash', { command: 'gh pr create' }, { stdout: 'failed' }),
      ],
      ['scratch-guard', 'a project file', () => write(join(project, 'a.ts'))],
      [
        'scratch-guard',
        'the project scratch folder',
        () => write('/tmp/r/.canon/tmp/x/a.md'),
      ],
      [
        'scratch-guard',
        'a background session temp folder',
        () => write('/home/x/.claude/jobs/1/tmp/a.md'),
      ],
      ['standards-audit', 'a source file', () => write('/r/src/a.ts')],
      ['standards-audit', 'a plan', () => write('/r/.canon/plans/a.md')],
      ['records-index', 'a doc', () => write('/r/docs/a.md')],
      ['records-index', 'the index', () => write('/r/.canon/tasks/index.md')],
      [
        'records-index',
        'an archived task',
        () => write('/r/.canon/tasks/archive/a.md'),
      ],
      ['board-validate', 'a task', () => write('/r/.canon/tasks/v1.0-a.md')],
      [
        'records-push',
        'a project with no records history',
        () => JSON.stringify({ hook_event_name: 'SessionEnd' }),
      ],
      [
        'reply-check',
        'a turn with no write, link, or id',
        () => stop('Done, with commit 5eb04ba44.'),
      ],
      [
        'reply-check',
        'the continuation a block forced',
        () => stop('See [it](src/a.ts).', { stop_hook_active: true }),
      ],
    ]

    it.each(ordinary)(
      'should leave %s silent on %s',
      async (name, _label, payload) => {
        expect(await runCheck(name, payload())).toEqual(SILENT)
        expect(calls()).toBe('')
      },
    )

    it('should leave the reply check silent on a turn that only read', async () => {
      const transcript_path = put(
        'turn.jsonl',
        '{"message":{"content":[{"name":"Write"}]}}\n{"promptId":"p1","type":"user"}\n{"message":{"content":[{"name":"Read"}]}}\n',
      )

      await runCheck(
        'reply-check',
        stop('Done.', { prompt_id: 'p1', transcript_path }),
      )

      expect(calls()).toBe('')
    })

    it.each(['scratch-guard', 'search-reminder'])(
      'should not start %s again once the session had its note',
      async (name) => {
        put(`.canon/tmp/hooks/${name}/${SESSION.replaceAll('-', '_')}`)

        await runCheck(name, acting(name))

        expect(calls()).toBe('')
      },
    )
  })

  describe('what comes back', () => {
    const planWrite = (): string => acting('plan-guard')

    it('should pass a block and its reason through', async () => {
      stubCanon("printf 'no: unknown command\\n' >&2; exit 2")

      expect(await runCheck('plan-guard', planWrite())).toEqual({
        code: 2,
        stderr: 'no: unknown command\n',
        stdout: '',
      })
    })

    it('should pass a note through as the one object on stdout', async () => {
      stubCanon(`printf '%s\\n' '{"hookSpecificOutput":{}}'`)

      expect(await runCheck('plan-guard', planWrite())).toEqual({
        code: 0,
        stderr: '',
        stdout: '{"hookSpecificOutput":{}}\n',
      })
    })

    it('should pass on why canon judged nothing without blocking', async () => {
      stubCanon("printf 'could not parse\\n' >&2; exit 1")

      expect(await runCheck('plan-guard', planWrite())).toEqual({
        code: 1,
        stderr: 'could not parse\n',
        stdout: '',
      })
    })

    it('should say the check did not run on a canon with no such verb', async () => {
      stubCanon(`printf "error: unknown command 'check'\\n" >&2; exit 1`)

      const result = await runCheck('plan-guard', planWrite())

      expect(result.stderr).toContain('plan-guard check did not run')
      expect(result.stderr).toContain('older than the plugin')
      expect(result.code).toBe(1)
    })

    it('should not block on a canon that dies with a code of its own', async () => {
      stubCanon('exit 137')

      const result = await runCheck('plan-guard', planWrite())

      expect(result.stderr).toContain('did not run')
      expect(result.code).toBe(1)
    })

    it('should say the check did not run when no canon is installed', async () => {
      const result = await runCheck('plan-guard', planWrite(), {
        path: pathWithoutCanon(),
      })

      expect(result.stderr).toContain('no `canon` binary is on PATH')
      expect(result.code).toBe(1)
    })

    it('should return before a records backup finishes and leave it running', async () => {
      stubCanon('sleep 1')

      const result = await runCheck('records-push', acting('records-push'))

      expect(result).toEqual(SILENT)
      expect(calls()).toBe('')
      await vi.waitFor(
        () => expect(calls()).toContain('hooks check records-push'),
        { interval: 50, timeout: 10_000 },
      )
    })

    it('should exit with a usage line when no payload arrives', async () => {
      const result = await runCheck('plan-guard')

      expect(result.stderr).toContain('cannot be run by hand')
      expect(result.code).toBe(1)
    }, 15_000)
  })
})
