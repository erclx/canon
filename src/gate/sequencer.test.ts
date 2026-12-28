import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type CommandResult,
  type Measure,
  type RunCommand,
  seedEntryCount,
} from '@/gate/measures'
import { PROJECT_ROOT } from '@/roots/project'
import {
  cliEntry,
  collectChangedFiles,
  commandRunner,
  exitCodeFor,
  type GateContext,
  hasChanged,
  parseChangedLines,
  parsePressure,
  readChangedLines,
  runStage,
  runStages,
  summarize,
} from '@/gate/sequencer'
import { type Stage, STAGES } from '@/gate/stages'
import { machineLockPath } from '@/gate/suite-lock'
import { SYSTEM_PROBES } from '@/sessions/live'

function result(overrides: Partial<CommandResult> = {}): CommandResult {
  return { exitCode: 0, stdout: '', stderr: '', all: '', ...overrides }
}

/**
 * A runner scripted by the joined argument vector, so a case says what one
 * command answers and every other command reports a clean run.
 */
function runnerFor(
  answers: Record<string, CommandResult> = {},
  seen?: string[],
): RunCommand {
  return async (argv) => {
    const key = argv.join(' ')
    seen?.push(key)
    return answers[key] ?? result()
  }
}

function contextWith(overrides: Partial<GateContext> = {}): GateContext {
  return {
    root: '/tmp/gate-fixture',
    ci: false,
    run: runnerFor(),
    cli: runnerFor(),
    ...overrides,
  }
}

function measuring(report: Awaited<ReturnType<Measure>>): Measure {
  return async () => report
}

function stage(id: string, overrides: Partial<Stage> = {}): Stage {
  return {
    id,
    label: id,
    checks: [{ kind: 'command', argv: ['true', id], failure: `${id} failed` }],
    success: `${id} clean`,
    ...overrides,
  }
}

describe('stage ordering', () => {
  it('should run every stage in table order', async () => {
    const seen: string[] = []
    const ctx = contextWith({ run: runnerFor({}, seen) })

    await runStages([stage('first'), stage('second')], ctx)

    expect(seen).toEqual(['true first', 'true second'])
  })

  it('should run the stage after one that found a fact', async () => {
    const seen: string[] = []
    const ctx = contextWith({
      run: runnerFor({ 'true first': result({ exitCode: 1 }) }, seen),
    })

    const results = await runStages([stage('first'), stage('second')], ctx)

    expect(results.map((entry) => [entry.id, entry.status])).toEqual([
      ['first', 'failed'],
      ['second', 'passed'],
    ])
    expect(seen).toEqual(['true first', 'true second'])
  })

  it('should record every failing stage when two fail', async () => {
    const ctx = contextWith({
      run: runnerFor({
        'true first': result({ exitCode: 1 }),
        'true third': result({ exitCode: 1 }),
      }),
    })

    const results = await runStages(
      [stage('first'), stage('second'), stage('third')],
      ctx,
    )

    expect(
      results.filter((entry) => entry.status === 'failed').map((e) => e.id),
    ).toEqual(['first', 'third'])
    expect(exitCodeFor(results)).toBe(1)
  })

  it('should hold the tests stage behind a failure and name why', async () => {
    const seen: string[] = []
    const ctx = contextWith({
      run: runnerFor({ 'true first': result({ exitCode: 1 }) }, seen),
    })

    const results = await runStages([stage('first'), stage('tests')], ctx)

    const held = results[1]
    expect(held.status).toBe('skipped')
    expect(held.emissions).toEqual([
      { kind: 'info', text: 'Held, the first stage failed' },
    ])
    expect(seen).toEqual(['true first'])
  })

  it('should run the tests stage when every earlier stage passes', async () => {
    const results = await runStages(
      [stage('first'), stage('tests')],
      contextWith(),
    )

    expect(results.map((entry) => entry.status)).toEqual(['passed', 'passed'])
  })

  it('should report the failing stage remedy rather than a bare exit code', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true first': result({ exitCode: 1 }) }),
    })

    const results = await runStages([stage('first')], ctx)

    expect(results[0].failure).toBe('first failed')
  })

  it('should carry a duration on every stage result', async () => {
    const outcome = await runStage(stage('timed'), contextWith())

    expect(outcome.ms).toBeGreaterThanOrEqual(0)
  })
})

