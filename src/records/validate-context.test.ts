import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checkPlan,
  type Finding,
  type FindingKind,
  type PathExists,
  recordsDir,
  validateRecords,
} from '@/records/validate'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-records-context-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

function plan(contextRead?: string): string {
  return [
    '# Feature: A standard owns the plan format',
    '',
    'One paragraph on what is being built.',
    '',
    '## Summary',
    '',
    '- The goal',
    '',
    ...(contextRead === undefined
      ? []
      : ['## Context read', '', contextRead, '']),
    '## Files to touch',
    '',
    '- `standards/plan.md`: the sections and the answer contract',
    '',
    '## Verification',
    '',
    '- The validator reports both sections: `bun test src/records`',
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

/** Checks a plan as a project carrying context entries, reading paths through `exists`. */
function checkInContextProject(body: string, exists: PathExists): Finding[] {
  return checkPlan(
    'feature-a-b.md',
    body,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    exists,
  )
}

const TREE = new Set([
  'canon',
  'canon/context/features/take.md',
  'docs',
  'docs/take.md',
])
const inTree: PathExists = (rel) => TREE.has(rel)

async function seedPlan(body: string): Promise<void> {
  const dir = recordsDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, 'feature-a-b.md'), body)
}

describe('checkPlan Context read', () => {
  it('should report a missing section where the project carries context entries', () => {
    const findings = checkInContextProject(plan(), inTree)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Context read')
  })

  it('should ask nothing of a plan where the project carries no context entries', () => {
    expect(checkPlan('feature-a-b.md', plan())).toEqual([])
  })

  it('should accept None identified in place of the entries', () => {
    expect(checkInContextProject(plan('None identified.'), inTree)).toEqual([])
  })

  it('should report a section holding neither an entry nor None identified', () => {
    const findings = checkInContextProject(plan('Read the take entry.'), inTree)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Context read')
  })

  it('should report a section whose bullets cite no entry', () => {
    const findings = checkInContextProject(
      plan('- the take entry settled the order'),
      inTree,
    )

    expect(kinds(findings)).toEqual(['section-missing'])
  })

  it('should report a cited entry that does not exist', () => {
    const findings = checkInContextProject(
      plan('- `canon/context/features/gone.md`: settled the refusal order'),
      inTree,
    )

    expect(kinds(findings)).toEqual(['context-unresolved'])
    expect(findings[0].subject).toBe('canon/context/features/gone.md')
  })

  it('should drop a heading anchor before testing the cited entry', () => {
    const findings = checkInContextProject(
      plan(
        '- `canon/context/features/take.md#begin-frame`: settled the timed list',
      ),
      inTree,
    )

    expect(findings).toEqual([])
  })

  it('should pass a cited docs page that exists', () => {
    const findings = checkInContextProject(
      plan('- `docs/take.md`: promises the frame order to a user'),
      inTree,
    )

    expect(findings).toEqual([])
  })
})

describe('validateRecords Context read', () => {
  it('should require the section where the project carries canon/context', async () => {
    mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
  })

  it('should require the section where the project carries .claude/context alone', async () => {
    mkdirSync(join(ROOT, '.claude', 'context'), { recursive: true })
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
  })

  it('should resolve a cited entry against the root it validates', async () => {
    mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
    await writeFile(join(ROOT, 'canon', 'context', 'take.md'), '# Take\n')
    await seedPlan(plan('- `canon/context/take.md`: settled the order'))

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })

  it('should ask nothing where the project carries no context folder', async () => {
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })
})
