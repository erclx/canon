import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { hero } from './copy'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

describe('the first screen', () => {
  it('should quote the testing guidance word for word from its skill', () => {
    const skill = readFileSync(
      `${ROOT}claude/skills/test-craft/SKILL.md`,
      'utf8',
    )

    expect(skill).toContain(`- ${hero.proof.guidance}\n`)
  })
})
