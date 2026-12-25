import { describe, expect, it } from 'vitest'
import { describeDecline } from '@/commands/claude/hooks'

describe('describeDecline', () => {
  it('should say the plugin stops running a check under its own name', () => {
    expect(describeDecline('.claude/hooks/scratch-guard.sh')).toContain(
      'The canon plugin no longer runs scratch-guard here.',
    )
  })

  it('should name the check to decline for a script merged into another', () => {
    const message = describeDecline('.claude/hooks/silent-turn.sh')

    expect(message).toContain('`canon claude decline reply-check`')
    expect(message).not.toContain('no longer runs')
  })

  it('should claim nothing about the plugin for a script it has no check for', () => {
    expect(describeDecline('.claude/hooks/index-reminder.sh')).not.toContain(
      'plugin',
    )
  })
})
