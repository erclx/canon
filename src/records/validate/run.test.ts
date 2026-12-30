import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordsDir, validateRecords } from '@/records/validate'
import { tasksDir } from '@/tasks/archive'
import {
  ROOT,
  kinds,
  conformingPlan,
  EVIDENCE_LINE,
  withEvidence,
  counterpartPlan,
  seedPlan,
  seedFolder,
  frontmatter,
  useRoot,
} from '@/records/validate/fixture'

useRoot()

describe('validateRecords', () => {
  it('should refuse when the folder does not exist', async () => {
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.reason).toBe('no-folder')
  })

  it('should report a clean folder of conforming plans', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({ ok: true, records: 1, findings: [] })
  })

  describe('Deferred', () => {
    function deferringPlan(stem: string): string {
      return conformingPlan().replace(
        '**Verification:**',
        `## Deferred\n\n- \`${stem}\`: the resize grips\n\n**Verification:**`,
      )
    }

    it('should report a deferral no task on the board carries', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-unfiled-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && kinds(outcome.findings)).toEqual([
        'deferral-unfiled',
      ])
    })

    it('should pass a deferral to a filed task', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await writeFile(join(tasksDir(ROOT), 'v9.9-filed-row.md'), '# Task\n')
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-filed-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })

    it('should read no finding off a plan with no Deferred section', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await seedPlan('feature-a-b.md', conformingPlan())

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })

    it('should skip the check where no tasks folder exists', async () => {
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-unfiled-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })
  })

  it('should resolve a cited path against the root it validates', async () => {
    mkdirSync(join(ROOT, 'src/records'), { recursive: true })
    await writeFile(join(ROOT, 'src/real.ts'), '')
    await seedPlan(
      'feature-a-b.md',
      withEvidence(
        '   - Evidence: `src/real.ts` reads it, and `src/gone.ts` does not exist',
      ),
    )

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.evidence?.map((found) => found.kind)).toEqual([
      'evidence-unresolved',
    ])
    expect(outcome.evidence?.[0].message).toContain('src/gone.ts')
  })

  it('should report a missing Evidence line under evidence and never findings', async () => {
    await seedPlan(
      'feature-a-b.md',
      conformingPlan().replace(`${EVIDENCE_LINE}\n`, ''),
    )

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({
      ok: true,
      findings: [],
      evidence: [{ kind: 'evidence-missing', record: 'feature-a-b.md' }],
    })
  })

  it('should report an older plan under coverage and never findings', async () => {
    mkdirSync(join(ROOT, 'claude/skills'), { recursive: true })
    await seedPlan(
      'feature-a-b.md',
      conformingPlan()
        .replace(
          '**Review focus:**\n\nNone identified.',
          '**Review focus:**\n\n- An empty list: prints nothing',
        )
        .replace(
          '**Files to touch:**\n',
          '**Files to touch:**\n\n- `claude/skills/a/SKILL.md`: changes it',
        ),
    )

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({
      ok: true,
      findings: [],
      coverage: [
        { kind: 'case-unhandled', record: 'feature-a-b.md' },
        { kind: 'descriptions-missing', record: 'feature-a-b.md' },
      ],
    })
  })

  it('should report a counterpart-class plan in a project keeping stacks', async () => {
    mkdirSync(join(ROOT, 'tooling/base'), { recursive: true })
    await writeFile(join(ROOT, 'tooling/base/manifest.toml'), '')
    await writeFile(join(ROOT, 'package.json'), '{}')
    await seedPlan('feature-a-b.md', counterpartPlan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings.map((found) => found.subject)).toEqual([
      '.github/workflows/ci.yml',
      'package.json',
    ])
  })

  it('should report no counterpart finding in a project with no tooling stack', async () => {
    await writeFile(join(ROOT, 'package.json'), '{}')
    await seedPlan('feature-a-b.md', counterpartPlan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({ ok: true, findings: [] })
  })

  it('should validate an old bold-label plan and report S1 under structure alone', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.structure.map((entry) => entry.criterion)).toEqual([
      'S1',
      'S1',
      'S1',
      'S1',
      'S1',
    ])
    expect(outcome.structure[0]).toMatchObject({
      record: 'feature-plan-standards.md',
      subject: 'feature-plan-standards.md',
      line: 9,
    })
  })

  describe('measured-run placement', () => {
    function withVerification(...entries: string[]): string {
      return `# Feature: x\n\nBody.\n\n## Summary\n\n- a\n\n## Files to touch\n\n- \`a.ts\`: b\n\n## Verification\n\n${entries.join('\n')}\n\n## Risks\n\nNone identified.\n\n## Review focus\n\nNone identified.\n\n## Questions\n\n1. Which check reaches a gitignored folder?\n   - Suggested: a validate verb, since it reports without writing\n   - Evidence: \`grep -n Answer a.ts\` finds it\n   - Answer:\n`
    }

    async function measuredRuns(...entries: string[]) {
      await seedPlan('feature-a-b.md', withVerification(...entries))
      const outcome = await validateRecords(ROOT, 'plans')
      if (!outcome.ok) throw new Error('refused')
      return outcome
    }

    it('should report a measured-run bullet that names no place and leave findings empty', async () => {
      const outcome = await measuredRuns(
        '- Score the p95 latency of the scan: `bun run bench`',
      )

      expect(outcome.structure).toMatchObject([
        { criterion: 'measured-run-unplaced', line: 15 },
      ])
      expect(outcome.findings).toEqual([])
    })

    it.each(['test', 'CI', 'operator'])(
      'should pass a measured-run bullet placed on `%s`',
      async (place) => {
        const outcome = await measuredRuns(
          `- Score the p95 latency of the scan on \`${place}\`: \`bun run bench\``,
        )

        expect(outcome.structure).toEqual([])
      },
    )

    it('should not read a time limit as a measured-run', async () => {
      const outcome = await measuredRuns(
        '- The suite ends inside its `timeout` of 30 seconds: `bun run test`',
      )

      expect(outcome.structure).toEqual([])
    })

    it.each([
      'A test that timed out at 5 seconds reports the cause: `bun run test`',
      'The run hits its timeout of 30 seconds and reports it: `bun run test`',
    ])(
      'should not read a time limit in prose as a measured-run: %s',
      async (entry) => {
        const outcome = await measuredRuns(`- ${entry}`)

        expect(outcome.structure).toEqual([])
      },
    )

    it('should read a measured-run word only in Verification', async () => {
      await seedPlan(
        'feature-a-b.md',
        withVerification('- Plain: `bun run test`').replace(
          '- a\n',
          '- the latency of the scan\n',
        ),
      )
      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome).toMatchObject({ ok: true, structure: [] })
    })

    it('should judge a nested measured-run bullet on its own line', async () => {
      const outcome = await measuredRuns(
        '- Placed on `CI`: `bun run check`',
        '  - Median frame time of the redraw: `bun run bench`',
      )

      expect(outcome.structure).toMatchObject([
        { criterion: 'measured-run-unplaced', line: 16 },
      ])
    })
  })

  it('should read only the plan a record names, by its stem', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    await seedPlan('feature-broken.md', '# Broken\n')
    const outcome = await validateRecords(ROOT, 'plans', 'feature-broken')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.records).toBe(1)
    expect(outcome.structure).toEqual([])
    expect(
      outcome.findings.every((f) => f.record === 'feature-broken.md'),
    ).toBe(true)
  })

  it('should refuse a record the folder does not hold', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans', 'feature-absent')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should read the numbered files of a track and never its evidence', async () => {
    await seedFolder('groundwork', 'skew', {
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
    })
    mkdirSync(join(recordsDir(ROOT, 'groundwork'), 'skew', 'evidence'))
    await writeFile(
      join(recordsDir(ROOT, 'groundwork'), 'skew', 'evidence', 'rewrite.md'),
      '**Files to touch:**\n',
    )
    const outcome = await validateRecords(ROOT, 'groundwork', 'skew')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.structure).toMatchObject([
      { criterion: 'S1', record: 'skew', subject: '01-current-state.md' },
    ])
  })

  it('should report an intake field spilling past its line', async () => {
    await seedFolder('intake', 'dump', {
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
    })
    const outcome = await validateRecords(ROOT, 'intake', 'dump')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.structure).toMatchObject([
      { criterion: 'intake-spill', subject: '01-cluster.md', line: 9 },
    ])
  })

  describe('intake bundles', () => {
    const overview = (row: string): string =>
      [
        '---',
        'title: Dump',
        'description: One line',
        'date: 2026-08-04',
        '---',
        '',
        '# Dump',
        '',
        '## Ready',
        '',
        row,
        '',
      ].join('\n')

    const cluster = (fixes: readonly string[]): string =>
      [
        '---',
        'title: Cluster',
        'description: One line',
        '---',
        '',
        ...fixes.flatMap((fix, index) => [
          `### ${index + 1}. Item`,
          '',
          '- **Problem:** a defect',
          `- **Fix:** ${fix}`,
          '- **Worth it:** Yes.',
          '- **You:**',
          '',
        ]),
      ].join('\n')

    it('should report a bundle sharing a folder and no file', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: `01-web.md` items 1 and 2, sharing `web/`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/b.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toMatchObject([
        { kind: 'bundle-unshared', record: 'dump' },
      ])
      expect(outcome.structure).toEqual([])
    })

    it('should report nothing for a bundle whose items cite the file', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: `01-web.md` items 1 and 2, sharing `web/a.ts`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/a.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome).toMatchObject({ findings: [], structure: [] })
    })

    it('should report an unresolvable row under structure and leave findings empty', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: every item in the cluster, sharing `web/a.ts`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/a.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toEqual([])
      expect(outcome.structure).toMatchObject([
        { criterion: 'bundle-unresolved', subject: '00-overview.md', line: 11 },
      ])
    })
  })

  it('should carry the record name on every plan finding', async () => {
    await seedPlan('feature-broken.md', '# Broken\n')
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(
      outcome.findings.every((f) => f.record === 'feature-broken.md'),
    ).toBe(true)
  })

  it('should report a groundwork track missing its README and state file', async () => {
    await seedFolder('groundwork', 'skew', {
      '02-topic.md': frontmatter('title: Topic\ndescription: One line'),
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(kinds(outcome.findings)).toEqual(['index-missing', 'state-missing'])
  })

  const track = (extra: Record<string, string>) =>
    seedFolder('groundwork', 'skew', {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': frontmatter('title: State\ndescription: One line'),
      ...extra,
    })
  const decision = frontmatter('title: Decision\ndescription: One line')
  const handoff = frontmatter('title: Handoff\ndescription: One line')

  it('should report nothing on a track closed on its decision alone', async () => {
    await track({ '06-decision.md': decision })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      records: 1,
      findings: [],
    })
  })

  it('should report nothing on a legacy track closed with a handoff', async () => {
    await track({ '06-decision.md': decision, '07-next-session.md': handoff })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      records: 1,
      findings: [],
    })
  })

  it('should report a track holding a handoff with no decision', async () => {
    await track({ '07-next-session.md': handoff })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toMatchObject([
      { kind: 'closing-partial', subject: '06-' },
    ])
  })

  it('should report a pause note left beside a decision', async () => {
    await track({ '06-decision.md': decision, '99-next-session.md': handoff })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toMatchObject([
      { kind: 'closing-partial', subject: '99-next-session.md' },
    ])
  })

  it('should report nothing on a live track holding a pause note', async () => {
    await track({ '99-next-session.md': handoff })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      findings: [],
    })
  })

  it('should report an index file carrying no opening date', async () => {
    await seedFolder('groundwork', 'skew', {
      'README.md': frontmatter('title: Skew\ndescription: One line'),
      '01-current-state.md': frontmatter('title: State\ndescription: One line'),
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(kinds(outcome.findings)).toEqual(['date-malformed'])
  })

  it('should report a file missing frontmatter fields', async () => {
    await seedFolder('groundwork', 'skew', {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': '# State\n',
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'frontmatter-incomplete',
      message: 'carries no title and no description.',
    })
  })

  it('should skip the item check on the intake handoff file', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '99-next-session.md': [
        '---',
        'title: Handoff',
        'description: One line',
        '---',
        '',
        '### A heading that is not an item',
        '',
      ].join('\n'),
    })

    expect(await validateRecords(ROOT, 'intake')).toMatchObject({
      ok: true,
      findings: [],
    })
  })

  it('should report an intake item whose frontmatter will not parse', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '05-groundwork.md': frontmatter(
        'title: Groundwork\ndescription: Demo: a colon',
      ),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'frontmatter-incomplete',
      record: 'overview',
    })
  })

  it('should report a malformed item inside an intake cluster', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-standards.md': [
        '---',
        'title: Standards',
        'description: One line',
        '---',
        '',
        '### 1. The format sits in three places',
        '',
        '- **Problem:** three surfaces state it',
        '',
      ].join('\n'),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'item-incomplete',
      record: 'overview',
    })
  })

  describe('drive log', () => {
    const overview = frontmatter(
      'title: Drive\ndescription: One line\ndate: 2026-10-27',
    )

    function driveLog(...finding: string[]): string {
      return [
        '# Drive log',
        '',
        '| Setup  | Value     |',
        '| ------ | --------- |',
        '| Commit | `5898e3f` |',
        '',
        '## 01. Layers click leaves a half-hidden frame in place',
        '',
        '`minor` · operator · developer',
        '',
        ...finding,
        '',
      ].join('\n')
    }

    it('should report no structure entry on a long labeled field', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(`- **Saw:** ${'a'.repeat(300)}`),
      })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })

    it('should report a long unlabeled drive log bullet under its subject', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(`- Saw: ${'a'.repeat(300)}`),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'drive')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toEqual([])
      expect(outcome.structure).toMatchObject([
        {
          criterion: 'S4',
          record: 'drive',
          subject: 'evidence/drive-log.md',
          line: 11,
        },
      ])
    })

    it('should report nothing on a log in the finding shape', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(
          '- **Did:** clicked the frame in Layers',
          '- **Saw:** the view stayed put, with 64% of the frame under the panel edge',
          '- **Cause:** from code, the reveal acts only when the box is wholly outside the view',
          '- **Evidence:** `evidence/01-partial-no-pan.png`',
          '- **Decision (operator):** center the frame unless it is wholly visible',
        ),
      })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })

    it('should read an intake folder with no drive log as before', async () => {
      await seedFolder('intake', 'drive', { '00-overview.md': overview })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })
  })

  it('should count folders rather than the files inside them', async () => {
    await seedFolder('intake', 'first', {
      '00-overview.md': frontmatter(
        'title: One\ndescription: One line\ndate: 2026-08-04',
      ),
    })
    await seedFolder('intake', 'second', {
      '00-overview.md': frontmatter(
        'title: Two\ndescription: One line\ndate: 2026-08-04',
      ),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome).toMatchObject({ ok: true, records: 2, findings: [] })
  })
})

