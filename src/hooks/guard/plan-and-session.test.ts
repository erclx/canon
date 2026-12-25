import { join } from 'node:path'
import { describe, it } from 'vitest'
import { ROOT, run, useFixture } from './fixture'

const ctx = useFixture()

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
