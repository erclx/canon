import { describe, expect, it } from 'vitest'
import {
  heldHookNotes,
  toolingNextStep,
  unmeasuredToolingNotes,
} from '@/commands/sync'
import type { ToolingReport } from '@/sync/check'

function drifted(retired: readonly string[]): ToolingReport {
  return {
    measured: true,
    chain: [...retired, 'base'],
    retired,
    counts: {
      configs: 1,
      customized: 0,
      seeds: 0,
      scripts: 0,
      deps: 0,
      gitignore: 0,
    },
    changes: 1,
  }
}

describe('toolingNextStep', () => {
  it('should point a drifted chain at a tooling write', () => {
    expect(toolingNextStep(drifted([]))).toContain('`--write` to apply')
  })

  it('should offer no write while a retired stack is in the chain', () => {
    expect(toolingNextStep(drifted(['go']))).toBeUndefined()
  })
})

describe('unmeasuredToolingNotes', () => {
  it('should send a project with no record to the sync that shows and asks', () => {
    const notes = unmeasuredToolingNotes([]).join(' ')

    expect(notes).toContain('`canon tooling sync base`')
    expect(notes).toContain('replace')
  })

  it('should never name an unasked write on a project with no record', () => {
    expect(unmeasuredToolingNotes([]).join(' ')).not.toContain('--write')
  })

  it('should never name an unasked write on a chain nothing ships', () => {
    const notes = unmeasuredToolingNotes(['gone']).join(' ')

    expect(notes).toContain('gone')
    expect(notes).not.toContain('--write')
  })
})

describe('heldHookNotes', () => {
  const held = [
    { rel: '.claude/hooks/plan-guard.sh', state: 'drifted' as const },
  ]

  it('should name the missing history when every differing hook was held for it', () => {
    expect(heldHookNotes(held, true)[0]).toContain('no git history')
  })

  it('should leave history out when the toolkit could attribute', () => {
    expect(heldHookNotes(held, false).join(' ')).not.toContain('no git history')
  })

  it('should print nothing when no hook is held', () => {
    expect(heldHookNotes([], true)).toEqual([])
  })
})