describe('changed-file scoping', () => {
  it('should skip a stage the changed set carries nothing for', async () => {
    const ctx = contextWith({ changed: ['docs/index.md'] })

    const outcome = await runStage(
      stage('shell', { scope: /\.sh$/, skipped: 'Skipped, no shell changes' }),
      ctx,
    )

    expect(outcome.status).toBe('skipped')
  })

  it('should run a stage the changed set carries a match for', async () => {
    const ctx = contextWith({ changed: ['scripts/core/thing.sh'] })

    const outcome = await runStage(stage('shell', { scope: /\.sh$/ }), ctx)

    expect(outcome.status).toBe('passed')
  })

  it('should run every scoped stage when scoping is off', () => {
    expect(hasChanged(/\.sh$/, undefined)).toBe(true)
  })

  it('should say what a skipped stage did not read', async () => {
    const ctx = contextWith({ changed: ['docs/index.md'] })

    const outcome = await runStage(
      stage('shell', { scope: /\.sh$/, skipped: 'Skipped, no shell changes' }),
      ctx,
    )

    expect(outcome.emissions).toEqual([
      { kind: 'info', text: 'Skipped, no shell changes' },
    ])
  })
})

describe('a stage whose input the project does not carry', () => {
  it('should skip with the reason the stage gives, running no check', async () => {
    const seen: string[] = []
    const ctx = contextWith({ cli: runnerFor({}, seen) })

    const outcome = await runStage(
      stage('context', {
        absent: (root) => `nothing under ${root}`,
        checks: [{ kind: 'cli', argv: ['context', 'audit'], failure: 'x' }],
      }),
      ctx,
    )

    expect(outcome.status).toBe('skipped')
    expect(outcome.emissions).toEqual([
      { kind: 'info', text: 'nothing under /tmp/gate-fixture' },
    ])
    expect(seen).toEqual([])
  })

  it('should run the stage where the project carries the input', async () => {
    const outcome = await runStage(
      stage('context', { absent: () => undefined }),
      contextWith(),
    )

    expect(outcome.status).toBe('passed')
  })

  it('should hand the changed set to a stage deciding whether it has work', async () => {
    const outcome = await runStage(
      stage('tests', {
        absent: (_root, changed) => `${changed?.length} changed`,
      }),
      contextWith({ changed: ['src/a.ts', 'src/b.ts'] }),
    )

    expect(outcome.emissions).toEqual([{ kind: 'info', text: '2 changed' }])
  })
})

describe('the CLI a stage spawns', () => {
  let root: string

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("should spawn the checked checkout's own CLI in a canon checkout", () => {
    root = mkdtempSync(join(tmpdir(), 'canon-cli-entry-'))
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: '@erclx/canon' }),
    )
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'cli.ts'), '')

    expect(cliEntry(root)).toBe(join(root, 'src', 'cli.ts'))
  })

  it("should spawn this install's CLI in a project with another name", () => {
    root = mkdtempSync(join(tmpdir(), 'canon-cli-entry-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app' }))

    expect(cliEntry(root)).toBe(join(PROJECT_ROOT, 'src', 'cli.ts'))
  })
})

describe('a CLI check whose arguments depend on the root', () => {
  it('should build the arguments from the project being checked', async () => {
    const seen: string[] = []
    const ctx = contextWith({ cli: runnerFor({}, seen) })

    await runStage(
      stage('context', {
        checks: [
          {
            kind: 'cli',
            argv: (root) => ['context', 'audit', root],
            failure: 'x',
          },
        ],
      }),
      ctx,
    )

    expect(seen).toEqual(['context audit /tmp/gate-fixture'])
  })
})

