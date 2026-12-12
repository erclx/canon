import { describe, expect, it } from 'vitest'
import {
  checkPlan,
  checkPlanEvidence,
  type Finding,
  type FindingKind,
} from '@/records/validate'

function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

function conformingPlan(): string {
  return [
    '# Feature: A standard owns the plan format',
    '',
    'One paragraph on what is being built.',
    '',
    '## Summary',
    '',
    '- The goal',
    '',
    '**Files to touch:**',
    '',
    '- `standards/plan.md`: the sections and the answer contract',
    '',
    '**Verification:**',
    '',
    '- The validator reports both sections: `bun test src/records`',
    '',
    '**Risks:**',
    '',
    'None identified.',
    '',
    '**Review focus:**',
    '',
    'None identified.',
    '',
    '**Questions:**',
    '',
    'None identified.',
    '',
  ].join('\n')
}

describe('Verification paths', () => {
  const PRESENT = new Set(['', 'src', 'src/cli.ts', 'src/records'])
  const exists = (rel: string) => PRESENT.has(rel)

  function verificationKinds(command: string): FindingKind[] {
    const body = conformingPlan().replace(
      '`bun test src/records`',
      `\`${command}\``,
    )

    return kinds(checkPlanEvidence('feature-a-b.md', body, exists))
  }

  it('should report a missing path with shell punctuation glued to it', () => {
    expect(verificationKinds('cat src/gone.ts; echo done')).toEqual([
      'verification-unresolved',
    ])
  })

  it('should report a command naming a missing entry file', () => {
    expect(verificationKinds('bun run src/index.ts pr lift --help')).toEqual([
      'verification-unresolved',
    ])
  })

  it('should name the missing path in the message', () => {
    const body = conformingPlan().replace(
      '`bun test src/records`',
      '`bun run src/index.ts pr lift --help`',
    )

    expect(
      checkPlanEvidence('feature-a-b.md', body, exists)[0]?.message,
    ).toContain('src/index.ts')
  })

  it('should pass a command naming an existing path', () => {
    expect(verificationKinds('bun src/cli.ts records validate --help')).toEqual(
      [],
    )
  })

  it('should pass a new file Files to touch lists', () => {
    const body = conformingPlan()
      .replace(
        '- `standards/plan.md`: the sections and the answer contract',
        '- `src/records/fresh.ts`: the new reader',
      )
      .replace('`bun test src/records`', '`bun test src/records/fresh.ts`')

    expect(checkPlanEvidence('feature-a-b.md', body, exists)).toEqual([])
  })

  it.each([
    ['a double-quoted grep pattern', 'grep -rn "src/gone.ts" src'],
    ['a single-quoted grep pattern', "grep -rn 'src/gone.ts' src"],
    ['an output flag', 'bun src/cli.ts capture --out src/shot.png'],
    [
      'an output flag with a value',
      'bun src/cli.ts capture --out=src/shot.png',
    ],
    ['a filename flag', 'bun src/cli.ts take --filename src/clip.mp4'],
    ['a redirect', 'bun src/cli.ts records validate > src/out.json'],
    ['an attached redirect', 'bun src/cli.ts records validate >src/out.json'],
    ['a placeholder', 'bun src/cli.ts tooling sync src/<stack>/x.ts'],
    ['an absent root folder', 'bun run lib/gone.ts'],
    ['a lone bare filename in prose', 'adopted.md'],
    ['a bare filename inside a command', 'gh workflow view release-please.yml'],
    ['a present path with a trailing semicolon', 'cat src/cli.ts; echo done'],
    ['a present path closing a subshell', '(cd web && bun src/cli.ts)'],
  ])('should pass %s', (_case, command) => {
    expect(verificationKinds(command)).toEqual([])
  })

  it('should leave Verification unread when no root is read', () => {
    const body = conformingPlan().replace(
      '`bun test src/records`',
      '`bun run src/index.ts`',
    )

    expect(checkPlanEvidence('feature-a-b.md', body)).toEqual([])
  })

  it('should keep the finding out of the plan findings', () => {
    const body = conformingPlan().replace(
      '`bun test src/records`',
      '`bun run src/index.ts`',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })
})
