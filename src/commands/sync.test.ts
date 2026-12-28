import { describe, expect, it } from 'vitest'
import {
  heldHookNotes,
  toolingNextStep,
  unmeasuredToolingNotes,
  userSettingsNotes,
} from '@/commands/sync'
import type { ToolingReport } from '@/sync/check'
import type { UserSettingsReport } from '@/sync/user-settings'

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

describe('userSettingsNotes', () => {
  const held: UserSettingsReport = {
    state: 'read',
    path: '/home/me/.claude/settings.json',
    leftovers: [
      {
        key: 'attribution',
        effect: 'Commits and pull requests carry no Claude credit.',
        command: 'canon claude setup',
      },
    ],
  }

  it('should name the file and the command', () => {
    const { warning, next } = userSettingsNotes(held, '/home/me')

    expect(warning).toContain('~/.claude/settings.json')
    expect(next.join(' ')).toContain('`canon claude setup`')
  })

  it('should offer the form every version reads before the one an older version rejects', () => {
    const notes = userSettingsNotes(held, '/home/me').next.join(' ')

    expect(notes).toContain('`"sessionUrl": false`')
    expect(notes.indexOf('sessionUrl')).toBeLessThan(
      notes.indexOf('`"attribution": false`'),
    )
    expect(notes).toContain('2.1.281')
    expect(notes).toContain('skips your whole settings file')
  })

  it('should keep the full path of a file outside the home folder', () => {
    const { warning } = userSettingsNotes(held, '/home/m')

    expect(warning).toContain('/home/me/.claude/settings.json')
  })

  it('should say the file was not read when it is broken', () => {
    const { warning } = userSettingsNotes(
      { ...held, state: 'unreadable', leftovers: [], reason: 'not valid JSON' },
      '/home/me',
    )

    expect(warning).toContain('Not read')
    expect(warning).toContain('not valid JSON')
  })

  it.each(['read', 'absent'] as const)(
    'should say nothing when the state is %s with no leftover',
    (state) => {
      expect(
        userSettingsNotes({ ...held, state, leftovers: [] }, '/home/me'),
      ).toEqual({ next: [] })
    },
  )
})
