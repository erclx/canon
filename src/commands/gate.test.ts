import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateRecord, runGate } from '@/commands/gate'
import { type StageResult, summarize } from '@/gate/sequencer'
import type { Stage } from '@/gate/stages'
import { gitEnv } from '@/git/env'

const CLI = join(import.meta.dirname, '..', 'cli.ts')
const RUN_TIMEOUT_MS = 60_000

describe('canon gate run in a target', () => {
  let target: string

  beforeEach(async () => {
    target = realpathSync(mkdtempSync(join(tmpdir(), 'canon-gate-target-')))
    writeFileSync(
      join(target, 'package.json'),
      JSON.stringify({ name: 'target' }),
    )
    writeFileSync(join(target, 'README.md'), '# Target\n\nA plain line.\n')
    const git = { cwd: target, env: gitEnv(), extendEnv: false }
    await execa('git', ['init', '-q', '--initial-branch=main'], git)
    await execa('git', ['add', '-A'], git)
  })

  afterEach(() => {
    rmSync(target, { recursive: true, force: true })
  })

  it(
    'should check the working directory with the shared stages alone, skipping context with no folder',
    async () => {
      const result = await execa(
        process.execPath,
        [CLI, 'gate', 'run', '--all', '--json'],
        {
          cwd: target,
          env: { ...gitEnv(), CI: 'false' },
          extendEnv: false,
          reject: false,
          timeout: RUN_TIMEOUT_MS,
        },
      )
      const record = JSON.parse(result.stdout) as {
        root: string
        stages: { id: string; status: string }[]
      }

      expect(result.exitCode).toBe(0)
      expect(record.root).toBe(target)
      expect(record.stages.map((stage) => stage.id)).toEqual([
        'design-prose',
        'config',
        'device-classes',
        'context-citations',
        'canonical-records',
        'document-ceiling',
        'embedded-programs',
        'file-length',
        'comment-head-blocks',
        'comment-body-blocks',
        'comment-history',
        'comment-file-share',
        'markdown',
      ])
      expect(
        record.stages.find((stage) => stage.id === 'context-citations')?.status,
      ).toBe('skipped')
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should record a stage named by --skip as skipped by flag and run the rest',
    async () => {
      const result = await runGateIn(target, [
        '--all',
        '--json',
        '--skip',
        'markdown',
      ])
      const record = JSON.parse(result.stdout) as {
        stages: { id: string; status: string; failure?: string }[]
      }

      expect(result.exitCode).toBe(0)
      expect(record.stages.find((s) => s.id === 'markdown')?.status).toBe(
        'skipped',
      )
      expect(
        record.stages.find((s) => s.id === 'file-length')?.status,
      ).not.toBe('skipped')
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should refuse an unknown --skip id and list the valid ids',
    async () => {
      const result = await runGateIn(target, ['--all', '--skip', 'nonsense'])

      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('nonsense')
      expect(result.stderr).toContain('markdown')
    },
    RUN_TIMEOUT_MS,
  )
})

function runGateIn(cwd: string, args: string[]) {
  return execa(process.execPath, [CLI, 'gate', 'run', ...args], {
    cwd,
    env: { ...gitEnv(), CI: 'false' },
    extendEnv: false,
    reject: false,
    timeout: RUN_TIMEOUT_MS,
  })
}

function stageResult(overrides: Partial<StageResult> = {}): StageResult {
  return {
    id: 'tests',
    label: 'Tests',
    status: 'passed',
    emissions: [],
    ms: 10,
    ...overrides,
  }
}

function recordOf(results: StageResult[]) {
  return gateRecord({
    ok: !results.some((result) => result.status === 'failed'),
    root: '/tmp/gate-fixture',
    changed: { scoped: false, files: [] },
    remembered: false,
    summary: summarize(results),
    results,
  })
}

describe('a repeat of a passed run', () => {
  let root: string
  let ran: string[]
  let failure: string | undefined
  let unmeasured: string | undefined

  const counting: Stage = {
    id: 'counting',
    label: 'Counting',
    checks: [
      {
        kind: 'measure',
        measure: async () => {
          ran.push('counting')
          return { emissions: [], failure, unmeasured }
        },
      },
    ],
  }

  const git = (...args: string[]) =>
    execa('git', args, {
      cwd: root,
      env: {
        ...gitEnv(),
        GIT_AUTHOR_NAME: 'T',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 'T',
        GIT_COMMITTER_EMAIL: 't@example.com',
      },
      extendEnv: false,
    })

  const run = async (
    opts: Parameters<typeof runGate>[0] = {},
    project: { ci?: boolean; install?: string } = {},
  ): Promise<{ code: number; record: { [key: string]: unknown } }> => {
    const written: string[] = []
    const stdout = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk) => {
        written.push(String(chunk))
        return true
      })
    try {
      const code = await runGate(
        { json: true, ...opts },
        { root, install: root, ci: false, stages: [counting], ...project },
      )
      return { code, record: JSON.parse(written.join('')) }
    } finally {
      stdout.mockRestore()
    }
  }

  beforeEach(async () => {
    ran = []
    failure = undefined
    unmeasured = undefined
    root = realpathSync(mkdtempSync(join(tmpdir(), 'canon-gate-repeat-')))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'own' }))
    await git('init', '-q', '--initial-branch=main')
    await git('add', '--all')
    await git('commit', '-q', '-m', 'first')
    await git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should run no stage and mark the record remembered', async () => {
    const first = await run()
    const second = await run()

    expect(first.record.remembered).toBe(false)
    expect(second.code).toBe(0)
    expect(second.record).toMatchObject({
      ok: true,
      root,
      remembered: true,
      stages: [],
    })
    expect(ran).toHaveLength(1)
  })

  it('should run again after an edit', async () => {
    await run()
    writeFileSync(join(root, 'new.ts'), 'edited\n')
    const second = await run()

    expect(second.record.remembered).toBe(false)
    expect(ran).toHaveLength(2)
  })

  it('should run again once the merge base moves', async () => {
    await run()
    await git('commit', '-q', '--allow-empty', '-m', 'second')
    await git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    await run()

    expect(ran).toHaveLength(2)
  })

  it('should run again under --force and remember that pass', async () => {
    await run()
    const forced = await run({ force: true })
    const third = await run()

    expect(forced.record.remembered).toBe(false)
    expect(third.record.remembered).toBe(true)
    expect(ran).toHaveLength(2)
  })

  it('should forget an earlier pass when a forced run fails', async () => {
    await run()
    failure = 'broken'
    const forced = await run({ force: true })
    const third = await run()

    expect(forced.code).toBe(1)
    expect(third.code).toBe(1)
    expect(ran).toHaveLength(3)
  })

  it('should keep no pass from a run with an unmeasured stage', async () => {
    unmeasured = 'no input'
    await run()
    await run()

    expect(ran).toHaveLength(2)
  })

  it.each([
    ['--all', { all: true }, {}],
    ['--nested', { nested: true }, {}],
    ['--skip', { skip: ['counting'] }, {}],
    ['CI', {}, { ci: true }],
    ['the stages of another checkout', {}, { install: '/elsewhere/canon' }],
  ])(
    'should neither keep nor read a pass under %s',
    async (_, opts, project) => {
      await run(opts, project)
      const plain = await run()
      const again = await run(opts, project)

      expect(plain.record.remembered).toBe(false)
      expect(again.record.remembered).toBe(false)
    },
  )

  it('should run every time where no merge base resolves', async () => {
    await git('update-ref', '-d', 'refs/remotes/origin/main')
    await run()
    await run()

    expect(ran).toHaveLength(2)
  })
})

describe('the gate record', () => {
  it('should carry a failed stage output so a caller can name the failing test', () => {
    const record = recordOf([
      stageResult({
        status: 'failed',
        failure: 'Tests failed',
        emissions: [
          { kind: 'info', text: 'Waited 3s for the Tests stage' },
          { kind: 'output', text: ' FAIL  src/a.test.ts > breaks\n' },
        ],
      }),
    ])

    expect(record.stages[0].output).toBe(' FAIL  src/a.test.ts > breaks')
  })

  it('should keep only the last 200 lines of a failed stage output', () => {
    const text = Array.from(
      { length: 250 },
      (_, index) => `line ${index + 1}`,
    ).join('\n')

    const record = recordOf([
      stageResult({ status: 'failed', emissions: [{ kind: 'output', text }] }),
    ])

    const lines = record.stages[0].output?.split('\n') ?? []
    expect(lines).toHaveLength(200)
    expect(lines[0]).toBe('line 51')
    expect(lines[199]).toBe('line 250')
  })

  it('should carry no output on a passed stage', () => {
    const record = recordOf([
      stageResult({ emissions: [{ kind: 'output', text: 'all green' }] }),
    ])

    expect(record.stages[0].output).toBeUndefined()
  })
})
