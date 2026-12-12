import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyHookSync, planHookSync } from '@/sync/hook-sync'
import type { SeedReportEntry, SeedsReport } from '@/sync/seeds-report'

const HOOK = '.claude/hooks/plan-guard.sh'

function report(...entries: SeedReportEntry[]): SeedsReport {
  return { entries, historyUnavailable: false }
}

describe('planHookSync', () => {
  it('should add a missing hook', () => {
    const plan = planHookSync(report({ state: 'missing', rel: HOOK }), {})

    expect(plan.writes).toEqual([{ action: 'add', rel: HOOK }])
  })

  it('should update a stale hook', () => {
    const plan = planHookSync(
      report({ state: 'stale', rel: HOOK, since: 'c0ffee' }),
      {},
    )

    expect(plan.writes).toEqual([{ action: 'update', rel: HOOK }])
  })

  it('should hold a drifted hook rather than overwrite it', () => {
    const plan = planHookSync(report({ state: 'drifted', rel: HOOK }), {})

    expect(plan).toEqual({
      writes: [],
      held: [{ rel: HOOK, state: 'drifted' }],
    })
  })

  it('should leave a matching hook alone', () => {
    const plan = planHookSync(report({ state: 'matching', rel: HOOK }), {})

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should delete a retired hook history attributes to a shipped version', () => {
    const plan = planHookSync(
      report({ state: 'retired', rel: HOOK, since: 'c0ffee' }),
      {},
    )

    expect(plan.writes).toEqual([{ action: 'delete', rel: HOOK }])
  })

  it('should hold a retired hook history cannot attribute', () => {
    const plan = planHookSync(report({ state: 'retired', rel: HOOK }), {})

    expect(plan).toEqual({
      writes: [],
      held: [{ rel: HOOK, state: 'retired' }],
    })
  })

  it('should never write a declined hook', () => {
    const plan = planHookSync(report({ state: 'missing', rel: HOOK }), {
      [HOOK]: { disposition: 'declined' },
    })

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should leave a customized hook as the project wrote it', () => {
    const plan = planHookSync(report({ state: 'drifted', rel: HOOK }), {
      [HOOK]: { disposition: 'customized', base: 'sha256:aa' },
    })

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should leave a seed outside the hooks folder to the seeds report', () => {
    const plan = planHookSync(report({ state: 'missing', rel: 'CLAUDE.md' }), {})

    expect(plan).toEqual({ writes: [], held: [] })
  })
})

describe('applyHookSync', () => {
  let toolkit: string
  let target: string

  function write(root: string, rel: string, content: string): void {
    const path = join(root, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }

  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-hook-sync-toolkit-'))
    target = mkdtempSync(join(tmpdir(), 'canon-hook-sync-target-'))
    write(toolkit, join('tooling', 'claude', 'seeds', HOOK), 'new body\n')
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
    rmSync(target, { recursive: true, force: true })
  })

  it('should write an added hook with the executable bit', async () => {
    await applyHookSync(toolkit, target, [{ action: 'add', rel: HOOK }])

    const path = join(target, HOOK)
    expect(readFileSync(path, 'utf8')).toBe('new body\n')
    expect(statSync(path).mode & 0o111).toBe(0o111)
  })

  it('should replace an updated hook with the shipped copy', async () => {
    write(target, HOOK, 'old body\n')

    await applyHookSync(toolkit, target, [{ action: 'update', rel: HOOK }])

    expect(readFileSync(join(target, HOOK), 'utf8')).toBe('new body\n')
  })

  it('should delete a retired hook', async () => {
    const retired = '.claude/hooks/old.sh'
    write(target, retired, 'old body\n')

    await applyHookSync(toolkit, target, [{ action: 'delete', rel: retired }])

    expect(existsSync(join(target, retired))).toBe(false)
  })
})