describe('a command check narrowed by the changed set', () => {
  function narrowing(): Stage {
    return stage('tests', {
      checks: [
        {
          kind: 'command',
          argv: ['suite', 'all'],
          changedArgv: (changed) => ['suite', 'related', ...changed],
          failure: 'tests failed',
        },
      ],
    })
  }

  it('should run the argv built from the changed set when scoping is on', async () => {
    const seen: string[] = []
    const ctx = contextWith({
      changed: ['src/a.ts', 'src/b.ts'],
      run: runnerFor({}, seen),
    })

    await runStage(narrowing(), ctx)

    expect(seen).toEqual(['suite related src/a.ts src/b.ts'])
  })

  it('should run the fixed argv when scoping is off', async () => {
    const seen: string[] = []
    const ctx = contextWith({ run: runnerFor({}, seen) })

    await runStage(narrowing(), ctx)

    expect(seen).toEqual(['suite all'])
  })
})

describe('a command check carrying a scoped note', () => {
  const NOTE = 'Browser suites were left out, so run them by hand'

  function noting(): Stage {
    return stage('tests', {
      checks: [
        {
          kind: 'command',
          argv: ['suite', 'all'],
          changedArgv: (changed) =>
            changed.includes('package.json')
              ? ['suite', 'all']
              : ['suite', 'related', ...changed],
          scopedNote: NOTE,
          failure: 'tests failed',
        },
      ],
    })
  }

  function infoLines(emissions: readonly { kind: string; text: string }[]) {
    return emissions
      .filter((emission) => emission.kind === 'info')
      .map((emission) => emission.text)
  }

  it('should print the note when the check ran its changed-set argv', async () => {
    const ctx = contextWith({ changed: ['src/a.ts'] })

    const outcome = await runStage(noting(), ctx)

    expect(infoLines(outcome.emissions)).toContain(NOTE)
  })

  it('should print no note when scoping is off', async () => {
    const outcome = await runStage(noting(), contextWith())

    expect(infoLines(outcome.emissions)).not.toContain(NOTE)
  })

  it('should print no note when the changed set widened to the full argv', async () => {
    const ctx = contextWith({ changed: ['src/a.ts', 'package.json'] })

    const outcome = await runStage(noting(), ctx)

    expect(infoLines(outcome.emissions)).not.toContain(NOTE)
  })
})

