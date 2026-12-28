import { execa } from 'execa'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  checkReply,
  parseStopPayload,
  readTurnLines,
  type ReplyCheckInputs,
  type RosterSession,
  writtenPaths,
} from '@/hooks/reply-check'
import { formatMissing } from '@/hooks/reply-links'

const ROOT = '/main'
const WORKTREE = '/main/.claude/worktrees/demo'
const REVIEWER: RosterSession = {
  name: 'Review of PR 42',
  sessionId: '631880bb-5e1b-4a01-a360-b4d28698a4ac',
}

const ORCHESTRATOR: RosterSession = {
  name: 'orchestrator-canon',
  sessionId: 'ac740c2e-f2f8-4056-86f0-f1711b41c410',
}
const LAUNCH_PROMPT = [
  '```text',
  '/canon:auto-ship .canon/plans/feature-demo.md',
  `Controller: ${ORCHESTRATOR.sessionId}`,
  '```',
].join('\n')

/** Builds the inputs a case varies, with a disk holding nothing and an empty roster. */
function inputs(overrides: Partial<ReplyCheckInputs> = {}): ReplyCheckInputs {
  return {
    root: ROOT,
    worktree: ROOT,
    isLinked: false,
    written: [],
    session: undefined,
    exists: () => false,
    roster: () => Promise.resolve([]),
    ...overrides,
  }
}

const writeLine = (path: string, name = 'Write'): string =>
  JSON.stringify({
    message: {
      content: [{ input: { file_path: path }, name, type: 'tool_use' }],
    },
    type: 'assistant',
  })

const promptLine = (promptId: string): string =>
  JSON.stringify({ promptId, type: 'user' })

