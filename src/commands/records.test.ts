import {
  link,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  truncate,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const CLI = join(REPO_ROOT, 'src', 'cli.ts')
const RUN_TIMEOUT_MS = 30_000

async function runCli(args: string[], env: Record<string, string> = {}) {
  return execa(process.execPath, [CLI, ...args], {
    env,
    reject: false,
    timeout: RUN_TIMEOUT_MS,
  })
}

describe('canon records push', () => {
  let root: string
  let origin: string
  const OVERSIZED_BYTES = 30 * 1024 * 1024

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-push-'))
    origin = await mkdtemp(join(tmpdir(), 'canon-records-push-origin-'))
    const gitDir = join(root, '.canon', '.records.git')
    await mkdir(join(root, '.canon', 'design'), { recursive: true })
    await writeFile(join(root, '.canon', 'design', 'entry.md'), '# entry\n')

    const env = gitEnv()
    const options = { env, extendEnv: false }
    await execa('git', ['init', '-q', '--bare', origin], options)
    await execa('git', ['init', '-q', root], options)
    await execa('git', ['--git-dir', gitDir, 'init', '-q'], options)
    await execa(
      'git',
      ['--git-dir', gitDir, 'remote', 'add', 'origin', origin],
      options,
    )

    const shot = join(root, '.canon', 'design', 'shot.png')
    await writeFile(shot, '')
    await truncate(shot, OVERSIZED_BYTES)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(origin, { recursive: true, force: true })
  })

  it('should exit 0 with the skipped record in JSON and its path on stderr', async () => {
    const result = await runCli(['records', 'push', '--json', '--root', root])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      changed: 1,
      skipped: [{ path: 'design/shot.png', bytes: OVERSIZED_BYTES }],
    })
    expect(result.stderr).toContain('design/shot.png (30M)')
  })

  it('should name the skipped record in the human report', async () => {
    const result = await runCli(['records', 'push', '--root', root])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('design/shot.png (30M)')
  })

  it('should carry since when the push has been refused on a credential', async () => {
    await writeFile(
      join(root, '.canon', 'design', '.env'),
      `TOKEN=ghp_${'a'.repeat(36)}\n`,
    )

    const json = await runCli(['records', 'push', '--json', '--root', root])
    const text = await runCli(['records', 'push', '--root', root])

    expect(json.exitCode).toBe(1)
    const record = JSON.parse(json.stdout)
    expect(record).toMatchObject({
      ok: false,
      reason: 'unsafe-payload',
      overdue: false,
      blocked: [{ path: 'design/.env' }],
    })
    expect(Number.isNaN(Date.parse(record.refusedSince))).toBe(false)
    expect(text.stderr).toContain(
      `refused since ${record.refusedSince.slice(0, 10)}`,
    )
  })
})

