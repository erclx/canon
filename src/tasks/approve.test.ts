import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { planAnswers } from '@/tasks/answers'
import { approvePlan } from '@/tasks/approve'

const SESSION_ID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0'
const CLAIM = {
  name: 'planner-canon',
  sessionId: SESSION_ID,
  date: '2026-12-28',
}
const APPROVAL = `operator, 2026-12-28, in planner-canon (${SESSION_ID})`

let ROOT: string

const planFile = () => join(ROOT, '.canon', 'plans', 'feature-gate.md')
const readPlan = () => readFile(planFile(), 'utf8')
const seedPlan = (text: string) => writeFile(planFile(), text)

describe('approvePlan', () => {
  beforeEach(() => {
    ROOT = mkdtempSync(join(tmpdir(), 'tasks-approve-'))
    mkdirSync(join(ROOT, '.canon', 'plans', 'archive'), { recursive: true })
  })

  afterEach(() => rmSync(ROOT, { recursive: true, force: true }))

  it('should write the line under the opening paragraph', async () => {
    await seedPlan('# Feature: A gate\n\nWhy it exists.\n\n## Summary\n\n- x\n')

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toEqual({
      ok: true,
      plan: '.canon/plans/feature-gate.md',
      action: 'added',
      approved: APPROVAL,
      replaced: undefined,
    })
    await expect(readPlan()).resolves.toBe(
      `# Feature: A gate\n\nWhy it exists.\n\nApproved: ${APPROVAL}\n\n## Summary\n\n- x\n`,
    )
  })

  it('should write a line the launch gate reads as approved', async () => {
    await seedPlan(
      '# Feature: A gate\n\n## Questions\n\n1. Which?\n   - Suggested: needs your call, both cost the same\n   - Answer:\n',
    )

    await approvePlan(ROOT, 'gate', CLAIM)

    await expect(planAnswers(ROOT, 'gate')).resolves.toMatchObject({
      launchable: true,
      approved: APPROVAL,
    })
  })

  it('should place the line above a first section written as a bold marker', async () => {
    await seedPlan('# Feature: A gate\n\n**Files to touch:**\n\n- `a.ts`: x\n')

    await approvePlan(ROOT, 'gate', CLAIM)

    await expect(readPlan()).resolves.toBe(
      `# Feature: A gate\n\nApproved: ${APPROVAL}\n\n**Files to touch:**\n\n- \`a.ts\`: x\n`,
    )
  })

  it('should replace an earlier approval rather than add a second', async () => {
    await seedPlan(
      '# Feature: A gate\n\nWhy.\n\nApproved: operator, 2026-12-01, in planner-old\n\n## Summary\n',
    )

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toMatchObject({
      action: 'replaced',
      replaced: 'operator, 2026-12-01, in planner-old',
    })
    await expect(readPlan()).resolves.toBe(
      `# Feature: A gate\n\nWhy.\n\nApproved: ${APPROVAL}\n\n## Summary\n`,
    )
  })

  it('should leave one line where a plan carried two', async () => {
    await seedPlan(
      '# Feature: A gate\n\nApproved: operator, 2026-12-01, in planner-old\nApproved: operator, 2026-12-02, in planner-new\n\n## Summary\n',
    )

    await approvePlan(ROOT, 'gate', CLAIM)

    await expect(readPlan()).resolves.toBe(
      `# Feature: A gate\n\nApproved: ${APPROVAL}\n\n## Summary\n`,
    )
  })

  it('should replace an approval that cites an intake', async () => {
    const citing =
      'operator, 2026-12-26, by the reach in `.canon/intake/310-triage/00-overview.md`'
    await seedPlan(`# Feature: A gate\n\nApproved: ${citing}\n\n## Summary\n`)

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toMatchObject({ action: 'replaced', replaced: citing })
    await expect(readPlan()).resolves.not.toContain('310-triage')
  })

  it('should change nothing on a repeat call', async () => {
    await seedPlan('# Feature: A gate\n\nWhy.\n\n## Summary\n')
    await approvePlan(ROOT, 'gate', CLAIM)
    const before = await readPlan()

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toMatchObject({ ok: true, action: 'unchanged' })
    await expect(readPlan()).resolves.toBe(before)
  })

  it('should leave an example of the line inside a code block alone', async () => {
    const example = '```text\nApproved: operator, 2026-01-01, in example\n```'
    await seedPlan(`# Feature: A gate\n\n${example}\n\n## Summary\n`)

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toMatchObject({ action: 'added', replaced: undefined })
    await expect(readPlan()).resolves.toBe(
      `# Feature: A gate\n\n${example}\n\nApproved: ${APPROVAL}\n\n## Summary\n`,
    )
  })

  it.each([
    ['a comma', ',', 'plan, take two'],
    ['a slash', '/', 'canon/planner'],
    ['a backtick', '`', 'the `gate` planner'],
  ])(
    'should refuse a session name holding %s and name it',
    async (_, character, name) => {
      await seedPlan('# Feature: A gate\n\n## Summary\n')
      const before = await readPlan()

      const outcome = await approvePlan(ROOT, 'gate', { ...CLAIM, name })

      expect(outcome).toMatchObject({ ok: false, reason: 'bad-name' })
      expect(outcome).toHaveProperty(
        'message',
        expect.stringContaining(`"${character}"`),
      )
      await expect(readPlan()).resolves.toBe(before)
    },
  )

  it('should refuse a session name the gate reads as prose', async () => {
    await seedPlan('# Feature: A gate\n\n## Summary\n')

    const outcome = await approvePlan(ROOT, 'gate', {
      ...CLAIM,
      name: 'the planner',
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-name' })
  })

  it('should refuse a plan whose opening code block never closes', async () => {
    const text = '# Feature: A gate\n\n```text\nopen\n\n## Summary\n'
    await seedPlan(text)

    const outcome = await approvePlan(ROOT, 'gate', CLAIM)

    expect(outcome).toMatchObject({ ok: false, reason: 'unplaced' })
    await expect(readPlan()).resolves.toBe(text)
  })

  it('should approve a plan given by path under a relative root', async () => {
    await seedPlan('# Feature: A gate\n\n## Summary\n')

    const outcome = await approvePlan(
      relative(process.cwd(), ROOT),
      '.canon/plans/feature-gate.md',
      CLAIM,
    )

    expect(outcome).toMatchObject({ ok: true, action: 'added' })
  })

  it('should refuse a file outside the plans folder and leave it alone', async () => {
    const stray = join(ROOT, 'README.md')
    await writeFile(stray, '# Read me\n')

    const outcome = await approvePlan(ROOT, 'README.md', CLAIM)

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
    await expect(readFile(stray, 'utf8')).resolves.toBe('# Read me\n')
  })
})
