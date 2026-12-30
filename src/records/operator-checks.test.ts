import { describe, expect, it } from 'vitest'
import { checkOperatorChecks } from '@/records/operator-checks'
import { checkPlan, splitPlanSections } from '@/records/validate'

function check(section: string, ...lines: string[]) {
  return checkOperatorChecks(
    splitPlanSections([`## ${section}`, '', ...lines, ''].join('\n')),
  )
}

describe('checkOperatorChecks', () => {
  it.each(['decision', 'taste', 'access'])(
    'should pass a check marked (%s)',
    (reason) => {
      const findings = check(
        'Outcomes',
        `- Operator check: (${reason}) the icons read apart`,
      )

      expect(findings).toEqual([])
    },
  )

  it.each([
    ['no reason', '- Operator check: the icons read apart'],
    ['an unknown reason', '- Operator check: (hardware) the icons read apart'],
    [
      'a reason at the end of the line',
      '- Operator check: the icons read apart (taste)',
    ],
    [
      'a reason ahead of the colon',
      '- Operator check (taste): the icons read apart',
    ],
    ['a reason and no check', '- Operator check: (taste)'],
    ['a checkbox and no reason', '- [ ] Operator check: the icons read apart'],
  ])('should report a check with %s', (_, line) => {
    const findings = check('Outcomes', line)

    expect(findings).toMatchObject([{ kind: 'operator-check-unreasoned' }])
  })

  it('should show the form to write', () => {
    const [found] = check('Outcomes', '- Operator check: the icons read apart')

    expect(found.message).toContain('Operator check: (decision|taste|access)')
  })

  it('should report a check under Verification', () => {
    const findings = check('Verification', '- Operator check: the phone buzzes')

    expect(findings).toHaveLength(1)
  })

  it('should ignore a check inside a fenced sample', () => {
    const findings = check(
      'Outcomes',
      '```markdown',
      '- Operator check: a sample',
      '```',
    )

    expect(findings).toEqual([])
  })

  it('should ignore a bullet naming operator checks in prose', () => {
    const findings = check(
      'Verification',
      '- Operator check lines still parse: `bun run test`',
    )

    expect(findings).toEqual([])
  })

  it('should ignore a bullet that only names operator', () => {
    const findings = check('Verification', '- The timing runs on `operator`')

    expect(findings).toEqual([])
  })
})

describe('checkPlan', () => {
  it('should raise a finding for a check with no reason', () => {
    const findings = checkPlan(
      'feature-icons.md',
      '## Outcomes\n\n- Operator check: the icons read apart\n',
    )

    expect(findings.map((found) => found.kind)).toContain(
      'operator-check-unreasoned',
    )
  })
})