describe('canon records prune-tmp', () => {
  let root: string
  const OLD = new Date('2026-01-01T12:00:00')

  async function writeOld(path: string): Promise<void> {
    const file = join(root, path)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, 'x')
    await utimes(file, OLD, OLD)
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-prune-'))
    await writeOld('.canon/tmp/free/a.md')
    await writeOld('.canon/tmp/held/a.md')
    await mkdir(join(root, '.canon', 'tasks'), { recursive: true })
    await writeFile(
      join(root, '.canon', 'tasks', 'v1.md'),
      'See `.canon/tmp/held/a.md`.\n',
    )
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should list an entry a record names apart and exit 2 on the rest', async () => {
    const result = await runCli([
      'records',
      'prune-tmp',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(2)
    expect(JSON.parse(result.stdout)).toMatchObject({
      candidates: [{ path: '.canon/tmp/free' }],
      cited: [{ path: '.canon/tmp/held', citedBy: ['.canon/tasks/v1.md'] }],
    })
  })

  it('should show what a removal frees beside the size', async () => {
    await writeOld('.canon/tmp/free/linked.js')
    await link(
      join(root, '.canon/tmp/free/linked.js'),
      join(root, 'elsewhere.js'),
    )
    const args = ['records', 'prune-tmp', '--root', root]

    const [table, json] = await Promise.all([
      runCli(args),
      runCli([...args, '--json']),
    ])

    expect(table.stderr).toMatch(/path +files +size +frees +newest/)
    expect(table.stderr).toMatch(/tmp\/free +2 +2B +1B +2026-01-01/)
    expect(JSON.parse(json.stdout)).toMatchObject({
      candidates: [{ path: '.canon/tmp/free', bytes: 2, freed: 1 }],
    })
  })

  it('should delete a named entry a record points at under --write', async () => {
    const result = await runCli([
      'records',
      'prune-tmp',
      '.canon/tmp/held',
      '--write',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      candidates: [],
      deleted: ['.canon/tmp/held'],
    })
    expect(await readdir(join(root, '.canon', 'tmp'))).toEqual(['free'])
  })

  it('should refuse a path that names no old entry', async () => {
    const result = await runCli([
      'records',
      'prune-tmp',
      '.canon/tmp/missing',
      '--write',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({ reason: 'no-unit' })
    expect(result.stderr).toContain('.canon/tmp/missing')
  })

  it('should tell a deleted entry a record names from one it kept', async () => {
    await writeOld('.canon/tmp/hooks/guard/gone')
    await writeOld('.canon/tmp/hooks/guard/stays')
    await writeFile(
      join(root, '.canon', 'tasks', 'v2.md'),
      '`.canon/tmp/hooks/guard/gone` and `.canon/tmp/hooks/guard/stays`\n',
    )

    const result = await runCli([
      'records',
      'prune-tmp',
      '.canon/tmp/hooks',
      '.canon/tmp/hooks/guard/gone',
      '--write',
      '--root',
      root,
    ])

    const [deleted, kept] = result.stderr.split('Named by a record, kept')
    expect(deleted).toContain('.canon/tmp/hooks/guard/gone')
    expect(deleted).not.toContain('.canon/tmp/hooks/guard/stays')
    expect(kept).toContain('.canon/tmp/hooks/guard/stays')
    expect(kept).not.toContain('.canon/tmp/hooks/guard/gone')
  })

  it('should exit 0 when every old entry is one a record names', async () => {
    await rm(join(root, '.canon', 'tmp', 'free'), { recursive: true })

    const result = await runCli(['records', 'prune-tmp', '--root', root])

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toMatch(/\.canon\/tmp\/held .*\.canon\/tasks\/v1\.md/)
  })
})

describe('canon records stale', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-stale-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should refuse memory as an unknown kind now the pen is retired', async () => {
    const result = await runCli([
      'records',
      'stale',
      'memory',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'unknown-kind',
    })
  })
})

describe('canon records stale canonical', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-stale-canonical-'))
    await execa('git', ['init', '-q', '--initial-branch=main'], { cwd: root })
    await execa(
      'git',
      [
        '-c',
        'user.email=test@example.com',
        '-c',
        'user.name=Test',
        'commit',
        '--allow-empty',
        '-q',
        '-m',
        'chore: init',
      ],
      { cwd: root },
    )
    await mkdir(join(root, 'canon'), { recursive: true })
    await writeFile(join(root, 'canon', 'REQUIREMENTS.md'), '# Requirements\n')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should write one JSON record naming each doc and exit 0', async () => {
    const result = await runCli([
      'records',
      'stale',
      'canonical',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      tagged: false,
      docs: [{ path: 'canon/REQUIREMENTS.md', reviewed: null }],
    })
  })

  it('should keep the human report off stdout', async () => {
    const result = await runCli([
      'records',
      'stale',
      'canonical',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('canon/REQUIREMENTS.md')
  })
})

