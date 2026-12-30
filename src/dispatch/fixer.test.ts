import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkFixerPulls,
  compareFixers,
  fixerBrief,
  fixerLabel,
  fixerPulls,
} from '@/dispatch/fixer'

const RUNBOOK = readFileSync(
  join(
    import.meta.dirname,
    '../../claude/skills/role-orchestrator/references/orchestrator-fix-launch.md',
  ),
  'utf8',
)

const launchBrief = (slug: string): string => {
  const found = new RegExp(
    `^claude --bg .* -n "worker-<project>-${slug}" "(.+?) Your controller is `,
    'm',
  ).exec(RUNBOOK)
  if (!found) throw new Error(`The runbook holds no launch named for ${slug}`)

  return found[1]
}

describe('fixerBrief', () => {
  it('should match the background launch for one pull request', () => {
    expect(fixerBrief(['4086'])).toBe(
      launchBrief('fix-<number>').replace('<number>', '4086'),
    )
  })

  it('should match the background launch for several, in the order given', () => {
    expect(fixerBrief(['4087', '4086'])).toBe(
      launchBrief('fix-<n1>-<n2>')
        .replace('<n1>', '4087')
        .replace('<n2>', '4086'),
    )
  })
})

describe('fixerPulls', () => {
  it('should read back the numbers a label was made from', () => {
    expect(fixerPulls(fixerLabel(['4087', '4086']))).toEqual([4087, 4086])
  })
})

describe('checkFixerPulls', () => {
  it.each([
    ['a fixer naming one', { role: 'fixer', prs: ['7'] }],
    ['a fixer naming several', { role: 'fixer', prs: ['7', '8'] }],
    ['a removal naming no role', { prs: ['7'] }],
    ['another role naming none', { role: 'worker' }],
  ])('should take %s', (_, input) => {
    expect(checkFixerPulls(input)).toBeNull()
  })

  it.each([
    ['a fixer naming none', { role: 'fixer' }],
    ['a fixer naming an empty list', { role: 'fixer', prs: [] }],
    ['zero', { role: 'fixer', prs: ['0'] }],
    ['text', { role: 'fixer', prs: ['7', 'next'] }],
    ['one number twice', { role: 'fixer', prs: ['7', '8', '7'] }],
    ['several on a reviewer', { role: 'reviewer', prs: ['7', '8'] }],
  ])('should refuse %s', (_, input) => {
    expect(checkFixerPulls(input)).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
  })
})

describe('compareFixers', () => {
  it.each([
    ['the same numbers in another order', 'fix-7-8', 'fix-8-7', 'same'],
    ['one shared number', 'fix-7-8', 'fix-8', 'overlapping'],
    ['no shared number', 'fix-7', 'fix-77', 'apart'],
  ])('should read %s', (_, left, right, expected) => {
    expect(compareFixers(left, right)).toBe(expected)
  })
})