describe('validating session maps', () => {
  async function seedMaps(files: Readonly<Record<string, string>>) {
    const dir = recordsDir(ROOT, 'sessions')
    mkdirSync(dir, { recursive: true })
    await Promise.all(
      Object.entries(files).map(([name, body]) =>
        writeFile(join(dir, name), body),
      ),
    )
  }

  function mapOf(words: number): string {
    const body = Array.from({ length: words }, () => 'word').join(' ')
    return `---\ntitle: Session map\ndescription: x\n---\n\n# Session map\n\n${body}\n`
  }

  it('should read session maps from the dispatch folder', () => {
    expect(recordsDir(ROOT, 'sessions')).toBe(join(ROOT, '.canon', 'dispatch'))
  })

  it('should report a map over the cap and count no file beside it', async () => {
    await seedMaps({
      'session-orchestrator.md': mapOf(639),
      'preferences.md': mapOf(900),
      'launch.md': mapOf(900),
      'prompts.md': mapOf(900),
      'session.md': mapOf(900),
    })
    const outcome = await validateRecords(ROOT, 'sessions')

    expect(outcome).toEqual({
      ok: true,
      kind: 'sessions',
      records: 1,
      findings: [],
      structure: [],
      length: [
        { record: 'session-orchestrator.md', words: 639, cap: 350, over: true },
      ],
    })
  })

  it('should narrow to the map a stem names', async () => {
    await seedMaps({
      'session-orchestrator.md': mapOf(10),
      'session-worker.md': mapOf(20),
    })
    const outcome = await validateRecords(ROOT, 'sessions', 'session-worker')

    expect(outcome).toMatchObject({
      ok: true,
      length: [
        { record: 'session-worker.md', words: 20, cap: 350, over: false },
      ],
    })
  })

  it('should refuse a stem with no map', async () => {
    await seedMaps({ 'session-orchestrator.md': mapOf(10) })
    const outcome = await validateRecords(ROOT, 'sessions', 'session-absent')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should refuse a project with no dispatch folder', async () => {
    const outcome = await validateRecords(ROOT, 'sessions')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-folder' })
  })

  it('should carry no length on another kind', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).not.toHaveProperty('length')
  })
})

