import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type AnswersOutcome,
  planAnswers,
  planCandidates,
  resolvePlanReference,
} from '@/tasks/answers'

let ROOT: string

interface QuestionFixture {
  readonly suggested: string
  readonly evidence?: string
  readonly answer?: string
}

function planBody(
  questions: readonly QuestionFixture[],
  approved?: string,
): string {
  const block = questions.flatMap(
    ({ suggested, evidence, answer = '' }, index) => [
      `${index + 1}. Question ${index + 1}?`,
      `   - Suggested: ${suggested}`,
      ...(evidence === undefined ? [] : [`   - Evidence: ${evidence}`]),
      `   - Answer:${answer ? ` ${answer}` : ''}`,
    ],
  )

  return [
    '# Feature: A plan under test',
    '',
    ...(approved === undefined ? [] : [approved, '']),
    '## Summary',
    '',
    '- It ships something.',
    '',
    '**Files to touch:**',
    '',
    '- `src/a.ts`: the thing.',
    '',
    '**Questions:**',
    '',
    ...block,
    '',
  ].join('\n')
}

async function writePlan(
  slug: string,
  questions: readonly QuestionFixture[],
  approved?: string,
): Promise<void> {
  await writeFile(
    join(ROOT, '.canon', 'plans', `feature-${slug}.md`),
    planBody(questions, approved),
    'utf8',
  )
}

