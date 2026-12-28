import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type RecordKind,
  recordsDir,
  validateRecords,
} from '@/records/validate'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-records-slug-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

async function seedPlan(name: string, body: string): Promise<void> {
  const dir = recordsDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, name), body)
}

async function seedFolder(
  kind: Exclude<RecordKind, 'plans'>,
  slug: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  const dir = join(recordsDir(ROOT, kind), slug)
  mkdirSync(dir, { recursive: true })

  await Promise.all(
    Object.entries(files).map(([name, body]) =>
      writeFile(join(dir, name), body),
    ),
  )
}

function frontmatter(fields: string): string {
  return ['---', fields, '---', '', '# Heading', ''].join('\n')
}

describe('validating a folder record by its bare slug', () => {
  function trackFiles(): Record<string, string> {
    return {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': [
        '---',
        'title: State',
        'description: One line',
        '---',
        '',
        '**Measured:**',
        '',
      ].join('\n'),
    }
  }

  function trackReadme(): Record<string, string> {
    return {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
    }
  }

  function intakeFiles(): Record<string, string> {
    return {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-cluster.md': [
        '---',
        'title: Cluster',
        'description: One line',
        '---',
        '',
        '### 1. Item',
        '',
        '- **Problem:** Each kind:',
        '  - one',
        '- **Fix:** one change',
        '- **Worth it:** Yes.',
        '- **You:**',
        '',
      ].join('\n'),
    }
  }

  it('should read the one ordinal-prefixed groundwork track a bare slug names', async () => {
    await seedFolder('groundwork', '98-skew', trackFiles())
    const outcome = await validateRecords(ROOT, 'groundwork', 'skew')

    expect(outcome).toMatchObject({
      ok: true,
      records: 1,
      structure: [{ criterion: 'S1', record: '98-skew' }],
    })
  })

  it('should read the one ordinal-prefixed intake folder a bare slug names', async () => {
    await seedFolder('intake', '96-dump', intakeFiles())
    const outcome = await validateRecords(ROOT, 'intake', 'dump')

    expect(outcome).toMatchObject({
      ok: true,
      records: 1,
      structure: [{ criterion: 'intake-spill', record: '96-dump' }],
    })
  })

  it('should read the folder named exactly over an ordinal-prefixed one', async () => {
    await seedFolder('groundwork', 'skew', trackFiles())
    await seedFolder('groundwork', '98-skew', trackReadme())
    const outcome = await validateRecords(ROOT, 'groundwork', 'skew')

    expect(outcome).toMatchObject({
      ok: true,
      records: 1,
      structure: [{ record: 'skew' }],
    })
  })

  it('should not read a folder whose slug only starts with the name', async () => {
    await seedFolder('groundwork', '98-skew-planes', trackFiles())
    const outcome = await validateRecords(ROOT, 'groundwork', 'skew')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should refuse a bare slug two folders carry, naming both', async () => {
    await seedFolder('intake', '03-dump', intakeFiles())
    await seedFolder('intake', '07-dump', intakeFiles())
    const outcome = await validateRecords(ROOT, 'intake', 'dump')

    expect(outcome).toMatchObject({ ok: false, reason: 'ambiguous-slug' })
    if (outcome.ok) return
    expect(outcome.message).toContain('03-dump')
    expect(outcome.message).toContain('07-dump')
  })

  it('should keep a plan stem exact', async () => {
    await seedPlan('feature-plan-standards.md', '# Feature: Plan standards\n')
    const outcome = await validateRecords(ROOT, 'plans', 'standards')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })
})
