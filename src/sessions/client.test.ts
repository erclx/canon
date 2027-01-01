import { describe, expect, it } from 'vitest'
import { printedId } from '@/sessions/client'

describe('printedId', () => {
  it('should read the id of a copy past a note naming the original', () => {
    const printed = [
      'note: background session d78bd4ad keeps its own saved options, so the flags you passed started a copy as 716e7c64. Without flags, the same command continues d78bd4ad itself.',
      'backgrounded · 716e7c64',
      '  claude attach 716e7c64    open in this terminal',
    ].join('\n')

    expect(printedId(printed)).toBe('716e7c64')
  })

  it('should read the id ahead of a name holding hex of its own', () => {
    expect(printedId('backgrounded · e822bbe5 · worker-deadbeef')).toBe(
      'e822bbe5',
    )
  })

  it('should read a styled line', () => {
    expect(
      printedId('\u001b[2mbackgrounded · \u001b[1me822bbe5\u001b[22m'),
    ).toBe('e822bbe5')
  })

  it('should read nothing from an error naming a session', () => {
    expect(printedId('in use by deadbeef')).toBeUndefined()
  })

  it('should read nothing from output naming no session', () => {
    expect(printedId('error: not logged in')).toBeUndefined()
  })
})