function assertOk(
  outcome: AnswersOutcome,
): asserts outcome is Extract<AnswersOutcome, { ok: true }> {
  expect(outcome.ok).toBe(true)
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'answers-'))
  mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('planAnswers', () => {
  it('should hold a plan whose operator call still has an empty answer slot', async () => {
    await writePlan('gate', [
      { suggested: 'needs your call, the two shapes cost the same.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
    expect(outcome.open).toHaveLength(1)
  })

  it('should hold an operator call carrying an Evidence line as one without', async () => {
    await writePlan('gate', [
      {
        suggested: 'needs your call, the two shapes cost the same.',
        evidence: 'none, preference',
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
    expect(outcome.open).toEqual([
      { label: '1. Question 1?', why: 'the two shapes cost the same.' },
    ])
  })

  it('should launch the same plan once the operator has filled the slot', async () => {
    await writePlan('gate', [
      {
        suggested: 'needs your call, the two shapes cost the same.',
        answer: 'Take the second.',
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(true)
    expect(outcome.open).toEqual([])
  })

  it('should name the question and the reason rather than report a count', async () => {
    await writePlan('gate', [
      {
        suggested: 'needs your call, it turns on how loud you want the report.',
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.open[0]?.label).toBe('1. Question 1?')
    expect(outcome.open[0]?.why).toBe(
      'it turns on how loud you want the report.',
    )
  })

  it('should strip a full stop as well as a comma from in front of the reason', async () => {
    await writePlan('gate', [
      { suggested: 'needs your call. Retiring is also defensible.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.open[0]?.why).toBe('Retiring is also defensible.')
  })

  it('should launch a plan whose blank slots sit under ordinary suggestions', async () => {
    await writePlan('gate', [
      { suggested: 'the first, since the group already carries a verb.' },
      { suggested: 'the verb, since a rule the model talks past is not one.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(true)
  })

  it('should report every open call when a plan carries more than one', async () => {
    await writePlan('gate', [
      { suggested: 'needs your call, the first.' },
      { suggested: 'a technical default settles it.' },
      { suggested: 'needs your call, the third.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.open.map(({ label }) => label)).toEqual([
      '1. Question 1?',
      '3. Question 3?',
    ])
  })

  it('should read an operator call the author capitalized', async () => {
    await writePlan('gate', [
      { suggested: 'Needs your call, the standard writes it lowercase.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
  })

  it('should not garble a canonical reason mentioning the paraphrase itself', async () => {
    await writePlan('gate', [
      {
        suggested:
          "needs your call, since the operator's call outranks a default.",
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.open[0]?.why).toBe(
      "since the operator's call outranks a default.",
    )
  })

  it("should hold a plan carrying the operator's call paraphrase", async () => {
    await writePlan('gate', [
      {
        suggested: "needs operator's call, the paraphrase this task measured.",
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
    expect(outcome.open[0]?.why).toBe('the paraphrase this task measured.')
  })

  it("should hold a plan carrying the the-operator's-call paraphrase", async () => {
    await writePlan('gate', [
      {
        suggested:
          "needs the operator's call, the longer variant this task measured.",
      },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
    expect(outcome.open[0]?.why).toBe('the longer variant this task measured.')
  })

  it('should hold a plan staging a batch inside one file', async () => {
    await writeFile(
      join(ROOT, '.canon', 'plans', 'feature-staged.md'),
      [
        '# Feature: A staged plan',
        '',
        '## Summary',
        '',
        '- It ships something.',
        '',
        '**Batch 1: The first slice**',
        '',
        '**Files to touch:**',
        '',
        '- `src/a.ts`: the thing.',
        '',
      ].join('\n'),
      'utf8',
    )

    const outcome = await planAnswers(ROOT, 'staged')

    assertOk(outcome)
    expect(outcome.launchable).toBe(false)
    expect(outcome.open.map(({ label }) => label)).toContain('Batch staging')
  })

  describe('a plan carrying an approval line', () => {
    const APPROVED = 'Approved: operator, 2026-11-22, in planner-deploy'

    it('should launch an approved plan and list its untyped operator call as deferred', async () => {
      await writePlan(
        'gate',
        [
          {
            suggested: 'needs your call, the real host stays out of the plan.',
          },
        ],
        APPROVED,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
      expect(outcome.open).toEqual([])
      expect(outcome.deferred).toEqual([
        {
          label: '1. Question 1?',
          why: 'the real host stays out of the plan.',
        },
      ])
    })

    it('should defer an approved operator call carrying an Evidence line', async () => {
      await writePlan(
        'gate',
        [
          {
            suggested: 'needs your call, the real host stays out of the plan.',
            evidence: 'none, preference',
          },
        ],
        APPROVED,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.deferred).toEqual([
        {
          label: '1. Question 1?',
          why: 'the real host stays out of the plan.',
        },
      ])
    })

    it('should report the approval line the planner wrote', async () => {
      await writePlan('gate', [], APPROVED)

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.approved).toBe('operator, 2026-11-22, in planner-deploy')
    })

    it('should defer nothing when the approved plan carries no operator call', async () => {
      await writePlan(
        'gate',
        [{ suggested: 'the first, since the group already carries a verb.' }],
        APPROVED,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
      expect(outcome.deferred).toEqual([])
    })

    it('should let a typed answer win over the approval rather than defer it', async () => {
      await writePlan(
        'gate',
        [
          {
            suggested: 'needs your call, the two shapes cost the same.',
            answer: 'Take the second.',
          },
        ],
        APPROVED,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.deferred).toEqual([])
    })

    it('should read a blank approval line as no approval', async () => {
      await writePlan(
        'gate',
        [{ suggested: 'needs your call, the two shapes cost the same.' }],
        'Approved:',
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.approved).toBeNull()
      expect(outcome.launchable).toBe(false)
    })

    it('should ignore an approval line written below the first section', async () => {
      await writeFile(
        join(ROOT, '.canon', 'plans', 'feature-gate.md'),
        `${planBody([{ suggested: 'needs your call, the two shapes cost the same.' }])}\n${APPROVED}\n`,
        'utf8',
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.approved).toBeNull()
      expect(outcome.launchable).toBe(false)
    })
  })

  describe('a plan approved by the reach of an intake', () => {
    const CITING =
      'Approved: operator, 2026-12-26, by the reach in `.canon/intake/310-triage/00-overview.md`'
    const BUILDS =
      '- Reach: builds, covering 2 items, agreed by the operator on 2026-12-26'
    const PLANS =
      '- Reach: plans, covering 2 items, agreed by the operator on 2026-12-27'

    async function writeCitingPlan(
      weight: string,
      questions: readonly QuestionFixture[] = [],
      approved = CITING,
    ): Promise<void> {
      const body = planBody(questions, approved).replace(
        '**Files to touch:**',
        `## Weight\n\n- **Weight:** ${weight}\n\n**Files to touch:**`,
      )
      await writeFile(
        join(ROOT, '.canon', 'plans', 'feature-gate.md'),
        body,
        'utf8',
      )
    }

    async function writeReach(...lines: readonly string[]): Promise<void> {
      const folder = join(ROOT, '.canon', 'intake', '310-triage')
      mkdirSync(folder, { recursive: true })
      await writeFile(
        join(folder, '00-overview.md'),
        ['# Triage', '', '## Ready', '', ...lines, ''].join('\n'),
        'utf8',
      )
    }

    async function writeItems(count: number): Promise<void> {
      const items = Array.from(
        { length: count },
        (_, index) => `### ${index + 1}. A finding\n\n- **You:** ok\n`,
      )
      await writeFile(
        join(ROOT, '.canon', 'intake', '310-triage', '01-cli.md'),
        `# CLI\n\n${items.join('\n')}`,
        'utf8',
      )
    }

    async function writeTask(intake: string): Promise<void> {
      await writeFile(
        join(ROOT, '.canon', 'tasks', 'v01.0-gate.md'),
        [
          '# Gate',
          '',
          'Plan: [feature-gate](../plans/feature-gate.md)',
          `Intake: [${intake}](../intake/${intake}/)`,
          '',
        ].join('\n'),
        'utf8',
      )
    }

    beforeEach(async () => {
      await writeReach(BUILDS)
      await writeItems(2)
      await writeTask('310-triage')
    })

    it('should launch a light plan with no question for the operator', async () => {
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.open).toEqual([])
      expect(outcome.launchable).toBe(true)
      expect(outcome.approved).toContain('310-triage')
    })

    it('should read the intake of a task parked in the backlog folder', async () => {
      await rm(join(ROOT, '.canon', 'tasks', 'v01.0-gate.md'))
      const backlog = join(ROOT, '.canon', 'tasks', 'backlog')
      mkdirSync(backlog)
      await writeFile(
        join(backlog, 'v01.0-gate.md'),
        '# Gate\n\nPlan: [feature-gate](../../plans/feature-gate.md)\nIntake: [310-triage](../../intake/310-triage/)\n',
      )
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should launch a light plan whose operator call was answered', async () => {
      await writeCitingPlan('light', [
        { suggested: 'needs your call, either works.', answer: 'the first' },
      ])

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it.each(['medium', 'heavy', '<light, medium, or heavy>'])(
      'should hold a plan whose weight reads %s and drop its approval',
      async (weight) => {
        await writeCitingPlan(weight)

        const outcome = await planAnswers(ROOT, 'gate')

        assertOk(outcome)
        expect(outcome.launchable).toBe(false)
        expect(outcome.approved).toBeNull()
        expect(outcome.open).toEqual([
          {
            label: 'Approval reach',
            why: expect.stringContaining('light') as string,
          },
        ])
      },
    )

    it('should hold a light plan with an open operator call rather than defer it', async () => {
      await writeCitingPlan('light', [
        { suggested: 'needs your call, either works.' },
      ])

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.deferred).toEqual([])
      expect(outcome.open.map(({ label }) => label)).toEqual([
        '1. Question 1?',
        'Approval reach',
      ])
    })

    it.each([
      ['by name alone', 'planner-one-yes-reach'],
      [
        'by name and id',
        'Plan v241.5–v242.1 tasks (0059df2e-cb20-4bd2-949f-e9eb54e8d7e4)',
      ],
    ])(
      'should launch a medium plan citing its session %s',
      async (_, session) => {
        await writeCitingPlan(
          'medium',
          [{ suggested: 'needs your call, either works.' }],
          `Approved: operator, 2026-12-26, in ${session}`,
        )

        const outcome = await planAnswers(ROOT, 'gate')

        assertOk(outcome)
        expect(outcome.launchable).toBe(true)
        expect(outcome.deferred).toHaveLength(1)
      },
    )

    it.each([
      ['a later line narrows the reach', [BUILDS, PLANS]],
      ['the later line is written first', [PLANS, BUILDS]],
      [
        'the last of two same-day lines narrows it',
        [BUILDS, PLANS.replace('27', '26')],
      ],
      ['a reach line cannot be read', [BUILDS, '- Reach: plans only']],
      ['no reach was recorded', ['- one item']],
      ['a narrowing line is bold', [BUILDS, '- **Reach:** plans']],
      ['a narrowing line takes a star', [BUILDS, PLANS.replace('-', '*')]],
      ['a narrowing line has no bullet', [BUILDS, PLANS.slice(2)]],
      ['a narrowing line spaces its colon', [BUILDS, '- Reach : plans']],
      ['a narrowing line drops its colon', [BUILDS, PLANS.replace(':', '')]],
    ])('should hold a light plan when %s', async (_, lines) => {
      await writeReach(...lines)
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open.map(({ label }) => label)).toEqual(['Approval reach'])
    })

    it('should launch when a later line widens the reach to builds', async () => {
      await writeReach(PLANS.replace('27', '25'), BUILDS)
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should hold a plan whose task came from another intake', async () => {
      await writeTask('311-triage')
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open[0]?.why).toContain('310-triage')
    })

    it.each([
      ['names no overview', 'by the reach the operator gave'],
      [
        'names an absent folder',
        'by the reach in `.canon/intake/999-gone/00-overview.md`',
      ],
    ])('should hold a plan whose citation %s', async (_, citation) => {
      await writeCitingPlan(
        'light',
        [],
        `Approved: operator, 2026-12-26, ${citation}`,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.approved).toBeNull()
    })

    it.each([
      'by the 310-triage reach',
      'by their yes to 310-triage',
      'in intake 310-triage',
      'in the reach they gave',
      'in planner-gate, by the 310-triage reach',
      'in `.canon/intake/310-triage/00-overview.md`',
    ])('should hold a medium plan approved "%s"', async (wording) => {
      await writeCitingPlan(
        'medium',
        [],
        `Approved: operator, 2026-12-26, ${wording}`,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.approved).toBeNull()
    })

    it.each([
      'in Feature one yes reach plan',
      'in planner-gate, "yes, build it"',
    ])('should launch a medium plan approved "%s"', async (wording) => {
      await writeCitingPlan(
        'medium',
        [],
        `Approved: operator, 2026-12-26, ${wording}`,
      )

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should hold a light plan once an item joins the folder after the yes', async () => {
      await writeItems(3)
      await writeCitingPlan('light')

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open[0]?.why).toContain('3')
    })

    it.each([BUILDS, PLANS])(
      'should hold a plan with no approval when its intake records "%s"',
      async (line) => {
        await writeReach(line)
        await writePlan('gate', [])

        const outcome = await planAnswers(ROOT, 'gate')

        assertOk(outcome)
        expect(outcome.launchable).toBe(false)
        expect(outcome.open.map(({ label }) => label)).toEqual([
          'Approval reach',
        ])
      },
    )

    it('should launch a plan with no approval when its intake records no reach', async () => {
      await writeReach('- Reach a target with the setup step (item 3)')
      await writePlan('gate', [])

      const outcome = await planAnswers(ROOT, 'gate')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })
  })

  describe('a plan stacked on a live sibling', () => {
    const FILES = ['a', 'b', 'c', 'd'].map((name) => `src/${name}.ts`)

    async function writeStacked(extra: readonly string[]): Promise<void> {
      const entries = FILES.map((path) => `- \`${path}\`: the change.`)
      const write = (slug: string, constraints: readonly string[]) =>
        writeFile(
          join(ROOT, '.canon', 'plans', `feature-${slug}.md`),
          [
            `# Feature: ${slug}`,
            '',
            '**Constraints:**',
            '',
            ...constraints.map((line) => `- ${line}`),
            '',
            '**Files to touch:**',
            '',
            ...entries,
            '',
          ].join('\n'),
          'utf8',
        )

      await write('parent', [])
      await write('child', ['Stacks on `feature-parent`.', ...extra])
    }

    it('should hold the child with a Stacked sibling entry', async () => {
      await writeStacked([])

      const outcome = await planAnswers(ROOT, 'child')

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open.map(({ label }) => label)).toContain(
        'Stacked sibling',
      )
    })

    it('should launch the parent', async () => {
      await writeStacked([])

      const outcome = await planAnswers(ROOT, 'parent')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should launch the child once a Judged apart line gives a reason', async () => {
      await writeStacked([
        'Judged apart from `feature-parent`: a contract the child builds against.',
      ])

      const outcome = await planAnswers(ROOT, 'child')

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })
  })

  describe('a plan in a fan-in set', () => {
    async function writeConstrained(
      slug: string,
      constraints: readonly string[],
    ): Promise<void> {
      await writeFile(
        join(ROOT, '.canon', 'plans', `feature-${slug}.md`),
        [
          `# Feature: ${slug}`,
          '',
          '**Constraints:**',
          '',
          ...constraints.map((line) => `- ${line}`),
          '',
          '**Files to touch:**',
          '',
          '- `src/a.ts`: the change.',
          '',
        ].join('\n'),
        'utf8',
      )
    }

    const MEMBER = 'Fan-in member of `feature-whole`.'
    const INTEGRATOR = 'Fans in `feature-a` and `feature-b`.'

    function pushed(branches: readonly string[]) {
      return async (_root: string, branch: string) => branches.includes(branch)
    }

    it('should hold a member whose integrator is absent with a Fan-in set entry', async () => {
      await writeConstrained('a', [MEMBER])

      const outcome = await planAnswers(ROOT, 'a', pushed([]))

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open.map(({ label }) => label)).toEqual(['Fan-in set'])
    })

    it('should launch a member its integrator lists', async () => {
      await writeConstrained('a', [MEMBER])
      await writeConstrained('b', [MEMBER])
      await writeConstrained('whole', [INTEGRATOR])

      const outcome = await planAnswers(ROOT, 'a', pushed([]))

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should hold the integrator naming the one member branch absent from origin', async () => {
      await writeConstrained('a', [MEMBER])
      await writeConstrained('b', [MEMBER])
      await writeConstrained('whole', [INTEGRATOR])

      const outcome = await planAnswers(ROOT, 'whole', pushed(['feat/a']))

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open).toHaveLength(1)
      expect(outcome.open[0]?.label).toBe('Fan-in pending')
      expect(outcome.open[0]?.why).toContain('`feat/b`')
      expect(outcome.open[0]?.why).not.toContain('`feat/a`')
    })

    it('should launch the integrator once every member branch is on origin', async () => {
      await writeConstrained('a', [MEMBER])
      await writeConstrained('b', [MEMBER])
      await writeConstrained('whole', [INTEGRATOR])

      const outcome = await planAnswers(
        ROOT,
        'whole',
        pushed(['feat/a', 'feat/b']),
      )

      assertOk(outcome)
      expect(outcome.launchable).toBe(true)
    })

    it('should hold the integrator when the ref read fails', async () => {
      await writeConstrained('a', [MEMBER])
      await writeConstrained('b', [MEMBER])
      await writeConstrained('whole', [INTEGRATOR])

      const outcome = await planAnswers(ROOT, 'whole', async () => null)

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open.map(({ label }) => label)).toEqual(['Fan-in pending'])
    })

    it('should hold an integrator listing an archived member even with its branch on origin', async () => {
      await writeConstrained('a', [MEMBER])
      await writeConstrained('whole', [INTEGRATOR])

      const outcome = await planAnswers(
        ROOT,
        'whole',
        pushed(['feat/a', 'feat/b']),
      )

      assertOk(outcome)
      expect(outcome.launchable).toBe(false)
      expect(outcome.open.map(({ label }) => label)).toEqual(['Fan-in set'])
    })

    it('should never read refs for a plan carrying no fan-in bullet', async () => {
      await writeConstrained('plain', ['Measured against `abc` on 2026-10-18'])
      const read = async (): Promise<boolean | null> => {
        throw new Error('read refs for a plain plan')
      }

      const outcome = await planAnswers(ROOT, 'plain', read)

      assertOk(outcome)
      expect(outcome.open).toEqual([])
    })
  })

  it('should launch an ordinary plan carrying no staged batch', async () => {
    await writePlan('gate', [
      { suggested: 'the first, since the group already carries a verb.' },
    ])

    const outcome = await planAnswers(ROOT, 'gate')

    assertOk(outcome)
    expect(outcome.launchable).toBe(true)
  })

  it('should launch a plan carrying no questions section at all', async () => {
    await writeFile(
      join(ROOT, '.canon', 'plans', 'feature-bare.md'),
      [
        '# Feature: Bare',
        '',
        '**Files to touch:**',
        '',
        '- `src/a.ts`: it.',
        '',
      ].join('\n'),
      'utf8',
    )

    const outcome = await planAnswers(ROOT, 'bare')

    assertOk(outcome)
    expect(outcome.launchable).toBe(true)
  })

  it('should refuse a reference that resolves to no file', async () => {
    const outcome = await planAnswers(ROOT, 'absent')

    expect(outcome.ok).toBe(false)
    expect(outcome.ok === false && outcome.reason).toBe('no-plan')
  })

  it('should refuse an empty reference as bad input rather than as a missing plan', async () => {
    const outcome = await planAnswers(ROOT, '  ')

    expect(outcome.ok).toBe(false)
    expect(outcome.ok === false && outcome.reason).toBe('bad-input')
  })

  it('should read a plan named by path as well as by slug', async () => {
    await writePlan('gate', [{ suggested: 'needs your call, either.' }])

    const outcome = await planAnswers(ROOT, '.canon/plans/feature-gate.md')

    assertOk(outcome)
    expect(outcome.plan).toBe(join('.canon', 'plans', 'feature-gate.md'))
  })

  it('should read the task-relative link a board row writes', async () => {
    await writePlan('gate', [{ suggested: 'needs your call, either.' }])

    const outcome = await planAnswers(ROOT, '../plans/feature-gate.md')

    assertOk(outcome)
    expect(outcome.plan).toBe(join('.canon', 'plans', 'feature-gate.md'))
    expect(outcome.launchable).toBe(false)
  })

  it('should refuse a plan sitting in the archive as already shipped', async () => {
    mkdirSync(join(ROOT, '.canon', 'plans', 'archive'), { recursive: true })
    await writeFile(
      join(ROOT, '.canon', 'plans', 'archive', 'feature-gate.md'),
      planBody([{ suggested: 'a technical default settles it.' }]),
      'utf8',
    )

    const outcome = await planAnswers(
      ROOT,
      '.canon/plans/archive/feature-gate.md',
    )

    expect(outcome.ok).toBe(false)
    expect(outcome.ok === false && outcome.reason).toBe('archived')
  })

  it('should name every base it looked under when nothing resolves', async () => {
    const outcome = await planAnswers(ROOT, '../plans/feature-absent.md')

    expect(outcome.ok).toBe(false)
    expect(outcome.ok === false && outcome.message).toContain(
      join('.canon', 'plans', 'feature-absent.md'),
    )
  })
})

describe('resolvePlanReference', () => {
  it('should carry both the absolute path and the root-relative spelling', async () => {
    await writePlan('gate', [])

    const outcome = resolvePlanReference(ROOT, 'gate')

    expect(outcome.ok).toBe(true)
    expect(outcome.ok === true && outcome.path).toBe(
      join(ROOT, '.canon', 'plans', 'feature-gate.md'),
    )
    expect(outcome.ok === true && outcome.plan).toBe(
      join('.canon', 'plans', 'feature-gate.md'),
    )
  })

  it('should refuse a plan in the archive without reading its questions', async () => {
    mkdirSync(join(ROOT, '.canon', 'plans', 'archive'), { recursive: true })
    await writeFile(
      join(ROOT, '.canon', 'plans', 'archive', 'feature-gate.md'),
      planBody([]),
      'utf8',
    )

    const outcome = resolvePlanReference(
      ROOT,
      '.canon/plans/archive/feature-gate.md',
    )

    expect(outcome.ok === false && outcome.reason).toBe('archived')
  })

  it('should refuse an absolute archived path under a relative root', async () => {
    const archive = join(ROOT, '.canon', 'plans', 'archive')
    mkdirSync(archive, { recursive: true })
    const plan = join(archive, 'feature-gate.md')
    await writeFile(plan, planBody([]), 'utf8')

    const outcome = resolvePlanReference(relative(process.cwd(), ROOT), plan)

    expect(outcome.ok === false && outcome.reason).toBe('archived')
  })
})

describe('planCandidates', () => {
  it('should add the folder, the prefix, and the extension to a bare slug', () => {
    expect(planCandidates('/root', 'gate')).toEqual([
      join('/root', '.canon', 'plans', 'feature-gate.md'),
    ])
  })

  it('should not repeat a prefix the caller already spelled', () => {
    expect(planCandidates('/root', 'feature-gate')).toEqual([
      join('/root', '.canon', 'plans', 'feature-gate.md'),
    ])
  })

  it('should offer the root before the board for a relative path', () => {
    expect(
      planCandidates('/root', '.claude/plans/archive/feature-gate.md'),
    ).toEqual([
      join('/root', '.claude', 'plans', 'archive', 'feature-gate.md'),
      join(
        '/root',
        '.canon',
        'tasks',
        '.claude',
        'plans',
        'archive',
        'feature-gate.md',
      ),
    ])
  })

  it('should land a board link on the plans folder through its second base', () => {
    expect(planCandidates('/root', '../plans/feature-gate.md')[1]).toBe(
      join('/root', '.canon', 'plans', 'feature-gate.md'),
    )
  })

  it("should resolve a parked task's link from the folder it sits in", () => {
    expect(
      planCandidates(
        '/root',
        '../../plans/feature-gate.md',
        '/root/.canon/tasks/backlog',
      )[1],
    ).toBe(join('/root', '.canon', 'plans', 'feature-gate.md'))
  })

  it('should leave an absolute path as the caller wrote it', () => {
    expect(planCandidates('/root', '/elsewhere/feature-gate.md')).toEqual([
      '/elsewhere/feature-gate.md',
    ])
  })
})
