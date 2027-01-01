import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import { machineId } from '@/sessions/boot'
import { encodeProjectPath } from '@/sessions/transcript'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const CLI = join(REPO_ROOT, 'src', 'cli.ts')
const RUN_TIMEOUT_MS = 30_000
const ID = '2cb831b1-b32c-4d57-80a8-d23cbc5ef81e'

let DIR: string
let REPO: string
let CONFIG: string

/**
 * Spawns the CLI so the stdout and stderr split is the one a caller piping the
 * record sees, and points `CLAUDE_CONFIG_DIR` at a scratch folder so nothing
 * reads or writes the operator's real configuration.
 */
async function runSessions(
  args: string[],
  input?: string,
): Promise<{
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}> {
  const result = await execa(process.execPath, [CLI, 'sessions', ...args], {
    cwd: REPO,
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: CONFIG,
    },
    reject: false,
    timeout: RUN_TIMEOUT_MS,
    ...(input === undefined ? {} : { input }),
  })
  return {
    exitCode: result.exitCode ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

beforeEach(async () => {
  DIR = mkdtempSync(join(tmpdir(), 'canon-sessions-cmd-'))
  REPO = join(DIR, 'repo')
  CONFIG = join(DIR, 'config')
  mkdirSync(REPO, { recursive: true })
  await $`git -C ${REPO} init -q -b main`.env(gitEnv()).quiet()
  await $`git -C ${REPO} -c user.email=t@e -c user.name=t commit -q --allow-empty -m init`
    .env(gitEnv())
    .quiet()

  const folder = join(CONFIG, 'projects', '-machine-a-repo')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${ID}.jsonl`), '{"type":"user"}\n')
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

describe('canon sessions export', () => {
  it('should write the record alone on stdout', async () => {
    const out = join(DIR, 'bundle.tar.gz')

    const result = await runSessions(['export', ID, '--out', out, '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      path: out,
      sessionId: ID,
    })
  })

  it('should carry the refusal reason on stdout for an unknown id', async () => {
    const result = await runSessions([
      'export',
      '00000000-0000-0000-0000-000000000000',
      '--json',
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'not-found',
    })
  })
})

describe('canon sessions watch', () => {
  it('should refuse outside a git repository and print nothing on stdout', async () => {
    const result = await execa(process.execPath, [CLI, 'sessions', 'watch'], {
      cwd: DIR,
      env: { ...process.env, CLAUDE_CONFIG_DIR: CONFIG },
      reject: false,
      timeout: RUN_TIMEOUT_MS,
    })

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('not a git repository')
  })
})

describe('canon sessions import', () => {
  it('should place the bundle under the encoding of the root it names', async () => {
    const out = join(DIR, 'bundle.tar.gz')
    await runSessions(['export', ID, '--out', out])
    rmSync(join(CONFIG, 'projects'), { recursive: true, force: true })

    const result = await runSessions(['import', out, '--root', REPO, '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      folder: join(CONFIG, 'projects', encodeProjectPath(REPO)),
    })
  })

  it('should keep the framed report off stdout without --json', async () => {
    const out = join(DIR, 'bundle.tar.gz')
    await runSessions(['export', ID, '--out', out])
    rmSync(join(CONFIG, 'projects'), { recursive: true, force: true })

    const result = await runSessions(['import', out, '--root', REPO])

    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(`claude --resume ${ID}`)
  })
})

describe('canon sessions said', () => {
  function seedLog(entries: readonly object[], cwd = REPO): void {
    const lines = entries.map((entry) => JSON.stringify({ cwd, ...entry }))
    writeFileSync(
      join(CONFIG, 'projects', '-machine-a-repo', `${ID}.jsonl`),
      `${lines.join('\n')}\n`,
    )
  }

  function typed(content: string, timestamp: string): object {
    return {
      type: 'user',
      origin: { kind: 'human' },
      promptSource: 'typed',
      message: { role: 'user', content },
      timestamp,
    }
  }

  const BRIEF = typed('Build the parser row.', '2026-12-23T10:00:00.000Z')
  const GO = typed('Go, ship it', '2026-12-23T10:02:00.000Z')

  it('should write the matching turns alone on stdout', async () => {
    seedLog([BRIEF, GO])

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      sessionId: ID,
      state: 'matched',
      turns: [
        {
          at: '2026-12-23T10:02:00.000Z',
          route: 'typed',
          text: 'Go, ship it',
          answered: null,
        },
      ],
      later: [],
    })
  })

  it('should exit 0 with no turns when the operator never said it', async () => {
    seedLog([BRIEF, GO])

    const result = await runSessions(['said', ID, 'merge it', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      sessionId: ID,
      state: 'none',
      turns: [],
      later: [],
    })
  })

  it('should exit 1 and name the reason when the log settles nothing', async () => {
    seedLog([{ type: 'user', message: { content: 'hello' } }])

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'unread',
      reason: 'no-mark',
      turns: [],
    })
  })

  it('should end an unread message on asking the operator once', async () => {
    seedLog([{ type: 'user', message: { content: 'hello' } }])

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(JSON.parse(result.stdout).message).toMatch(
      /Ask the operator once\.$/,
    )
  })

  it('should send a log caught mid-write back for a second run', async () => {
    seedLog([BRIEF])
    appendFileSync(
      join(CONFIG, 'projects', '-machine-a-repo', `${ID}.jsonl`),
      '{"type":"user","mess',
    )

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(JSON.parse(result.stdout)).toMatchObject({
      reason: 'broken-entry',
      message: expect.stringMatching(/run it again.+ask the operator once\.$/i),
    })
  })

  it('should read a session whose worktree is gone', async () => {
    seedLog([BRIEF, GO], join(REPO, '.claude', 'worktrees', 'parser'))

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(JSON.parse(result.stdout)).toMatchObject({ state: 'matched' })
  })

  it('should refuse a session launched in another repository', async () => {
    const other = join(DIR, 'other')
    mkdirSync(other)
    await $`git -C ${other} init -q -b main`.env(gitEnv()).quiet()
    seedLog([BRIEF, GO], other)

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'other-repository',
      turns: [],
    })
  })

  it('should refuse a session whose repository cannot be read', async () => {
    seedLog([BRIEF, GO], join(DIR, 'gone'))

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'no-repository',
    })
  })

  it('should refuse an unknown id', async () => {
    const result = await runSessions([
      'said',
      '00000000-0000-0000-0000-000000000000',
      'ship it',
      '--json',
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'not-found',
    })
  })

  it('should read the words on stdin for a dash', async () => {
    seedLog([
      BRIEF,
      typed('ship `parser` and "$HOME"', '2026-12-23T10:02:00.000Z'),
    ])

    const result = await runSessions(
      ['said', ID, '-', '--json'],
      'ship `parser` and "$HOME"\n',
    )

    expect(JSON.parse(result.stdout)).toMatchObject({ state: 'matched' })
  })

  it('should refuse words that hold nothing to match', async () => {
    const result = await runSessions(['said', ID, '  ', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'bad-input',
    })
  })

  it('should report what the operator sent after the match', async () => {
    seedLog([BRIEF, GO, typed('hold off', '2026-12-23T10:03:00.000Z')])

    const result = await runSessions(['said', ID, 'ship it', '--json'])

    expect(JSON.parse(result.stdout)).toMatchObject({
      later: [{ text: 'hold off' }],
    })
  })

  it('should keep the framed report off stdout without --json', async () => {
    seedLog([BRIEF, GO])

    const result = await runSessions(['said', ID, 'ship it'])

    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('Go, ship it')
  })
})

describe('canon sessions read', () => {
  function seedNamed(
    id: string,
    name: string,
    entries: readonly object[],
    cwd = REPO,
  ): void {
    const folder = join(CONFIG, 'projects', encodeProjectPath(cwd))
    mkdirSync(folder, { recursive: true })
    const lines = [...entries, { type: 'custom-title', customTitle: name }].map(
      (entry) => JSON.stringify({ cwd, entrypoint: 'cli', ...entry }),
    )
    writeFileSync(join(folder, `${id}.jsonl`), `${lines.join('\n')}\n`)
  }

  function said(content: unknown, minute: number): object {
    return {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content },
      timestamp: `2026-12-23T10:0${minute}:00.000Z`,
    }
  }

  beforeEach(() => {
    mkdirSync(join(CONFIG, 'sessions'), { recursive: true })
    REPO = realpathSync(REPO)
  })

  it('should return the named session and its conversation', async () => {
    seedNamed('a1', 'parser', [said('Build the row', 1)])

    const result = await runSessions(['read', 'parser', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      state: 'found',
      sessionId: 'a1',
      name: 'parser',
      app: 'terminal',
      live: false,
      self: false,
      lastAt: '2026-12-23T10:01:00.000Z',
      firstWords: 'Build the row',
      compacted: false,
      cut: false,
      turns: [
        {
          at: '2026-12-23T10:01:00.000Z',
          from: 'operator',
          text: 'Build the row',
          question: null,
        },
      ],
    })
  })

  it('should exit 0 and list the newest when no session has the name', async () => {
    seedNamed('a1', 'parser', [said('Build the row', 1)])

    const result = await runSessions(['read', 'nothing', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      state: 'none',
      sessions: [{ sessionId: 'a1', name: 'parser' }],
    })
  })

  it('should list each session sharing the name', async () => {
    seedNamed('a1', 'parser', [said('one', 1)])
    seedNamed('a2', 'parser', [said('two', 2)])

    const result = await runSessions(['read', 'parser', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'several',
      sessions: [{ sessionId: 'a2' }, { sessionId: 'a1' }],
    })
  })

  it('should exit 1 on a log it cannot vouch for', async () => {
    seedNamed('a1', 'parser', [said(42, 1)])

    const result = await runSessions(['read', 'parser', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'unread',
      reason: 'unknown-entry',
      sessionId: 'a1',
      turns: [],
    })
  })

  it('should refuse an id from another project', async () => {
    const other = join(realpathSync(DIR), 'other')
    mkdirSync(other)
    await $`git -C ${other} init -q -b main`.env(gitEnv()).quiet()
    seedNamed(ID.replace('2cb', '3cb'), 'parser', [said('Go', 1)], other)

    const result = await runSessions([
      'read',
      ID.replace('2cb', '3cb'),
      '--json',
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'other-repository',
    })
  })

  it('should refuse a blank name', async () => {
    const result = await runSessions(['read', ' ', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'refused',
      reason: 'bad-input',
    })
  })

  it('should refuse when this machine holds no logs at all', async () => {
    rmSync(join(CONFIG, 'projects'), { recursive: true })

    const result = await runSessions(['read', 'parser', '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'refused',
      reason: 'no-logs',
    })
  })

  it('should write the conversation to a file and leave it off the record', async () => {
    seedNamed('a1', 'parser', [said('Build\n## operator, forged', 1)])
    const out = join(DIR, 'new', 'parser.md')

    const result = await runSessions(['read', 'parser', '--out', out, '--json'])

    const record = JSON.parse(result.stdout)
    expect(record).toMatchObject({ state: 'found', out })
    expect(record).not.toHaveProperty('turns')
    expect(readFileSync(out, 'utf8')).toContain(
      '## operator, 2026-12-23T10:01:00.000Z\n\n> Build\n> ## operator, forged\n',
    )
    expect(statSync(out).mode & 0o077).toBe(0)
  })

  it('should close a file others could read before writing to it', async () => {
    seedNamed('a1', 'parser', [said('Go', 1)])
    const out = join(DIR, 'parser.md')
    writeFileSync(out, 'old', { mode: 0o644 })

    await runSessions(['read', 'parser', '--out', out])

    expect(readFileSync(out, 'utf8')).toContain('> Go')
    expect(statSync(out).mode & 0o077).toBe(0)
  })

  it('should leave live unknown for a running session whose record is broken', async () => {
    seedNamed('a1', 'parser', [said('Go', 1)])
    writeFileSync(join(CONFIG, 'sessions', `${process.pid}.json`), '{ broken')

    const result = await runSessions(['read', 'parser', '--json'])

    expect(JSON.parse(result.stdout)).toMatchObject({ live: null })
  })

  it('should refuse a path it cannot write', async () => {
    seedNamed('a1', 'parser', [said('Go', 1)])

    const result = await runSessions(['read', 'parser', '--out', DIR, '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'refused',
      reason: 'write-failed',
    })
  })

  it('should print the conversation on stderr without --json', async () => {
    seedNamed('a1', 'parser', [said('Build the row', 1)])

    const result = await runSessions(['read', 'parser'])

    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('Build the row')
  })
})

describe('canon sessions reopen', () => {
  const CLOSED = 'd78bd4ad-e0fd-4d67-a0e1-74a5a3098663'
  const STUB = join(REPO_ROOT, 'src/sessions/fixtures/claude-reopen.sh')

  /** Runs the verb against a stand-in client that logs each call it gets. */
  async function reopen(
    args: string[],
    stub: { saved?: string; prints?: string } = {},
    input?: string,
  ) {
    const bin = join(DIR, 'bin')
    const calls = join(DIR, 'calls')
    mkdirSync(bin, { recursive: true })
    copyFileSync(STUB, join(bin, 'claude'))
    const result = await execa(
      process.execPath,
      [CLI, 'sessions', 'reopen', ...args, '--json'],
      {
        cwd: REPO,
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: CONFIG,
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          STUB_CALLS: calls,
          STUB_SAVED: stub.saved ?? '[]',
          STUB_PRINTS: stub.prints ?? 'backgrounded · d78bd4ad',
        },
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        ...(input === undefined ? {} : { input }),
      },
    )
    return {
      exitCode: result.exitCode,
      record: JSON.parse(result.stdout),
      calls: existsSync(calls)
        ? readFileSync(calls, 'utf8').trim().split('\n')
        : [],
    }
  }

  function seedClosed(id: string, name: string): void {
    const folder = join(CONFIG, 'projects', encodeProjectPath(REPO))
    mkdirSync(folder, { recursive: true })
    const entries = [
      { type: 'user', cwd: REPO, entrypoint: 'cli' },
      { type: 'assistant', effort: 'high', message: { model: 'model-a' } },
      { type: 'custom-title', customTitle: name },
    ]
    writeFileSync(
      join(folder, `${id}.jsonl`),
      `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
    )
  }

  beforeEach(() => {
    mkdirSync(join(CONFIG, 'sessions'), { recursive: true })
    REPO = realpathSync(REPO)
    seedClosed(CLOSED, 'parser')
  })

  it('should reopen a removed session with what its log says', async () => {
    const { exitCode, record, calls } = await reopen(['parser', 'Go on'])

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({
      ok: true,
      state: 'reopened',
      sessionId: CLOSED,
      name: 'parser',
      closed: 'removed',
      folder: REPO,
    })
    expect(calls).toEqual([
      'agents --json --all',
      `--bg --resume ${CLOSED} --model model-a --effort high --disallowedTools AskUserQuestion -n parser -- Go on`,
    ])
  })

  it('should take the instructions from stdin for a stopped session', async () => {
    const saved = JSON.stringify([{ id: 'd78bd4ad', sessionId: CLOSED }])

    const { record, calls } = await reopen(
      ['parser', '-'],
      { saved },
      '-v is the flag',
    )

    expect(record).toMatchObject({ state: 'reopened', closed: 'stopped' })
    expect(calls.at(-1)).toBe(`--bg --resume ${CLOSED} -- -v is the flag`)
  })

  it('should start nothing on a dry run', async () => {
    const { exitCode, record, calls } = await reopen([
      'parser',
      'Go on',
      '--dry-run',
    ])

    expect(exitCode).toBe(0)
    expect(record).toMatchObject({ ok: true, state: 'would-reopen' })
    expect(record.args.slice(0, 3)).toEqual(['--bg', '--resume', CLOSED])
    expect(calls).toEqual(['agents --json --all'])
  })

  it('should exit 1 and start nothing when two sessions share the name', async () => {
    seedClosed('b2', 'parser')

    const { exitCode, record, calls } = await reopen(['parser', 'Go on'])

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({
      ok: false,
      state: 'refused',
      reason: 'several',
    })
    expect(record.sessions).toHaveLength(2)
    expect(calls).toEqual([])
  })

  it('should exit 1 on an unreadable list of saved sessions', async () => {
    const { exitCode, record } = await reopen(['parser', 'Go on'], {
      saved: 'no daemon',
    })

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({ state: 'refused', reason: 'no-list' })
  })

  it('should exit 1 and close the copy when a different id comes back', async () => {
    const { exitCode, record, calls } = await reopen(['parser', 'Go on'], {
      prints: 'backgrounded · 716e7c64',
    })

    expect(exitCode).toBe(1)
    expect(record).toMatchObject({
      ok: false,
      state: 'failed',
      reason: 'copy-started',
      sessionId: CLOSED,
      copy: { id: '716e7c64', closed: true },
    })
    expect(calls).toEqual(
      expect.arrayContaining(['stop 716e7c64', 'rm 716e7c64']),
    )
  })
})