describe('checkReply', () => {
  describe('written paths', () => {
    it('should flag a written file the reply leaves out', async () => {
      const check = await checkReply(
        'Done.',
        inputs({ written: ['/main/src/a.ts'] }),
      )

      expect(check.ok).toBe(false)
      expect(check.findings).toEqual([
        { kind: 'unnamed-write', path: '/main/src/a.ts', expected: 'a.ts' },
      ])
    })

    it('should pass a written file the reply names by basename', async () => {
      const check = await checkReply(
        'Updated a.ts.',
        inputs({ written: ['/main/src/a.ts'] }),
      )

      expect(check).toEqual({ ok: true, findings: [] })
    })

    it('should require the full path when two written paths share a basename', async () => {
      const check = await checkReply(
        'Wrote index.md and /main/docs/index.md.',
        inputs({ written: ['/main/docs/index.md', '/main/wiki/index.md'] }),
      )

      expect(check.findings).toEqual([
        {
          kind: 'unnamed-write',
          path: '/main/wiki/index.md',
          expected: '/main/wiki/index.md',
        },
      ])
    })

    it('should flag a worktree write named only in relative form, with its absolute path', async () => {
      const written = `${WORKTREE}/src/hooks/reply-check.ts`
      const check = await checkReply(
        'Wrote src/hooks/reply-check.ts.',
        inputs({ written: [written] }),
      )

      expect(check.findings).toEqual([
        { kind: 'unnamed-write', path: written, expected: written },
      ])
      expect(check.message).toContain(
        `${written} (a linked worktree path, so name it in this absolute form)`,
      )
    })

    it('should pass a worktree write the reply names in absolute form', async () => {
      const written = `${WORKTREE}/src/a.ts`
      const check = await checkReply(
        `**Modified:**\n${written}`,
        inputs({ written: [written] }),
      )

      expect(check.ok).toBe(true)
    })

    it.each([
      ['a system temp file', '/tmp/claude-1000/notes.md'],
      ['a file under the home folder', '/home/dev/.claude/jobs/1/out.md'],
      ['a file beside the project sharing its prefix', '/main-old/src/a.ts'],
      ['a scratch file', '/main/.canon/tmp/demo/draft.md'],
      [
        'a scratch file in a linked worktree',
        `${WORKTREE}/.canon/tmp/demo/draft.md`,
      ],
    ])('should pass %s the reply leaves out', async (_, written) => {
      const check = await checkReply('Done.', inputs({ written: [written] }))

      expect(check).toEqual({ ok: true, findings: [] })
    })

    it('should flag a file in a project that itself sits under a scratch folder', async () => {
      const root = '/main/.canon/tmp/sandbox'
      const check = await checkReply(
        'Done.',
        inputs({ root, worktree: root, written: [`${root}/a.ts`] }),
      )

      expect(check.findings).toEqual([
        { kind: 'unnamed-write', path: `${root}/a.ts`, expected: 'a.ts' },
      ])
    })

    it('should require the absolute path of a write in a worktree outside the main root', async () => {
      const written = '/trees/demo/src/a.ts'
      const check = await checkReply(
        'Wrote src/a.ts.',
        inputs({
          worktree: '/trees/demo',
          isLinked: true,
          written: [written],
        }),
      )

      expect(check.findings).toEqual([
        { kind: 'unnamed-write', path: written, expected: written },
      ])
      expect(check.message).toContain(
        `${written} (a linked worktree path, so name it in this absolute form)`,
      )
    })

    it('should pass a submodule file on its basename', async () => {
      const check = await checkReply(
        'Wrote a.ts.',
        inputs({
          root: '/main/.git/modules/sub',
          worktree: '/main/sub',
          written: ['/main/sub/a.ts'],
        }),
      )

      expect(check).toEqual({ ok: true, findings: [] })
    })

    it('should pass a project file on its basename when a scratch file shares it', async () => {
      const check = await checkReply(
        'Wrote index.md.',
        inputs({
          written: ['/main/.canon/tmp/demo/index.md', '/main/docs/index.md'],
        }),
      )

      expect(check.ok).toBe(true)
    })
  })

  describe('links', () => {
    it('should flag a link to a missing path with the text reply-links gave', async () => {
      const check = await checkReply('See [it](src/gone.ts).', inputs())

      expect(check.findings).toEqual([
        {
          kind: 'missing-link',
          destination: 'src/gone.ts',
          path: '/main/src/gone.ts',
        },
      ])
      expect(check.message).toContain(
        formatMissing([
          { destination: 'src/gone.ts', path: '/main/src/gone.ts' },
        ]),
      )
    })

    it('should pass a link that resolves on disk', async () => {
      const check = await checkReply(
        'See [it](src/real.ts).',
        inputs({ exists: (path) => path === '/main/src/real.ts' }),
      )

      expect(check.ok).toBe(true)
    })
  })

  describe('sessions', () => {
    it('should flag a live session named by its id alone', async () => {
      const check = await checkReply(
        'Launched 631880bb for the review.',
        inputs({ roster: () => Promise.resolve([REVIEWER]) }),
      )

      expect(check.findings).toEqual([
        { kind: 'bare-session', id: '631880bb', name: 'Review of PR 42' },
      ])
      expect(check.message).toContain('- 631880bb is Review of PR 42')
    })

    it('should pass a reply naming the session anywhere', async () => {
      const check = await checkReply(
        '## review of pr 42\n\nStop it with `claude rm 631880bb`.',
        inputs({ roster: () => Promise.resolve([REVIEWER]) }),
      )

      expect(check.ok).toBe(true)
    })

    it('should pass an id sitting inside a path', async () => {
      const check = await checkReply(
        'Wrote ~/.claude/jobs/631880bb/tmp/out.md.',
        inputs({ roster: () => Promise.resolve([REVIEWER]) }),
      )

      expect(check.ok).toBe(true)
    })

    it('should never read the roster for a reply with no 8-character token', async () => {
      let reads = 0
      const check = await checkReply(
        'Merged at 5eb04ba44 in PR 3144.',
        inputs({
          roster: () => {
            reads++
            return Promise.resolve([REVIEWER])
          },
        }),
      )

      expect(check.ok).toBe(true)
      expect(reads).toBe(0)
    })

    it('should name the session check unchecked when the roster cannot be read', async () => {
      const check = await checkReply(
        'Launched 631880bb.',
        inputs({ roster: () => Promise.resolve(undefined) }),
      )

      expect(check.ok).toBe(true)
      expect(check.unchecked).toEqual(['sessions'])
    })
  })

  describe('launch prompts', () => {
    // The name stands in each reply, so the session check stays quiet.
    const said = (block: string): string =>
      `From orchestrator-canon:\n\n${block}`

    const fromOrchestrator = inputs({
      session: ORCHESTRATOR.sessionId,
      roster: () => Promise.resolve([ORCHESTRATOR, REVIEWER]),
    })

    it.each([
      ['a Controller line', LAUNCH_PROMPT],
      [
        'the longer form',
        `\`\`\`\nRun /canon:role-planner. Your controller is the session whose sessionId is ${ORCHESTRATOR.sessionId}. Plan it.\n\`\`\``,
      ],
    ])(
      'should flag a fenced block naming a controller by %s',
      async (_, block) => {
        const check = await checkReply(said(block), fromOrchestrator)

        expect(check.ok).toBe(false)
        expect(check.findings).toEqual([{ kind: 'launch-prompt' }])
        expect(check.message).toContain('.canon/dispatch/prompts.md')
      },
    )

    it.each([
      ['a resume command', '```\n/canon:role-orchestrator resume\n```'],
      [
        'a launch command with no controller',
        '```\n/canon:auto-ship .canon/plans/feature-demo.md\n```',
      ],
      [
        'a prompts add command',
        `\`\`\`bash\ncanon dispatch prompts add --controller ${ORCHESTRATOR.sessionId}\n\`\`\``,
      ],
      [
        'a Controller line outside a fence',
        `Controller: ${ORCHESTRATOR.sessionId}`,
      ],
    ])('should pass %s', async (_, block) => {
      const check = await checkReply(said(block), fromOrchestrator)

      expect(check).toEqual({ ok: true, findings: [] })
    })

    it.each([
      ['a session that is no orchestrator', REVIEWER.sessionId],
      ['a payload with no session id', undefined],
    ])('should pass a launch prompt from %s', async (_, session) => {
      const check = await checkReply(
        said(LAUNCH_PROMPT),
        inputs({
          session,
          roster: () => Promise.resolve([ORCHESTRATOR, REVIEWER]),
        }),
      )

      expect(check).toEqual({ ok: true, findings: [] })
    })

    it('should name the launch prompt check unchecked when the roster cannot be read', async () => {
      const check = await checkReply(
        said(LAUNCH_PROMPT),
        inputs({
          session: ORCHESTRATOR.sessionId,
          roster: () => Promise.resolve(undefined),
        }),
      )

      expect(check.findings).toEqual([])
      expect(check.unchecked).toEqual(['sessions', 'launch-prompt'])
      expect(check.message).toContain('The launch prompt check did not run')
    })
  })

  it('should carry three findings in one message', async () => {
    const check = await checkReply(
      'Launched 631880bb. See [it](src/gone.ts).',
      inputs({
        written: ['/main/src/a.ts'],
        roster: () => Promise.resolve([REVIEWER]),
      }),
    )

    expect(check.findings.map((finding) => finding.kind)).toEqual([
      'unnamed-write',
      'missing-link',
      'bare-session',
    ])
    expect(check.message).toContain('did not name:\n- /main/src/a.ts')
    expect(check.message).toContain('- src/gone.ts')
    expect(check.message).toContain('- 631880bb is Review of PR 42')
    expect(check.message?.match(/fires once/g)).toHaveLength(1)
  })
})

