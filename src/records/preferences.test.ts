import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measurePreferences, PREFERENCES_WORD_CAP } from '@/records/preferences'

function preferencesOf(count: number): string {
  const body = Array.from({ length: count }, () => 'word').join(' ')
  return `# Operator preferences\n\n${body}\n`
}

describe('measuring the preferences file against the cap', () => {
  it.each([
    { case: 'under', words: 149, over: false },
    { case: 'at', words: 150, over: false },
    { case: 'past', words: 151, over: true },
  ])('should read a file $case the cap', ({ words, over }) => {
    expect(measurePreferences('preferences.md', preferencesOf(words))).toEqual({
      record: 'preferences.md',
      words,
      cap: 150,
      over,
    })
  })

  it('should count a file holding its title alone as empty', () => {
    const length = measurePreferences(
      'preferences.md',
      '# Operator preferences\n',
    )

    expect(length.words).toBe(0)
  })
})

describe('the cap the page states', () => {
  it('should agree with the preferences reference', () => {
    const page = readFileSync(
      join(
        import.meta.dirname,
        '../../claude/skills/role-orchestrator/references/orchestrator-preferences.md',
      ),
      'utf8',
    )
    const stated = page.match(/\bat most (\d+) words\b/)?.[1]

    expect(Number(stated)).toBe(PREFERENCES_WORD_CAP)
  })
})