describe('canon records validate plans', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-validate-'))
    await mkdir(join(root, '.canon', 'plans'), { recursive: true })
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should report an orphan fan-in member as fan-in-unmatched', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-a.md'),
      [
        '# Feature: A member',
        '',
        '**Constraints:**',
        '',
        '- Fan-in member of `feature-whole`.',
        '',
        '**Files to touch:**',
        '',
        '- `src/a.ts`: the change.',
        '',
      ].join('\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    const { findings } = JSON.parse(result.stdout) as {
      findings: { kind: string; record: string; subject: string }[]
    }
    expect(
      findings.filter(({ kind }) => kind === 'fan-in-unmatched'),
    ).toMatchObject([{ record: 'feature-a.md', subject: 'feature-whole' }])
  })

  it('should exit 0 on a plan whose questions carry no Evidence line', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-old.md'),
      [
        '# Feature: Old questions',
        '',
        '## Summary',
        '',
        '- The goal',
        '',
        '## Files to touch',
        '',
        '- `src/a.ts`: the change',
        '',
        '## Verification',
        '',
        '- It runs: `bun test`',
        '',
        '## Risks',
        '',
        'None identified.',
        '',
        '## Review focus',
        '',
        'None identified.',
        '',
        '## Questions',
        '',
        '1. Which check?',
        '   - Suggested: a validate verb, since it reports',
        '   - Answer:',
        '',
      ].join('\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      findings: unknown[]
      evidence: { kind: string; record: string }[]
    }
    expect(parsed.findings).toEqual([])
    expect(parsed.evidence).toMatchObject([
      { kind: 'evidence-missing', record: 'feature-old.md' },
    ])
  })

  it('should exit 0 on a plan whose review case names no handler', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-old.md'),
      [
        '# Feature: Unhandled case',
        '## Summary',
        '- The goal',
        '## Files to touch',
        '- `src/a.ts`: the change',
        '## Verification',
        '- It works: `bun run check`',
        '## Risks',
        'None identified.',
        '## Review focus',
        '- An empty list: prints nothing',
        '## Questions',
        'None identified.',
      ].join('\n\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      findings: [],
      coverage: [{ kind: 'case-unhandled', record: 'feature-old.md' }],
    })
  })

  it('should exit 0 on a plan whose outside tool has no source', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-old.md'),
      [
        '# Feature: Unsourced tool',
        '## Summary',
        '- The goal',
        '## Files to touch',
        '- `src/a.ts`: the change',
        '## Verification',
        '- It works: `bun run check`',
        '## Risks',
        'Claim it with `frameboard editing` first.',
        '## Review focus',
        'None identified.',
        '## Questions',
        'None identified.',
      ].join('\n\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      findings: [],
      coverage: [{ kind: 'source-unstated', subject: 'frameboard' }],
    })
  })

  describe('unread pages', () => {
    const SESSION = 'planner-1'
    const listing = (page: string): string =>
      [
        '# Feature: Unread page',
        '## Summary',
        '- The goal',
        '## Context read',
        `- \`${page}\`: settled the order`,
        '## Files to touch',
        '- `src/a.ts`: the change',
        '## Verification',
        '- It works: `bun run check`',
        '## Risks',
        'None identified.',
        '## Review focus',
        'None identified.',
        '## Questions',
        'None identified.',
      ].join('\n\n')

    beforeEach(async () => {
      await mkdir(join(root, 'canon', 'context'), { recursive: true })
      await writeFile(
        join(root, 'canon', 'context', 'take.md'),
        'A page line long enough that a session shown it must have read the page.\n',
      )
      for (const name of ['feature-a.md', 'feature-b.md']) {
        await writeFile(
          join(root, '.canon', 'plans', name),
          listing('canon/context/take.md'),
        )
      }
    })

    /** Validates as a session whose transcript shows no page, having written both plans. */
    async function validateAs(session: string, ...args: string[]) {
      const ledger = join(root, '.canon', 'tmp', 'hooks', 'plan-guard')
      const project = join(root, 'claude', 'projects', 'app')
      await mkdir(ledger, { recursive: true })
      await mkdir(project, { recursive: true })
      await writeFile(
        join(ledger, 'decisions.log'),
        '- pass planner_1 feature-a.md\n- pass planner_1 feature-b.md\n',
      )
      await writeFile(join(project, `${session}.jsonl`), '{}\n')
      return runCli(['records', 'validate', 'plans', '--root', root, ...args], {
        CLAUDE_CODE_SESSION_ID: session,
        CLAUDE_CONFIG_DIR: join(root, 'claude'),
      })
    }

    it('should report an unread page and exit 0', async () => {
      const result = await validateAs(SESSION, 'feature-a', '--json')

      expect(result.exitCode).toBe(0)
      expect(JSON.parse(result.stdout)).toMatchObject({
        findings: [],
        unread: [
          {
            kind: 'context-unread',
            record: 'feature-a.md',
            subject: 'canon/context/take.md',
          },
        ],
      })
    })

    it('should print one line for every plan it could not compare', async () => {
      const result = await validateAs('someone-else')

      expect(result.exitCode).toBe(0)
      const lines = result.stderr
        .split('\n')
        .filter((line) => line.includes('another session wrote'))
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('2 plans')
    })
  })

  it('should exit 0 on a plan missing structure criteria alone', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-old.md'),
      [
        '# Feature: Old shape',
        '',
        '## Summary',
        '',
        '- The goal',
        '',
        '**Files to touch:**',
        '',
        '- `src/a.ts`: the change',
        '',
        '**Verification:**',
        '',
        '- `bun test`',
        '',
        '**Risks:**',
        '',
        'None identified.',
        '',
        '**Review focus:**',
        '',
        'None identified.',
        '',
        '**Questions:**',
        '',
        'None identified.',
        '',
      ].join('\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      findings: unknown[]
      structure: { criterion: string }[]
    }
    expect(parsed.findings).toEqual([])
    expect(parsed.structure).toHaveLength(5)
  })

  it('should narrow both arrays to the record named', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-a.md'),
      '# Feature: A\n\n**Risks:**\n',
    )
    await writeFile(
      join(root, '.canon', 'plans', 'feature-b.md'),
      '# Feature: B\n\n**Risks:**\n',
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      'feature-b',
      '--json',
      '--root',
      root,
    ])

    const parsed = JSON.parse(result.stdout) as {
      records: number
      findings: { record: string }[]
      structure: { record: string }[]
    }
    expect(parsed.records).toBe(1)
    expect(
      [...parsed.findings, ...parsed.structure].map(({ record }) => record),
    ).toContain('feature-b.md')
    expect(
      [...parsed.findings, ...parsed.structure].every(
        ({ record }) => record === 'feature-b.md',
      ),
    ).toBe(true)
  })

  it('should keep the cross-plan findings when the record carries .md', async () => {
    await writeFile(
      join(root, '.canon', 'plans', 'feature-a.md'),
      [
        '# Feature: A member',
        '',
        '## Constraints',
        '',
        '- Fan-in member of `feature-whole`.',
        '',
      ].join('\n'),
    )

    const result = await runCli([
      'records',
      'validate',
      'plans',
      'feature-a.md',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(2)
    const { findings } = JSON.parse(result.stdout) as {
      findings: { kind: string; record: string }[]
    }
    expect(
      findings.filter(({ kind }) => kind === 'fan-in-unmatched'),
    ).toMatchObject([{ record: 'feature-a.md' }])
  })

  it('should refuse a record the folder does not hold', async () => {
    const result = await runCli([
      'records',
      'validate',
      'plans',
      'feature-absent',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      reason: 'no-record',
    })
  })

  it('should carry no length field on the plans record', async () => {
    const result = await runCli([
      'records',
      'validate',
      'plans',
      '--json',
      '--root',
      root,
    ])

    expect(JSON.parse(result.stdout)).not.toHaveProperty('length')
  })
})

