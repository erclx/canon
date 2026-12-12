import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { payloadFor, ROOT, run, TREES, useFixture } from './fixture'

const ctx = useFixture()

// The judgment lives in `canon hooks plan-guard`, tested in src/hooks/plan-guard.test.ts. These pin what
// the shell keeps: a payload naming no plan never starts the runtime, a verdict passes through, and a
// machine that cannot judge the write exits 1 with a reason, never 2.
describe.each(TREES)('plan-guard.sh in $label', (tree) => {
  const hook = join(tree.dir, 'plan-guard.sh')
  const key = tree.label.replace(/\W/g, '-')
  const stubs = (): string =>
    [join(ctx.fixture, 'bin-plan-guard'), ctx.hookPath].join(delimiter)
  const shellIn = (command: string): string =>
    payloadFor({
      cwd: join(ctx.fixture, 'project'),
      session_id: 'plan-guard-shell',
      tool_input: { command },
      tool_name: 'Bash',
      transcript_path: '/nowhere/t.jsonl',
    })

  it('should exit 0 on a payload naming no plan without starting the CLI', async () => {
    const calls = join(ctx.fixture, `plan-guard-quiet-${key}.log`)

    const result = await run(
      hook,
      shellIn('echo x > notes.md'),
      stubs(),
      undefined,
      { PLAN_GUARD_CALLS: calls },
    )

    expect(result.stderr).toBe('')
    expect(result.code).toBe(0)
    expect(existsSync(calls)).toBe(false)
  })

  it('should carry the verdict of the CLI on a payload naming a plan', async () => {
    const calls = join(ctx.fixture, `plan-guard-judged-${key}.log`)

    const result = await run(
      hook,
      shellIn("cat > .canon/plans/feature-new.md <<'EOF'\n# Plan\nEOF"),
      stubs(),
      undefined,
      { PLAN_GUARD_CALLS: calls },
    )

    expect(result.stderr).toContain('Invoke the canon:plan-change skill')
    expect(result.code).toBe(2)
    expect(readFileSync(calls, 'utf8')).toBe('called\n')
  })

  it('should exit 1 with a reason when no CLI resolves', async () => {
    const result = await run(
      hook,
      shellIn('echo x > .canon/plans/feature-new.md'),
      ctx.hookPath,
      join(ctx.fixture, 'no-source'),
    )

    expect(result.stderr).toContain('the write was not judged')
    expect(result.code).toBe(1)
  })

  it('should exit 1 rather than 2 on a binary predating the verb', async () => {
    const result = await run(
      hook,
      shellIn('echo x > .canon/plans/feature-new.md'),
      [join(ctx.fixture, 'bin-no-record'), ctx.hookPath].join(delimiter),
      join(ctx.fixture, 'no-source'),
    )

    expect(result.stderr).toContain('predates the verb')
    expect(result.code).toBe(1)
  })
})

it('should keep the seeded plan-guard.sh a thin shell under 40 lines', () => {
  const seed = readFileSync(
    join(ROOT, 'tooling/claude/seeds/.claude/hooks/plan-guard.sh'),
    'utf8',
  )

  expect(seed.trimEnd().split('\n').length).toBeLessThan(40)
})

// The twin runs the checkout's own source, so these prove the shell and the verb meet end to end.
describe('.claude/hooks/plan-guard.sh against the source CLI', () => {
  const hook = join(ROOT, '.claude/hooks/plan-guard.sh')

  it('should refuse a new plan written with no invocation', async () => {
    const project = join(ctx.fixture, 'plan-guard-source')
    mkdirSync(join(project, '.canon/plans'), { recursive: true })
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

    const result = await run(
      hook,
      payloadFor({
        cwd: project,
        session_id: 'plan-guard-source',
        tool_input: {
          command: "cat > .canon/plans/feature-new.md <<'EOF'\nEOF",
        },
        tool_name: 'Bash',
        transcript_path: transcript,
      }),
      process.env.PATH,
      ROOT,
    )

    expect(result.stderr).toContain('Invoke the canon:plan-change skill')
    expect(result.code).toBe(2)
  })

  it('should exit 1 with a reason on a payload naming a plan that does not parse', async () => {
    const result = await run(
      hook,
      '{"tool_name":"Bash","tool_input":{"command":"echo x > .canon/plans/feature-new.md"',
      process.env.PATH,
      ROOT,
    )

    expect(result.stderr).toContain('did not parse')
    expect(result.code).toBe(1)
  })
})

// Each trigger reaches the session by a different channel. An automatic compaction must instruct the
// summarizer without ever blocking, and a manual one must stop asking after the first refusal,
// since blocking either would trap the session.
describe('.claude/hooks/precompact-handoff.sh', () => {
  const hook = join(ROOT, '.claude/hooks/precompact-handoff.sh')

  const payload = (fields: Record<string, unknown>): string =>
    JSON.stringify({ hook_event_name: 'PreCompact', ...fields })

  it.concurrent('should instruct the summarizer rather than block an automatic compaction', async ({
    expect,
  }) => {
    const result = await run(
      hook,
      payload({ session_id: 'precompact-auto', trigger: 'auto' }),
    )

    expect(result.stdout).toContain('Preserve the reasoning')
    expect(result.stderr).toBe('')
    expect(result.code).toBe(0)
  })

  it.concurrent('should instruct on every automatic compaction rather than once', async ({
    expect,
  }) => {
    // A precompute pass fires with the real payload and re-arms when refused, so the automatic path counts none.
    const once = payload({ session_id: 'precompact-arms', trigger: 'auto' })

    const first = await run(hook, once)
    const second = await run(hook, once)

    expect(second.stdout).toBe(first.stdout)
    expect(second.code).toBe(0)
  })

  it.concurrent('should block a compaction whose payload names no trigger', async ({
    expect,
  }) => {
    // An absent trigger is the payload the hook cannot answer with silence, so it asks.
    const result = await run(hook, payload({ session_id: 'precompact-bare' }))

    expect(result.stderr).toContain('Run the canon:session-compact skill')
    expect(result.code).toBe(2)
  })

  it.concurrent('should block a manual compaction once and let the next one through', async ({
    expect,
  }) => {
    const once = payload({
      session_id: 'precompact-repeat',
      trigger: 'manual',
    })

    const first = await run(hook, once)
    const second = await run(hook, once)

    expect(first.stderr).toContain('Run the canon:session-compact skill')
    expect(first.code).toBe(2)
    expect(second.stderr).toBe('')
    expect(second.code).toBe(0)
  })

  it.concurrent('should keep the blocking reason off stdout', async ({
    expect,
  }) => {
    // Exit 2 makes stderr the blocking reason, and stdout would join the summarizer's instructions.
    const result = await run(
      hook,
      payload({ session_id: 'precompact-out', trigger: 'manual' }),
    )

    expect(result.stdout).toBe('')
    expect(result.code).toBe(2)
  })

  it.concurrent('should carry on rather than block when the marker cannot be written', async ({
    expect,
  }) => {
    // Blocking without the marker would refuse every compaction, so an unwritable root fails open.
    const result = await run(
      hook,
      payload({ session_id: 'precompact-readonly' }),
      undefined,
      ctx.readOnlyRoot,
    )

    expect(result.stdout).toBe('')
    expect(result.code).toBe(0)
  })
})