describe('a stage holding a machine lock', () => {
  const lockPath = () => machineLockPath('suite')

  /** A holder this test process answers for, so the lock reads it as live. */
  function placeLiveHolder(root: string): void {
    mkdirSync(dirname(lockPath()), { recursive: true })
    writeFileSync(
      lockPath(),
      JSON.stringify({
        pid: process.pid,
        procStart: SYSTEM_PROBES.procStartOf(process.pid) ?? undefined,
        root,
      }),
    )
  }

  function probing(seen: boolean[]): Measure {
    return async () => {
      seen.push(existsSync(lockPath()))
      return { emissions: [] }
    }
  }

  afterEach(() => {
    rmSync(dirname(lockPath()), { recursive: true, force: true })
  })

  it('should hold the lock while its checks run', async () => {
    const seen: boolean[] = []

    await runStage(
      stage('suite', {
        lock: 'suite',
        checks: [{ kind: 'measure', measure: probing(seen) }],
      }),
      contextWith(),
    )

    expect(seen).toEqual([true])
  })

  it('should release the lock once its checks finish', async () => {
    await runStage(stage('suite', { lock: 'suite' }), contextWith())

    expect(existsSync(lockPath())).toBe(false)
  })

  it('should release the lock when a check fails', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true suite': result({ exitCode: 1 }) }),
    })

    const outcome = await runStage(stage('suite', { lock: 'suite' }), ctx)

    expect(outcome.status).toBe('failed')
    expect(existsSync(lockPath())).toBe(false)
  })

  it('should release the lock when a check throws', async () => {
    const throwing: Measure = () => Promise.reject(new Error('spawn failed'))

    const running = runStage(
      stage('suite', {
        lock: 'suite',
        checks: [{ kind: 'measure', measure: throwing }],
      }),
      contextWith(),
    )

    await expect(running).rejects.toThrow('spawn failed')
    expect(existsSync(lockPath())).toBe(false)
  })

  it('should not queue a stage the changed set skips', async () => {
    placeLiveHolder('/worktrees/other')

    const outcome = await runStage(
      stage('suite', { lock: 'suite', scope: /\.ts$/ }),
      contextWith({ changed: ['docs/index.md'] }),
    )

    expect(outcome.status).toBe('skipped')
    expect(readFileSync(lockPath(), 'utf8')).toContain('/worktrees/other')
  })

  it('should not take the lock under CI', async () => {
    placeLiveHolder('/worktrees/other')

    const outcome = await runStage(
      stage('suite', { lock: 'suite' }),
      contextWith({ ci: true }),
    )

    expect(outcome.status).toBe('passed')
  })

  it('should tell a command check which lock the gate holds', async () => {
    const envs: (Readonly<Record<string, string | undefined>> | undefined)[] =
      []
    const run: RunCommand = async (_argv, env) => {
      envs.push(env)
      return result()
    }

    await runStage(stage('suite', { lock: 'suite' }), contextWith({ run }))

    expect(envs).toEqual([{ CANON_HELD_LOCK: 'suite' }])
  })

  it('should tell an unlocked stage command check of no held lock', async () => {
    const envs: (Readonly<Record<string, string | undefined>> | undefined)[] =
      []
    const run: RunCommand = async (_argv, env) => {
      envs.push(env)
      return result()
    }

    await runStage(stage('plain'), contextWith({ run }))

    expect(envs).toEqual([{}])
  })

  it('should announce the queue before the stage finishes', async () => {
    placeLiveHolder('/worktrees/other')
    setTimeout(() => unlinkSync(lockPath()), 50)
    const order: string[] = []
    const checking: Measure = async () => {
      order.push('check')
      return { emissions: [] }
    }

    await runStage(
      stage('suite', {
        lock: 'suite',
        checks: [{ kind: 'measure', measure: checking }],
      }),
      contextWith({
        onQueue: (label, holder) => order.push(`${label} ${holder.root}`),
      }),
    )

    expect(order).toEqual(['suite /worktrees/other', 'check'])
  })

  it('should carry the time it queued on the result', async () => {
    placeLiveHolder('/worktrees/other')
    setTimeout(() => unlinkSync(lockPath()), 50)

    const outcome = await runStage(
      stage('suite', { lock: 'suite' }),
      contextWith(),
    )

    expect(outcome.queuedMs).toBeGreaterThan(0)
  })

  it('should carry no queue time on a stage that never waited', async () => {
    const outcome = await runStage(
      stage('suite', { lock: 'suite' }),
      contextWith(),
    )

    expect(outcome.queuedMs).toBeUndefined()
  })

  it('should report the load a failed locked stage ran under', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true suite': result({ exitCode: 1 }) }),
      readLoad: () => ({ loadAverage: 41.3, cores: 32 }),
    })

    const outcome = await runStage(stage('suite', { lock: 'suite' }), ctx)

    expect(outcome.emissions.at(-1)).toEqual({
      kind: 'info',
      text: 'Load average 41.3 on 32 cores when the suite stage failed',
    })
  })

  it('should append the pressure clause to the load line', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true suite': result({ exitCode: 1 }) }),
      readLoad: () => ({
        loadAverage: 41.3,
        cores: 32,
        pressure: { cpu: 7.5, memory: 0, io: 0.2 },
      }),
    })

    const outcome = await runStage(stage('suite', { lock: 'suite' }), ctx)

    expect(outcome.emissions.at(-1)).toEqual({
      kind: 'info',
      text: 'Load average 41.3 on 32 cores, pressure cpu 7.5% memory 0.0% io 0.2% over 10s, when the suite stage failed',
    })
  })

  it('should not report load on a locked stage that passed', async () => {
    const ctx = contextWith({
      readLoad: () => ({ loadAverage: 41.3, cores: 32 }),
    })

    const outcome = await runStage(stage('suite', { lock: 'suite' }), ctx)

    expect(outcome.emissions).toEqual([
      { kind: 'output', text: '' },
      { kind: 'info', text: 'suite clean' },
    ])
  })

  it('should add nothing to a failed stage where load cannot be read', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true suite': result({ exitCode: 1 }) }),
      readLoad: () => undefined,
    })

    const outcome = await runStage(stage('suite', { lock: 'suite' }), ctx)

    expect(outcome.emissions).toEqual([{ kind: 'output', text: '' }])
  })

  it('should not report load on a failed stage holding no lock', async () => {
    const ctx = contextWith({
      run: runnerFor({ 'true suite': result({ exitCode: 1 }) }),
      readLoad: () => ({ loadAverage: 41.3, cores: 32 }),
    })

    const outcome = await runStage(stage('suite'), ctx)

    expect(outcome.emissions).toEqual([{ kind: 'output', text: '' }])
  })

  it('should name the worktree it queued behind', async () => {
    placeLiveHolder('/worktrees/other')
    setTimeout(() => unlinkSync(lockPath()), 50)

    const outcome = await runStage(
      stage('suite', { lock: 'suite' }),
      contextWith(),
    )

    expect(outcome.emissions[0]).toMatchObject({
      kind: 'info',
      text: expect.stringContaining('/worktrees/other'),
    })
  })
})