// Carries no `pidDomain` and no start time, so the row takes the pid probe on
// any platform and only an accepting socket can confirm it. The namespace cases
// below skip without `/proc`, leaving the listener row unproven off Linux.
describe('canon sessions list on a machine without a pid namespace', () => {
  it('should confirm a row whose socket accepts and say the listener decided it', async () => {
    const socket = join(DIR, 'local.sock')
    const registry = join(CONFIG, 'sessions')
    mkdirSync(registry, { recursive: true })
    writeFileSync(
      join(registry, `${process.pid}.json`),
      JSON.stringify({
        pid: process.pid,
        sessionId: 'id-local',
        cwd: REPO,
        name: 'canon-local',
        kind: 'interactive',
        status: 'idle',
        startedAt: 1,
        messagingSocketPath: socket,
      }),
    )
    const server = createServer()
    await new Promise<void>((done) => server.listen(socket, done))

    const result = await runSessions(['list', '--json'])
    await new Promise((done) => server.close(done))

    expect(JSON.parse(result.stdout)).toMatchObject({
      confidence: 'confirmed',
      sessions: [{ name: 'canon-local', via: 'listener' }],
    })
  })
})

describe('canon sessions list from another pid namespace', () => {
  const FOREIGN_DOMAIN = 'linux:test:pid:[1]'
  const readable = existsSync('/proc/self/ns/pid')

  function seed(
    socket: string,
    socketPresent: boolean,
    cwd = REPO,
    fields: Record<string, unknown> = {},
  ): void {
    const registry = join(CONFIG, 'sessions')
    mkdirSync(registry, { recursive: true })
    if (socketPresent) writeFileSync(socket, '')
    writeFileSync(
      join(registry, '4242.json'),
      JSON.stringify({
        pid: 4242,
        sessionId: 'id-4242',
        cwd,
        name: 'canon-4242',
        kind: 'interactive',
        status: 'idle',
        startedAt: 1,
        procStart: '1',
        pidDomain: FOREIGN_DOMAIN,
        messagingSocketPath: socket,
        ...fields,
      }),
    )
  }

  it.skipIf(!readable)(
    'should count a foreign record with no socket rather than call its session ended',
    async () => {
      seed(join(DIR, 'gone.sock'), false)

      const result = await runSessions(['list', '--json'])

      expect(JSON.parse(result.stdout)).toMatchObject({
        foreignDead: 1,
        sessions: [],
      })
    },
  )

  it.skipIf(!readable || machineId() === undefined)(
    'should leave a foreign record from before the boot out of the count',
    async () => {
      seed(join(DIR, 'gone.sock'), false, REPO, {
        pidDomain: `linux:${machineId()}:pid:[1]`,
      })

      const result = await runSessions(['list', '--json'])

      expect(JSON.parse(result.stdout)).toMatchObject({
        foreignDead: 0,
        sessions: [],
      })
    },
  )

  it.skipIf(!readable)(
    'should count a dead foreign record on a --session refusal',
    async () => {
      seed(join(DIR, 'gone.sock'), false)

      const result = await runSessions([
        'list',
        '--session',
        'id-4242',
        '--json',
      ])

      expect(result.exitCode).toBe(1)
      expect(JSON.parse(result.stdout)).toMatchObject({
        reason: 'no-session-row',
        foreignDead: 1,
      })
      expect(result.stderr).toContain('may be live and unread')
    },
  )

  it.skipIf(!readable)(
    'should read an empty branch as unverified beside a dead record in the repository',
    async () => {
      seed(join(DIR, 'gone.sock'), false)

      const result = await runSessions([
        'list',
        '--branch',
        'feat/none-such',
        '--json',
      ])

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'unverified',
        sessions: [],
      })
      expect(result.stderr).toContain('may be missing')
    },
  )

  it.skipIf(!readable)(
    'should read an empty branch as unverified beside a dead record in a worktree outside the root',
    async () => {
      const outside = join(DIR, 'outside-tree')
      await $`git -C ${REPO} worktree add -q ${outside} -b side`
        .env(gitEnv())
        .quiet()
      seed(join(DIR, 'gone.sock'), false, outside)

      const result = await runSessions([
        'list',
        '--branch',
        'feat/none-such',
        '--json',
      ])

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'unverified',
        sessions: [],
      })
    },
  )

  it.skipIf(!readable)(
    'should read an empty branch as confirmed beside a dead record in another repository',
    async () => {
      seed(join(DIR, 'gone.sock'), false, join(DIR, 'elsewhere'))

      const result = await runSessions([
        'list',
        '--branch',
        'feat/none-such',
        '--json',
      ])

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'confirmed',
        sessions: [],
      })
      expect(result.stderr).not.toContain('may be missing')
    },
  )

  it.skipIf(!readable)(
    'should keep a foreign record whose socket exists and warn that it rests on the socket',
    async () => {
      seed(join(DIR, 'live.sock'), true)

      const result = await runSessions(['list', '--json'])

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'unverified',
        foreignDead: 0,
        sessions: [{ name: 'canon-4242', via: 'socket' }],
      })
      expect(result.stderr).toContain('messaging socket')
    },
  )

  it.skipIf(!readable)(
    'should confirm a foreign record whose socket accepts and say the listener decided it',
    async () => {
      const socket = join(DIR, 'listening.sock')
      seed(socket, false)
      const server = createServer()
      await new Promise<void>((done) => server.listen(socket, done))

      const result = await runSessions(['list', '--json'])
      await new Promise((done) => server.close(done))

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'confirmed',
        sessions: [{ name: 'canon-4242', via: 'listener' }],
      })
    },
  )

  it.skipIf(!readable)(
    'should score --branch over the rows it lists, not the whole machine',
    async () => {
      const socket = join(DIR, 'branch.sock')
      seed(socket, false)
      const registry = join(CONFIG, 'sessions')
      writeFileSync(
        join(registry, '4243.json'),
        JSON.stringify({
          pid: 4243,
          sessionId: 'id-4243',
          cwd: DIR,
          name: 'canon-4243',
          kind: 'interactive',
          status: 'idle',
          startedAt: 2,
          procStart: '1',
          pidDomain: FOREIGN_DOMAIN,
          messagingSocketPath: join(DIR, 'unrelated.sock'),
        }),
      )
      writeFileSync(join(DIR, 'unrelated.sock'), '')
      const server = createServer()
      await new Promise<void>((done) => server.listen(socket, done))

      const result = await runSessions(['list', '--branch', 'main', '--json'])
      await new Promise((done) => server.close(done))

      expect(JSON.parse(result.stdout)).toMatchObject({
        confidence: 'confirmed',
        sessions: [{ name: 'canon-4242', via: 'listener' }],
      })
      expect(result.stderr).not.toContain('messaging socket existing alone')
    },
  )
})

