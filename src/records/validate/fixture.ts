import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import {
  type Finding,
  type FindingKind,
  type RecordKind,
  recordsDir,
} from '@/records/validate'

export let ROOT: string

export function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

export function conformingPlan(): string {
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
    '1. Which check reaches a gitignored folder?',
    '   - Suggested: a validate verb, since it reports without writing',
    '   - Evidence: `grep -n Answer standards/plan.md` finds the contract',
    '   - Answer:',
    '',
  ].join('\n')
}

export const EVIDENCE_LINE =
  '   - Evidence: `grep -n Answer standards/plan.md` finds the contract'

export function withEvidence(line: string): string {
  return conformingPlan().replace(EVIDENCE_LINE, line)
}

export function counterpartPlan(): string {
  return conformingPlan().replace(
    '- `standards/plan.md`: the sections and the answer contract',
    '- `.github/workflows/ci.yml`: reads `package.json` for the version',
  )
}

export async function seedPlan(name: string, body: string): Promise<void> {
  const dir = recordsDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, name), body)
}

export async function seedFolder(
  kind: Exclude<RecordKind, 'plans'>,
  slug: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  const dir = join(recordsDir(ROOT, kind), slug)
  mkdirSync(dir, { recursive: true })

  await Promise.all(
    Object.entries(files).map(async ([name, body]) => {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      await writeFile(join(dir, name), body)
    }),
  )
}

export function frontmatter(fields: string): string {
  return ['---', fields, '---', '', '# Heading', ''].join('\n')
}

export function useRoot(): void {
  beforeEach(() => {
    ROOT = mkdtempSync(join(tmpdir(), 'canon-records-'))
  })

  afterEach(() => {
    rmSync(ROOT, { recursive: true, force: true })
  })
}
