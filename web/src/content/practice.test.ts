import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { OPEN_PRACTICE, practices } from './practice'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8')

/** The text around each bracketed word, which the swap leaves as the source has it. */
const unswapped = (shown: string) => shown.split(/\[[^\]]+\]/)

describe('practices', () => {
  it.each(practices)(
    'should quote the $moment source word for word from its ledger row',
    ({ quote, ledger }) => {
      expect(read(ledger)).toContain(quote)
    },
  )

  it.each(practices)(
    'should link the $moment source to the address its ledger row cites',
    ({ quote, ledger, url }) => {
      const row = read(ledger)
        .split('\n')
        .find((line) => line.includes(quote))

      expect(row).toContain(`](${url})`)
    },
  )

  it.each(practices)(
    'should take the $moment line word for word from its skill',
    ({ rule, ruleFile }) => {
      expect(read(ruleFile)).toContain(rule)
    },
  )

  it.each(practices.filter((practice) => practice.shown !== undefined))(
    'should change nothing in the $moment quote but the word in brackets',
    ({ quote, shown }) => {
      const kept = unswapped(shown ?? '')

      expect(kept.length).toBeGreaterThan(1)
      expect(quote.startsWith(kept[0] ?? '')).toBe(true)
      expect(quote.endsWith(kept.at(-1) ?? '')).toBe(true)
      expect(kept.every((part) => quote.includes(part))).toBe(true)
    },
  )

  it('should open on a moment the row holds', () => {
    expect(practices[OPEN_PRACTICE]).toBeDefined()
  })
})