describe('a stage run without the gh login', () => {
  const isolate = {
    unset: ['GH_TOKEN', 'GITHUB_TOKEN'],
    emptyDir: ['GH_CONFIG_DIR'],
  }
  const saved = {
    GH_TOKEN: process.env.GH_TOKEN,
    GITHUB_TOKEN: process.env.GITHUB_TOKEN,
  }
  let root = ''

  beforeEach(() => {
    process.env.GH_TOKEN = 'parent-gh-token'
    process.env.GITHUB_TOKEN = 'parent-github-token'
    root = mkdtempSync(join(tmpdir(), 'gate-isolate-'))
  })

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
    rmSync(dirname(machineLockPath('isolated')), {
      recursive: true,
      force: true,
    })
  })

  /** Prints the child's view of the gh variables and its config folder. */
  const PROBE = [
    process.execPath,
    '-e',
    [
      "const { readdirSync } = require('node:fs')",
      'const dir = process.env.GH_CONFIG_DIR',
      'console.log(JSON.stringify({',
      '  GH_TOKEN: process.env.GH_TOKEN ?? null,',
      '  GITHUB_TOKEN: process.env.GITHUB_TOKEN ?? null,',
      '  GH_CONFIG_DIR: dir ?? null,',
      '  entries: dir === undefined ? null : readdirSync(dir).length,',
      '}))',
    ].join('\n'),
  ]

  function probed(
    outcome: Awaited<ReturnType<typeof runStage>>,
  ): Record<string, unknown> {
    const output = outcome.emissions.find((entry) => entry.kind === 'output')
    return JSON.parse(output?.text ?? '{}') as Record<string, unknown>
  }

  const probeStage = (overrides: Partial<Stage> = {}): Stage =>
    stage('isolated', {
      checks: [{ kind: 'command', argv: PROBE, failure: 'probe failed' }],
      ...overrides,
    })

  it.each([
    ['the locked path', false],
    ['the CI path', true],
  ])(
    'should hide both tokens and point gh at an empty folder on %s',
    async (_path, ci) => {
      const outcome = await runStage(
        probeStage({ lock: 'isolated', isolate }),
        contextWith({ ci, run: commandRunner(root) }),
      )

      expect(probed(outcome)).toMatchObject({
        GH_TOKEN: null,
        GITHUB_TOKEN: null,
        GH_CONFIG_DIR: expect.any(String),
        entries: 0,
      })
    },
  )

  it('should strip the login on a scoped run too', async () => {
    const outcome = await runStage(
      probeStage({
        isolate,
        checks: [
          {
            kind: 'command',
            argv: ['false'],
            changedArgv: () => PROBE,
            failure: 'probe failed',
          },
        ],
      }),
      contextWith({ changed: ['src/pr/carry.ts'], run: commandRunner(root) }),
    )

    expect(probed(outcome)).toMatchObject({ GH_TOKEN: null, entries: 0 })
  })

  it('should remove the empty folder once the stage returns', async () => {
    const outcome = await runStage(
      probeStage({ isolate }),
      contextWith({ run: commandRunner(root) }),
    )
    const dir = probed(outcome).GH_CONFIG_DIR

    expect(typeof dir).toBe('string')
    expect(existsSync(String(dir))).toBe(false)
  })

  it('should leave the parent gh login in place for a stage declaring none', async () => {
    const outcome = await runStage(
      probeStage(),
      contextWith({ run: commandRunner(root) }),
    )

    expect(probed(outcome)).toMatchObject({
      GH_TOKEN: 'parent-gh-token',
      GITHUB_TOKEN: 'parent-github-token',
    })
  })
})