describe('parseStopPayload', () => {
  it('should read the fields a Stop payload carries', () => {
    expect(
      parseStopPayload(
        JSON.stringify({
          cwd: '/main',
          hook_event_name: 'Stop',
          last_assistant_message: 'Done.',
          prompt_id: 'p1',
          session_id: 's1',
          stop_hook_active: true,
          transcript_path: '/t.jsonl',
        }),
      ),
    ).toEqual({
      active: true,
      cwd: '/main',
      event: 'Stop',
      promptId: 'p1',
      reply: 'Done.',
      sessionId: 's1',
      transcriptPath: '/t.jsonl',
    })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['a JSON value that is not an object', '[1]'],
  ])('should refuse %s', (_, text) => {
    expect(parseStopPayload(text)).toBeUndefined()
  })
})

describe('writtenPaths', () => {
  it('should collect each Write, Edit, and MultiEdit path once, sorted', () => {
    const lines = [
      promptLine('p1'),
      writeLine('/main/b.ts', 'Edit'),
      writeLine('/main/a.ts'),
      writeLine('/main/b.ts', 'MultiEdit'),
      writeLine('/main/c.ts', 'Read'),
      'not json',
    ]

    expect(writtenPaths(lines)).toEqual(['/main/a.ts', '/main/b.ts'])
  })
})

describe('readTurnLines', () => {
  let dir: string

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'reply-check-'))
  })

  afterAll(() => {
    rmSync(dir, { force: true, recursive: true })
  })

  const transcript = (name: string, lines: readonly string[]): string => {
    const path = join(dir, name)
    writeFileSync(path, `${lines.join('\n')}\n`)
    return path
  }

  it('should start at the first line stamped with the prompt id', () => {
    const path = transcript('turn.jsonl', [
      promptLine('p0'),
      writeLine('/main/old.ts'),
      promptLine('p1'),
      writeLine('/main/new.ts'),
      promptLine('p1'),
    ])

    expect(readTurnLines(path, 'p1')).toEqual([
      promptLine('p1'),
      writeLine('/main/new.ts'),
      promptLine('p1'),
    ])
  })

  it('should read the same lines when chunks split them', () => {
    const lines = [
      promptLine('p0'),
      writeLine('/main/old.ts'),
      promptLine('p1'),
      writeLine('/main/ünïcode.ts'),
    ]
    const path = transcript('chunked.jsonl', lines)

    expect(readTurnLines(path, 'p1', 7)).toEqual(lines.slice(2))
  })

  it('should return undefined for a prompt id the transcript never stamps', () => {
    const path = transcript('absent.jsonl', [promptLine('p0')])

    expect(readTurnLines(path, 'p1')).toBeUndefined()
  })

  it('should return undefined for a file that does not exist', () => {
    expect(readTurnLines(join(dir, 'nowhere.jsonl'), 'p1')).toBeUndefined()
  })
})

