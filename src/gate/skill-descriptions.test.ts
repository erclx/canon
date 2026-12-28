import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MeasureContext } from '@/gate/measures'
import { SKILL_DESCRIPTION_CAP, skillDescriptionTotal } from '@/gate/measures'

describe('skillDescriptionTotal', () => {
  let root: string

  const refuse = () => {
    throw new Error('skillDescriptionTotal reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const writeSkill = (name: string, frontmatter: string): void => {
    const dir = join(root, 'claude', 'skills', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\n${frontmatter}---\n\n# Skill\n`,
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-skill-descriptions-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reports the total of every shipped description under the ceiling', async () => {
    writeSkill('git-commit', 'description: Commits.\n')
    writeSkill('git-pr', 'description: Opens a PR.\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('19 description characters')
  })

  const writeSkills = (count: number, length: number): void => {
    for (let index = 0; index < count; index += 1) {
      writeSkill(`skill-${index}`, `description: ${'a'.repeat(length)}\n`)
    }
  }

  it('passes a description exactly at the cap', async () => {
    writeSkill(
      'git-commit',
      `description: ${'a'.repeat(SKILL_DESCRIPTION_CAP)}\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails a description one character past the cap, naming the skill', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)
    writeSkill('git-pr', 'description: Opens a PR.\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('git-commit (301)')
    expect(report.failure).not.toContain('git-pr')
  })

  it('names every description past the cap, longest first', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)
    writeSkill('git-pr', `description: ${'b'.repeat(450)}\n`)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('git-pr (450), git-commit (301)')
  })

  it('points a cap failure at the frontmatter reference', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain(
      'claude/skills/write-skill/references/skill-frontmatter.md',
    )
  })

  it('passes a total exactly at the ceiling', async () => {
    writeSkills(80, 300)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails one character past the ceiling', async () => {
    writeSkills(80, 300)
    writeSkill('git-pr', 'description: b\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('24001 description characters')
  })

  it('leaves a user-only skill out of the total and the count', async () => {
    writeSkills(80, 300)
    writeSkill(
      'prompt-one-off',
      `description: ${'b'.repeat(200)}\ndisable-model-invocation: true\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain(
      '24000 description characters across 80 shipped skills Claude can start',
    )
  })

  it('holds a user-only skill to the cap', async () => {
    writeSkill(
      'prompt-one-off',
      `description: ${'b'.repeat(301)}\ndisable-model-invocation: true\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('prompt-one-off (301)')
  })

  it('names the three longest skills and leaves the shortest out', async () => {
    writeSkills(80, 299)
    writeSkill('git-commit', `description: ${'a'.repeat(300)}\n`)
    writeSkill('git-pr', `description: ${'b'.repeat(300)}\n`)
    writeSkill('git-ship', `description: ${'c'.repeat(300)}\n`)
    writeSkill('git-branch', 'description: d\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain(
      'git-commit (300), git-pr (300), git-ship (300)',
    )
    expect(report.failure).not.toContain('git-branch')
  })

  it('counts a skill with no description as zero', async () => {
    writeSkill('git-commit', 'description: Commits.\n')
    writeSkill('git-pr', '')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('8 description characters')
  })

  it('reports a project carrying no shipped corpus as unmeasured', async () => {
    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('claude/skills')
  })
})