describe('the changed set', () => {
  it('should union the branch diff, the working tree, and untracked files', async () => {
    const run = runnerFor({
      'git merge-base HEAD origin/main': result({ stdout: 'abc123\n' }),
      'git diff --name-only abc123 HEAD': result({ stdout: 'src/one.ts\n' }),
      'git diff --name-only HEAD': result({ stdout: 'src/two.ts\n' }),
      'git ls-files --others --exclude-standard': result({
        stdout: 'src/three.ts\n',
      }),
    })

    const changed = await collectChangedFiles(run)

    expect(changed.files).toEqual(['src/one.ts', 'src/three.ts', 'src/two.ts'])
  })

  it('should carry the merge base it read the files against', async () => {
    const run = runnerFor({
      'git merge-base HEAD origin/main': result({ stdout: 'abc123\n' }),
    })

    const changed = await collectChangedFiles(run)

    expect(changed.base).toBe('abc123')
  })

  it('should run every stage when no merge base resolves', async () => {
    const run = runnerFor({
      'git merge-base HEAD origin/main': result({ exitCode: 1 }),
      'git merge-base HEAD main': result({ exitCode: 1 }),
    })

    const changed = await collectChangedFiles(run)

    expect(changed.scoped).toBe(false)
  })

  it('should run every stage when the local baseline equals HEAD', async () => {
    const run = runnerFor({
      'git merge-base HEAD origin/main': result({ exitCode: 1 }),
      'git merge-base HEAD main': result({ stdout: 'abc123\n' }),
      'git rev-parse HEAD': result({ stdout: 'abc123\n' }),
    })

    const changed = await collectChangedFiles(run)

    expect(changed.notice).toBe(
      'No pushed baseline to compare against. Running every stage.',
    )
  })

  it('should scope against a local baseline that sits behind HEAD', async () => {
    const run = runnerFor({
      'git merge-base HEAD origin/main': result({ exitCode: 1 }),
      'git merge-base HEAD main': result({ stdout: 'abc123\n' }),
      'git rev-parse HEAD': result({ stdout: 'def456\n' }),
      'git diff --name-only abc123 HEAD': result({ stdout: 'src/one.ts\n' }),
    })

    const changed = await collectChangedFiles(run)

    expect(changed).toMatchObject({ scoped: true, files: ['src/one.ts'] })
  })
})