describe('canon hooks reply-check', () => {
  const CLI = join(import.meta.dirname, '../cli.ts')
  let dir: string

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'reply-check-cli-')))
    writeFileSync(
      join(dir, 'turn.jsonl'),
      `${[promptLine('p1'), writeLine(join(dir, 'written.ts'))].join('\n')}\n`,
    )
  })

  afterAll(() => {
    rmSync(dir, { force: true, recursive: true })
  })

  const stop = (reply: string, fields: Record<string, unknown> = {}) =>
    JSON.stringify({
      cwd: dir,
      hook_event_name: 'Stop',
      last_assistant_message: reply,
      prompt_id: 'p1',
      stop_hook_active: false,
      transcript_path: join(dir, 'turn.jsonl'),
      ...fields,
    })

  const verb = (input: string) =>
    execa('bun', [CLI, 'hooks', 'reply-check', '--json', '--root', dir], {
      cwd: dir,
      input,
      reject: false,
    })

  it('should flag an unnamed write from the turn and a missing link in one record', async () => {
    const result = await verb(stop('See [it](gone.md).'))

    const record = JSON.parse(result.stdout)
    expect(record.ok).toBe(false)
    expect(
      record.findings.map((finding: { kind: string }) => finding.kind),
    ).toEqual(['unnamed-write', 'missing-link'])
    expect(result.stderr).toContain(join(dir, 'written.ts'))
    expect(result.exitCode).toBe(1)
  })

  it('should pass a reply naming the write and linking nothing missing', async () => {
    const result = await verb(stop('Wrote written.ts.'))

    expect(JSON.parse(result.stdout)).toEqual({ ok: true, findings: [] })
    expect(result.exitCode).toBe(0)
  })

  it('should skip a write outside the working tree the payload names', async () => {
    const elsewhere = join(dir, 'elsewhere')
    mkdirSync(elsewhere)

    const result = await execa(
      'bun',
      [CLI, 'hooks', 'reply-check', '--json', '--root', elsewhere],
      {
        cwd: dir,
        input: stop('Done.', { cwd: elsewhere }),
        reject: false,
      },
    )

    expect(JSON.parse(result.stdout)).toEqual({ ok: true, findings: [] })
    expect(result.exitCode).toBe(0)
  })

  it('should require an absolute path from a payload in an outside worktree', async () => {
    const repo = join(dir, 'repo')
    const tree = join(dir, 'tree')
    const git = (...args: string[]) =>
      execa('git', args, { env: gitEnv(), extendEnv: false })
    await git('init', '--quiet', repo)
    await git('-C', repo, 'config', 'user.email', 't@e')
    await git('-C', repo, 'config', 'user.name', 't')
    await git('-C', repo, 'commit', '--quiet', '--allow-empty', '-m', 'init')
    await git('-C', repo, 'worktree', 'add', '--quiet', tree)
    const transcript = join(dir, 'tree.jsonl')
    writeFileSync(
      transcript,
      `${[promptLine('p1'), writeLine(join(tree, 'a.ts'))].join('\n')}\n`,
    )

    const result = await execa(
      'bun',
      [CLI, 'hooks', 'reply-check', '--json', '--root', repo],
      {
        cwd: dir,
        input: stop('Wrote a.ts.', { cwd: tree, transcript_path: transcript }),
        reject: false,
      },
    )

    expect(JSON.parse(result.stdout).findings).toEqual([
      {
        kind: 'unnamed-write',
        path: join(tree, 'a.ts'),
        expected: join(tree, 'a.ts'),
      },
    ])
  })

  it('should pass the continuation without checking', async () => {
    const result = await verb(stop(LAUNCH_PROMPT, { stop_hook_active: true }))

    expect(JSON.parse(result.stdout)).toEqual({ ok: true, findings: [] })
    expect(result.exitCode).toBe(0)
  })

  it('should refuse a payload that is not a JSON object', async () => {
    const result = await verb('not json')

    expect(JSON.parse(result.stdout).reason).toBe('unparsed')
    expect(result.stderr).toContain('not a JSON object')
    expect(result.exitCode).toBe(1)
  })
})