describe('canon sessions list and usage-limit stops', () => {
  const STOP_ID = 'id-stopped'
  const OTHER_ID = 'id-other'

  function seedRow(
    pid: number,
    sessionId: string,
    name: string,
    status = 'idle',
  ): void {
    const registry = join(CONFIG, 'sessions')
    mkdirSync(registry, { recursive: true })
    writeFileSync(
      join(registry, `${pid}.json`),
      JSON.stringify({
        pid,
        sessionId,
        cwd: REPO,
        name,
        kind: 'interactive',
        status,
        startedAt: 1,
      }),
    )
  }

  function seedTranscript(sessionId: string, entry: object): void {
    writeFileSync(
      join(CONFIG, 'projects', '-machine-a-repo', `${sessionId}.jsonl`),
      `${JSON.stringify(entry)}\n`,
    )
  }

  const LIMIT = {
    type: 'assistant',
    isSidechain: false,
    error: 'rate_limit',
    message: {
      model: '<synthetic>',
      content: [
        { type: 'text', text: "You've hit your session limit · resets 9pm" },
      ],
    },
  }

  const ANSWERED = {
    type: 'assistant',
    isSidechain: false,
    message: {
      model: 'claude-opus-5-5',
      content: [{ type: 'text', text: 'Done.' }],
    },
  }

  it('should add the stop fields to every row and keep the rows', async () => {
    seedRow(process.pid, STOP_ID, 'stopped-row')
    seedRow(process.ppid, OTHER_ID, 'answered-row')
    seedTranscript(STOP_ID, LIMIT)
    seedTranscript(OTHER_ID, ANSWERED)

    const record = JSON.parse((await runSessions(['list', '--json'])).stdout)

    expect(record.stopsUnread).toBe(0)
    expect(record.sessions).toHaveLength(2)
    expect(record.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'stopped-row',
          stopped: 'usage-limit',
          stopResets: '9pm',
        }),
        expect.objectContaining({
          name: 'answered-row',
          stopped: null,
          stopResets: null,
        }),
      ]),
    )
  })

  const TURN = {
    type: 'assistant',
    isSidechain: false,
    message: {
      model: 'claude-fable-5-2',
      content: [{ type: 'text', text: 'Done.' }],
      usage: {
        input_tokens: 7,
        cache_read_input_tokens: 180000,
        cache_creation_input_tokens: 4200,
        output_tokens: 900,
      },
    },
  }

  it('should add the context reading to every row beside the stop fields', async () => {
    seedRow(process.pid, STOP_ID, 'read-row')
    seedRow(process.ppid, OTHER_ID, 'unread-row')
    seedTranscript(STOP_ID, TURN)

    const record = JSON.parse((await runSessions(['list', '--json'])).stdout)

    expect(record.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'read-row',
          contextTokens: 184207,
          stopped: null,
          stopResets: null,
        }),
        expect.objectContaining({
          name: 'unread-row',
          contextTokens: null,
          stopped: 'unknown',
        }),
      ]),
    )
  })

  it('should read the context of a busy row, whose stop is never read', async () => {
    seedRow(process.pid, STOP_ID, 'busy-row', 'busy')
    seedTranscript(STOP_ID, TURN)

    const record = JSON.parse((await runSessions(['list', '--json'])).stdout)

    expect(record.sessions).toEqual([
      expect.objectContaining({
        name: 'busy-row',
        status: 'busy',
        contextTokens: 184207,
        stopped: null,
      }),
    ])
  })

  it('should add the model and effort to every row, null where unread', async () => {
    seedRow(process.pid, STOP_ID, 'read-row', 'busy')
    seedRow(process.ppid, OTHER_ID, 'unread-row')
    seedTranscript(STOP_ID, { ...TURN, effort: 'high' })

    const record = JSON.parse((await runSessions(['list', '--json'])).stdout)

    expect(record.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'read-row',
          model: 'claude-fable-5-2',
          effort: 'high',
        }),
        expect.objectContaining({
          name: 'unread-row',
          model: null,
          effort: null,
        }),
      ]),
    )
  })

  it('should print the model and effort on the row, and neither where unread', async () => {
    seedRow(process.pid, STOP_ID, 'read-row')
    seedRow(process.ppid, OTHER_ID, 'unread-row')
    seedTranscript(STOP_ID, { ...TURN, effort: 'high' })

    const result = await runSessions(['list'])
    const framed = `${result.stdout}\n${result.stderr}`

    expect(framed).toMatch(
      /read-row {2}idle.* {2}main {2}claude-fable-5-2 {2}effort high$/m,
    )
    expect(framed).toMatch(/unread-row {2}idle.* {2}main$/m)
  })

  it('should keep only the usage-limit rows under --stopped and count the unread', async () => {
    seedRow(process.pid, STOP_ID, 'stopped-row')
    seedRow(process.ppid, OTHER_ID, 'unread-row')
    seedTranscript(STOP_ID, LIMIT)

    const record = JSON.parse(
      (await runSessions(['list', '--stopped', '--json'])).stdout,
    )

    expect(record.stopsUnread).toBe(1)
    expect(record.sessions).toEqual([
      expect.objectContaining({ name: 'stopped-row' }),
    ])
  })

  it('should exit 0 on an empty --stopped result and warn about the unread', async () => {
    seedRow(process.pid, OTHER_ID, 'unread-row')

    const result = await runSessions(['list', '--stopped', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      stopsUnread: 1,
      sessions: [],
    })
    expect(result.stderr).toContain('may be stopped')
  })

  it('should say no session is stopped only when every session was read', async () => {
    seedRow(process.pid, OTHER_ID, 'answered-row')
    seedTranscript(OTHER_ID, ANSWERED)

    const result = await runSessions(['list', '--stopped'])

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toContain('No session is stopped.')
    expect(result.stderr).not.toContain('may be stopped')
  })

  it('should not claim no session is stopped beside an unread row', async () => {
    seedRow(process.pid, OTHER_ID, 'unread-row')

    const result = await runSessions(['list', '--stopped'])

    expect(result.stderr).toContain('could check')
    expect(result.stderr).not.toContain('No session is stopped.')
  })

  it('should scope an empty --branch result to that branch', async () => {
    seedRow(process.pid, OTHER_ID, 'answered-row')
    seedTranscript(OTHER_ID, ANSWERED)

    const result = await runSessions(['list', '--stopped', '--branch', 'main'])

    expect(result.stderr).toContain('No session holding main is stopped.')
  })

  it.skipIf(!existsSync('/proc/self/ns/pid'))(
    'should not claim no session is stopped when a foreign record went unchecked',
    async () => {
      const registry = join(CONFIG, 'sessions')
      mkdirSync(registry, { recursive: true })
      writeFileSync(
        join(registry, '4242.json'),
        JSON.stringify({
          pid: 4242,
          sessionId: 'id-4242',
          cwd: REPO,
          name: 'canon-4242',
          kind: 'interactive',
          status: 'idle',
          startedAt: 1,
          procStart: '1',
          pidDomain: 'linux:test:pid:[1]',
          messagingSocketPath: join(DIR, 'gone.sock'),
        }),
      )

      const result = await runSessions(['list', '--stopped'])

      expect(result.exitCode).toBe(0)
      expect(result.stderr).toContain('could check')
      expect(result.stderr).not.toContain('No session is stopped.')
      expect(result.stderr).toContain('may be missing')
    },
  )

  it('should list the one row --session names', async () => {
    seedRow(process.pid, STOP_ID, 'asked-row')
    seedRow(process.ppid, OTHER_ID, 'other-row')

    const result = await runSessions(['list', '--session', STOP_ID, '--json'])

    expect(result.exitCode).toBe(0)
    const record = JSON.parse(result.stdout)
    expect(record.sessions.map((row: { name: string }) => row.name)).toEqual([
      'asked-row',
    ])
    expect(record).toMatchObject({ foreignDead: 0, stopsUnread: 1 })
  })

  it.each([
    ['a prefix of a live id', 'id-stop'],
    ['an empty id', ''],
  ])('should refuse %s under --session', async (_, id) => {
    seedRow(process.pid, STOP_ID, 'asked-row')

    const result = await runSessions(['list', '--session', id, '--json'])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      reason: 'no-session-row',
      sessions: [],
    })
  })

  it('should leave out the --session row when it holds another --branch', async () => {
    seedRow(process.pid, STOP_ID, 'asked-row')

    const held = await runSessions([
      'list',
      '--session',
      STOP_ID,
      '--branch',
      'main',
      '--json',
    ])
    const elsewhere = await runSessions([
      'list',
      '--session',
      STOP_ID,
      '--branch',
      'feat/none-such',
      '--json',
    ])

    expect(JSON.parse(held.stdout).sessions).toHaveLength(1)
    expect(elsewhere.exitCode).toBe(0)
    expect(JSON.parse(elsewhere.stdout).sessions).toEqual([])
  })

  it('should keep the claim reading the whole roster under --stopped', async () => {
    seedRow(process.pid, OTHER_ID, 'answered-row')
    seedTranscript(OTHER_ID, ANSWERED)

    const record = JSON.parse(
      (await runSessions(['list', '--stopped', '--branch', 'main', '--json']))
        .stdout,
    )

    expect(record.sessions).toEqual([])
    expect(record.claimed).toBe(true)
  })

  it('should frame the stop beside the row and nothing for a row not stopped', async () => {
    seedRow(process.pid, STOP_ID, 'stopped-row')
    seedRow(process.ppid, OTHER_ID, 'answered-row')
    seedTranscript(STOP_ID, LIMIT)
    seedTranscript(OTHER_ID, ANSWERED)

    const result = await runSessions(['list'])
    const framed = `${result.stdout}\n${result.stderr}`

    expect(framed).toContain('stopped: usage-limit, resets 9pm')
    expect(framed.match(/stopped: /g)).toHaveLength(1)
  })
})