describe('canon records validate sessions', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-validate-sessions-'))
    await mkdir(join(root, '.canon', 'dispatch'), { recursive: true })
    await writeFile(
      join(root, '.canon', 'dispatch', 'session-orchestrator.md'),
      `# Session map\n\n${Array.from({ length: 400 }, () => 'word').join(' ')}\n`,
    )
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should exit 0 on a map over the cap and carry its count', async () => {
    const result = await runCli([
      'records',
      'validate',
      'sessions',
      '--json',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      kind: 'sessions',
      findings: [],
      length: [
        { record: 'session-orchestrator.md', words: 400, cap: 350, over: true },
      ],
    })
  })

  it('should name the count against the cap in the human report', async () => {
    const result = await runCli([
      'records',
      'validate',
      'sessions',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toContain('session-orchestrator.md: 400 of 350 words')
  })
})

describe('canon records validate preferences', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-records-validate-preferences-'))
    await mkdir(join(root, '.canon', 'dispatch'), { recursive: true })
    await writeFile(
      join(root, '.canon', 'dispatch', 'preferences.md'),
      `# Operator preferences\n\n${Array.from({ length: 200 }, () => 'word').join(' ')}\n`,
    )
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should exit 0 on a file past the cap and name its count', async () => {
    const result = await runCli([
      'records',
      'validate',
      'preferences',
      '--root',
      root,
    ])

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toContain('preferences.md: 200 of 150 words')
  })
})