describe('the changed lines', () => {
  const diffOf = (...hunks: string[]): string =>
    [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      ...hunks,
    ].join('\n')

  it('should read an added range as its new-side span', () => {
    const spans = parseChangedLines(diffOf('@@ -4,0 +5,3 @@', '+a', '+b', '+c'))

    expect(spans?.get('src/a.ts')).toEqual([{ start: 5, end: 7 }])
  })

  it('should read a hunk with no count as one line', () => {
    const spans = parseChangedLines(diffOf('@@ -9 +9 @@', '-old', '+new'))

    expect(spans?.get('src/a.ts')).toEqual([{ start: 9, end: 9 }])
  })

  it('should read a pure deletion as the two lines either side of the cut', () => {
    const spans = parseChangedLines(diffOf('@@ -6,2 +5,0 @@', '-x', '-y'))

    expect(spans?.get('src/a.ts')).toEqual([{ start: 5, end: 6 }])
  })

  it('should leave out a file the branch deleted', () => {
    const spans = parseChangedLines(
      [
        'diff --git a/src/gone.ts b/src/gone.ts',
        '--- a/src/gone.ts',
        '+++ /dev/null',
        '@@ -1,2 +0,0 @@',
      ].join('\n'),
    )

    expect(spans?.size).toBe(0)
  })

  it('should keep reading hunks after an added line that opens on two pluses', () => {
    const spans = parseChangedLines(
      diffOf('@@ -2,0 +3 @@', '+++ x', '@@ -8,0 +10 @@', '+y'),
    )

    expect(spans?.get('src/a.ts')).toEqual([
      { start: 3, end: 3 },
      { start: 10, end: 10 },
    ])
  })

  it('should answer nothing for a header with no b/ prefix', () => {
    const spans = parseChangedLines(
      [
        'diff --git src/a.ts src/a.ts',
        '--- src/a.ts',
        '+++ src/a.ts',
        '@@ -1 +1 @@',
      ].join('\n'),
    )

    expect(spans).toBeUndefined()
  })

  it('should answer nothing for a hunk under no file header', () => {
    const spans = parseChangedLines('@@ -1 +1 @@\n+a')

    expect(spans).toBeUndefined()
  })

  it('should read an untracked file as changed whole', async () => {
    const run = runnerFor({
      'git ls-files --others --exclude-standard -- src/new.ts': result({
        stdout: 'src/new.ts\n',
      }),
    })

    const lines = await readChangedLines(run, 'abc123', ['src/new.ts'])

    expect(lines?.get('src/new.ts')).toBe('whole')
  })

  it('should answer nothing when git cannot read the diff', async () => {
    const run = runnerFor({
      'git diff -U0 --no-color --no-ext-diff --src-prefix=a/ --dst-prefix=b/ abc123 -- src/a.ts':
        result({
          exitCode: 128,
        }),
    })

    const lines = await readChangedLines(run, 'abc123', ['src/a.ts'])

    expect(lines).toBeUndefined()
  })
})

describe('a stage that cannot measure its input', () => {
  const unreadable = stage('coverage', {
    checks: [
      {
        kind: 'measure',
        measure: measuring({
          emissions: [],
          unmeasured: 'The scenario tree did not report.',
        }),
      },
    ],
  })

  it('should report rather than pass on a contributor machine', async () => {
    const outcome = await runStage(unreadable, contextWith({ ci: false }))

    expect(outcome.status).toBe('unmeasured')
  })

  it('should say what it could not read rather than printing a clean line', async () => {
    const outcome = await runStage(unreadable, contextWith({ ci: false }))

    expect(outcome.emissions).toEqual([
      { kind: 'warn', text: 'The scenario tree did not report.' },
    ])
  })

  it('should refuse under CI, where an absent input is a broken runner', async () => {
    const outcome = await runStage(unreadable, contextWith({ ci: true }))

    expect(outcome.status).toBe('failed')
  })

  it('should leave the run green on a contributor machine', async () => {
    const results = await runStages([unreadable], contextWith({ ci: false }))

    expect(exitCodeFor(results)).toBe(0)
  })

  it('should count itself out of the stages that reported', async () => {
    const results = await runStages([unreadable], contextWith({ ci: false }))

    expect(summarize(results)).toMatchObject({ passed: 0, unmeasured: 1 })
  })
})