describe('validating the preferences file', () => {
  async function seedDispatch(files: Readonly<Record<string, string>>) {
    const dir = join(ROOT, '.canon', 'dispatch')
    mkdirSync(dir, { recursive: true })
    await Promise.all(
      Object.entries(files).map(([name, body]) =>
        writeFile(join(dir, name), body),
      ),
    )
  }

  it('should report a file past the cap without a finding', async () => {
    const body = Array.from({ length: 151 }, () => 'word').join(' ')
    await seedDispatch({
      'preferences.md': `# Operator preferences\n\n${body}\n`,
      'launch.md': body,
    })
    const outcome = await validateRecords(ROOT, 'preferences')

    expect(outcome).toEqual({
      ok: true,
      kind: 'preferences',
      records: 1,
      findings: [],
      structure: [],
      length: [{ record: 'preferences.md', words: 151, cap: 150, over: true }],
    })
  })

  it('should answer no-record where the folder holds no preferences file', async () => {
    await seedDispatch({ 'launch.md': 'word' })
    const outcome = await validateRecords(ROOT, 'preferences')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should answer no-record where the project has no dispatch folder', async () => {
    const outcome = await validateRecords(ROOT, 'preferences')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should refuse a name that is not the preferences file', async () => {
    await seedDispatch({ 'preferences.md': 'word', 'launch.md': 'word' })
    const outcome = await validateRecords(ROOT, 'preferences', 'launch')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })
})
