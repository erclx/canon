import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { shellQuote } from '@/cli/shell-quote'

describe('shellQuote', () => {
  it.each([
    ['a plain path', '/home/x/repo'],
    ['a space', '/home/x/my repo'],
    ['a single quote', "/home/x/it's"],
    ['a substitution', '/home/$(id)/`id`/$HOME'],
  ])('should reach the shell as one unchanged word with %s', (_name, value) => {
    const printed = execFileSync('sh', [
      '-c',
      `printf '[%s]' ${shellQuote(value)}`,
    ])

    expect(printed.toString()).toBe(`[${value}]`)
  })
})