describe('a drift assert', () => {
  const drifting = stage('indexes', {
    checks: [
      { kind: 'drift', pathspec: '*index.md', failure: 'Indexes drifted.' },
    ],
  })

  it('should fail on a tracked file the regen rewrote', async () => {
    const ctx = contextWith({
      run: runnerFor({
        'git diff --exit-code --quiet -- *index.md': result({ exitCode: 1 }),
      }),
    })

    const outcome = await runStage(drifting, ctx)

    expect(outcome.status).toBe('failed')
  })

  it('should fail on a file the regen emitted that was never committed', async () => {
    const ctx = contextWith({
      run: runnerFor({
        'git ls-files --others --exclude-standard -- *index.md': result({
          stdout: 'docs/new/index.md\n',
        }),
      }),
    })

    const outcome = await runStage(drifting, ctx)

    expect(outcome.status).toBe('failed')
  })

  it('should pass when the index and the untracked set are both clean', async () => {
    const outcome = await runStage(drifting, contextWith())

    expect(outcome.status).toBe('passed')
  })
})

describe('the shipped stage table', () => {
  it('should keep the rule-citation gate that landed before the move', () => {
    const rules = STAGES.find((entry) => entry.id === 'rule-citations')

    expect(rules?.checks).toContainEqual({
      kind: 'cli',
      argv: ['gov', 'citations'],
      failure:
        'A path a rule cites, or an internal frontmatter glob, does not resolve. Run bun src/cli.ts gov citations.',
    })
  })

  it('should run the rule audit in gate mode over the touched core rules right after the citations', () => {
    const ids = STAGES.map((entry) => entry.id)
    const shape = STAGES.find((entry) => entry.id === 'rule-shape')

    expect(ids.indexOf('rule-shape')).toBe(ids.indexOf('rule-citations') + 1)
    expect(shape?.checks).toEqual([
      expect.objectContaining({
        kind: 'cli',
        argv: ['gov', 'audit', '--gate', '--touched'],
      }),
    ])
  })

  it('should give every stage an id no other stage carries', () => {
    const ids = STAGES.map((entry) => entry.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('should hold a machine lock on the tests stage alone', () => {
    const locked = STAGES.filter((entry) => entry.lock !== undefined)

    expect(locked.map((entry) => [entry.id, entry.lock])).toEqual([
      ['tests', 'tests'],
    ])
  })
})

describe('seedEntryCount', () => {
  it('should sum the entries across every folder the audit resolved', () => {
    const payload = JSON.stringify({
      folders: [{ entries: 2 }, { entries: 3 }],
    })

    expect(seedEntryCount(payload)).toBe(5)
  })

  it('should read a record carrying no folders as nothing measured', () => {
    expect(seedEntryCount(JSON.stringify({ folders: [] }))).toBe(0)
  })

  it('should read a payload that does not parse as nothing measured', () => {
    expect(seedEntryCount('not json')).toBe(0)
  })
})

describe('parsePressure', () => {
  it('should read the some avg10 share', () => {
    const text =
      'some avg10=7.50 avg60=3.00 avg300=1.00 total=12345\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n'

    expect(parsePressure(text)).toBe(7.5)
  })

  it('should answer undefined for a malformed file', () => {
    expect(parsePressure('some avg10=abc total=1\n')).toBeUndefined()
    expect(parsePressure('')).toBeUndefined()
  })
})
