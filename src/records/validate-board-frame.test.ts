import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checkPlan,
  type Finding,
  type FindingKind,
  recordsDir,
  validateRecords,
} from '@/records/validate'

const FRAME = '.canon/board/app/button/arm-1-390.html'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-records-board-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

function plan(...designReferences: string[]): string {
  return [
    '# Feature: The save button shows its pressed state',
    '',
    'One paragraph on what is being built.',
    '',
    '## Summary',
    '',
    '- The goal',
    '',
    '## Files to touch',
    '',
    '- `src/app/button.tsx`: the pressed state',
    '',
    '## Design references',
    '',
    ...designReferences,
    '',
    '## Verification',
    '',
    '- The pressed state renders: `bun test src/app`',
    '',
    '## Risks',
    '',
    'None identified.',
    '',
    '## Review focus',
    '',
    'None identified.',
    '',
    '## Questions',
    '',
    'None identified.',
    '',
  ].join('\n')
}

/** Checks a plan against a board holding `FRAME` alone. */
function checkOnBoard(...designReferences: string[]): Finding[] {
  return checkPlan(
    'feature-a-b.md',
    plan(...designReferences),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (rel) => rel === FRAME,
  )
}

describe('checkPlan on a cited board frame', () => {
  it('should pass a board frame that exists and states no role', () => {
    expect(checkOnBoard(`- \`${FRAME}\`: the pressed state`)).toEqual([])
  })

  it('should report a board frame that resolves to no file', () => {
    const findings = checkOnBoard(
      '- `.canon/board/app/button/arm-9-390.html`: the pressed state',
    )

    expect(kinds(findings)).toEqual(['board-frame-unresolved'])
    expect(findings[0].subject).toBe('.canon/board/app/button/arm-9-390.html')
  })

  it('should report each missing frame of an entry citing several widths', () => {
    const findings = checkOnBoard(
      `- \`${FRAME}\`, \`.canon/board/app/button/arm-1-768.html\`,`,
      '  `.canon/board/app/button/arm-1-1280.html`: the pressed state',
    )

    expect(findings.map((found) => found.subject)).toEqual([
      '.canon/board/app/button/arm-1-768.html',
      '.canon/board/app/button/arm-1-1280.html',
    ])
  })

  it('should not read a board path named only in the reason', () => {
    const findings = checkOnBoard(
      `- \`${FRAME}\`: replaces \`.canon/board/app/button/arm-0-390.html\``,
    )

    expect(findings).toEqual([])
  })

  it('should not read the design folder named only in the reason', () => {
    const findings = checkOnBoard(
      `- \`${FRAME}\`: replaces \`canon/design/button/\``,
    )

    expect(findings).toEqual([])
  })

  it('should refuse the design folder cited beside a board frame', () => {
    const findings = checkOnBoard(
      `- \`${FRAME}\`: the pressed state`,
      '- `canon/design/button/`: the resting state',
    )

    expect(kinds(findings)).toEqual(['design-folder-cited'])
  })
})

describe('validateRecords on a cited board frame', () => {
  async function seedBoardAndPlan(cited: string): Promise<void> {
    mkdirSync(join(ROOT, '.canon', 'board', 'app', 'button'), {
      recursive: true,
    })
    await writeFile(join(ROOT, FRAME), '<p>Save</p>\n')
    mkdirSync(recordsDir(ROOT, 'plans'), { recursive: true })
    await writeFile(
      join(recordsDir(ROOT, 'plans'), 'feature-a-b.md'),
      plan(`- \`${cited}\`: the pressed state`),
    )
  }

  it('should pass a frame the board at the root holds', async () => {
    await seedBoardAndPlan(FRAME)

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })

  it('should report a whole page cited in place of a frame', async () => {
    await seedBoardAndPlan('.canon/board/app/button/')

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && kinds(outcome.findings)).toEqual([
      'board-frame-unresolved',
    ])
  })
})
