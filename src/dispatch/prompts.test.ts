import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type AddInput,
  addPrompt,
  type ClaimReader,
  listPrompts,
  promptsPath,
  refreshPrompts,
  removePrompts,
} from '@/dispatch/prompts'
import { launchPath } from '@/dispatch/lines'
import type { DriftReader, PlanDrift } from '@/dispatch/plan-drift'

let ROOT: string

const CONTROLLER = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'

async function writeTask(
  stem: string,
  title: string,
  plan?: string,
): Promise<void> {
  const label = stem.split('-')[0]
  const lines = [`# ${label}: ${title}`, '']
  if (plan !== undefined) lines.push(`Plan: [${plan}](../plans/${plan}.md)`, '')
  await writeFile(
    join(ROOT, '.canon', 'tasks', `${stem}.md`),
    lines.join('\n'),
    'utf8',
  )
}

async function writePlan(slug: string, files: string[]): Promise<void> {
  const body = [
    `# Feature: ${slug}`,
    '',
    '## Files to touch',
    '',
    ...files.map((file) => `- \`${file}\`: changed`),
    '',
  ].join('\n')
  await writeFile(
    join(ROOT, '.canon', 'plans', `feature-${slug}.md`),
    body,
    'utf8',
  )
}

const buildInput = (overrides: Partial<AddInput> = {}): AddInput => ({
  task: 'v1.1-alpha',
  role: 'worker',
  model: 'opus',
  effort: 'high',
  controller: CONTROLLER,
  ...overrides,
})

let CLAIMED: Set<string>
let UNREADABLE: Set<string>

const readClaim: ClaimReader = async (branch) => ({
  claimed: CLAIMED.has(branch),
  readable: !UNREADABLE.has(branch),
})

let DRIFT: Record<string, PlanDrift>

const readDrift: DriftReader = async (_, plan) =>
  DRIFT[plan] ?? { kind: 'read', changed: [] }

const add = (input: AddInput) =>
  addPrompt(ROOT, input, { readClaim, readDrift })

const refresh = () => refreshPrompts(ROOT, { readDrift })

const readQueueFile = (): Promise<string> => readFile(promptsPath(ROOT), 'utf8')

beforeEach(async () => {
  CLAIMED = new Set()
  UNREADABLE = new Set()
  DRIFT = {}
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-prompts-'))
  mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
  await writePlan('alpha', ['src/shared.ts', 'src/a.ts'])
  await writePlan('beta', ['src/shared.ts'])
  await writePlan('gamma', ['src/c.ts'])
  await writeTask('v1.1-alpha', 'Alpha row', 'feature-alpha')
  await writeTask('v1.2-beta', 'Beta row', 'feature-beta')
  await writeTask('v1.3-gamma', 'Gamma row', 'feature-gamma')
  await writeTask('v1.4-unplanned', 'Unplanned row')
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('addPrompt', () => {
  it('should write a worker fence carrying the plan command and the controller', async () => {
    const outcome = await add(
      buildInput({ lines: ['Rebase over v1.2 when told.'] }),
    )

    expect(outcome).toMatchObject({
      ok: true,
      action: 'added',
      prompt: { branch: 'feat/alpha', plan: '.canon/plans/feature-alpha.md' },
    })
    expect(await readQueueFile()).toBe(
      [
        '# Dispatch prompts',
        '',
        '## v1.1: Alpha row',
        '',
        '### Worker',
        '',
        'Model: opus',
        'Effort: high',
        `Name: worker-${basename(ROOT)}-alpha`,
        '',
        '```text',
        '/canon:auto-ship .canon/plans/feature-alpha.md',
        `Controller: ${CONTROLLER}`,
        'Rebase over v1.2 when told.',
        '```',
        '',
      ].join('\n'),
    )
  })

  it('should replace a task and role already queued rather than queue it twice', async () => {
    await add(buildInput({ effort: 'high' }))

    const outcome = await add(buildInput({ effort: 'low' }))
    const listed = await listPrompts(ROOT)

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    expect(listed).toMatchObject({
      ok: true,
      prompts: [{ label: 'v1.1', role: 'worker', effort: 'low' }],
    })
  })

  it.each([
    ['an unpadded title', 'v3.9: Low row', 'Low row'],
    ['a padded title', 'v03.9: Low row', 'Low row'],
    ['a title opening on another version', 'v4.9: Low row', 'v4.9: Low row'],
  ])(
    'should carry the version once in the heading for %s',
    async (_, heading, title) => {
      await writeFile(
        join(ROOT, '.canon', 'tasks', 'v03.9-low.md'),
        `# ${heading}\n\nPlan: [feature-alpha](../plans/feature-alpha.md)\n`,
        'utf8',
      )

      await add(buildInput({ task: 'v03.9' }))

      expect(await readQueueFile()).toContain(`\n## v03.9: ${title}\n`)
    },
  )

  it('should refuse a worker row for a task that links no plan and write nothing', async () => {
    const outcome = await add(buildInput({ task: 'v1.4' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  describe('a task parked in the backlog folder', () => {
    const parkTask = async (stem: string, plan?: string): Promise<void> => {
      mkdirSync(join(ROOT, '.canon', 'tasks', 'backlog'), { recursive: true })
      const link = plan ? `Plan: [${plan}](../../plans/${plan}.md)\n` : ''
      await writeFile(
        join(ROOT, '.canon', 'tasks', 'backlog', `${stem}.md`),
        `# ${stem.split('-')[0]}: Parked row\n\n${link}`,
      )
    }

    it('should queue the plan its deeper link names', async () => {
      await parkTask('v1.5-parked', 'feature-gamma')

      expect(await add(buildInput({ task: 'v1.5' }))).toMatchObject({
        ok: true,
        prompt: { plan: '.canon/plans/feature-gamma.md' },
      })
    })

    it('should print the path the file sits at', async () => {
      await parkTask('v1.5-parked')

      expect(
        await add(buildInput({ task: 'v1.5', planFirst: true })),
      ).toMatchObject({
        prompt: {
          lines: [
            '/canon:auto-ship --plan-first .canon/tasks/backlog/v1.5-parked.md',
            `Controller: ${CONTROLLER}`,
          ],
        },
      })
    })

    it('should read the plan a plan-first row links once its session wrote one', async () => {
      await parkTask('v1.5-parked')
      await add(buildInput({ task: 'v1.5', planFirst: true }))
      await parkTask('v1.5-parked', 'feature-gamma')

      expect(await listPrompts(ROOT)).toMatchObject({
        prompts: [{ plan: '.canon/plans/feature-gamma.md' }],
      })
    })

    it('should follow a plan-first row whose task left the backlog', async () => {
      await parkTask('v1.5-parked')
      await add(buildInput({ task: 'v1.5', planFirst: true }))
      await rm(join(ROOT, '.canon', 'tasks', 'backlog'), { recursive: true })
      await writeTask('v1.5-parked', 'Parked row', 'feature-gamma')

      expect(await listPrompts(ROOT)).toMatchObject({
        prompts: [{ plan: '.canon/plans/feature-gamma.md' }],
      })
    })
  })

  describe('plan-first worker rows', () => {
    it('should queue a plan-first row for a task that links no plan', async () => {
      const outcome = await add(buildInput({ task: 'v1.4', planFirst: true }))

      expect(outcome).toMatchObject({
        ok: true,
        action: 'added',
        prompt: {
          role: 'worker',
          lines: [
            '/canon:auto-ship --plan-first .canon/tasks/v1.4-unplanned.md',
            `Controller: ${CONTROLLER}`,
          ],
        },
      })
    })

    it('should pass --any-size through on a plan-first row', async () => {
      const outcome = await add(
        buildInput({ task: 'v1.4', planFirst: true, anySize: true }),
      )

      expect(outcome).toMatchObject({
        ok: true,
        prompt: {
          lines: [
            '/canon:auto-ship --plan-first .canon/tasks/v1.4-unplanned.md --any-size',
            `Controller: ${CONTROLLER}`,
          ],
        },
      })
    })

    it('should refuse a plan-first row for a task that already links a plan', async () => {
      const outcome = await add(buildInput({ planFirst: true }))

      expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
      expect(outcome).toHaveProperty(
        'message',
        expect.stringContaining('--role worker without --plan-first'),
      )
      expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
    })

    it.each(['planner', 'reviewer'])(
      'should refuse --plan-first on a %s row',
      async (role) => {
        const outcome = await add(
          buildInput({ task: 'v1.4', role, pr: '7', planFirst: true }),
        )

        expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
      },
    )

    it.each(['planner', 'reviewer'])(
      'should refuse --any-size on a %s row',
      async (role) => {
        const outcome = await add(
          buildInput({ task: 'v1.4', role, pr: '7', anySize: true }),
        )

        expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
      },
    )

    it('should refuse --any-size on a worker row without --plan-first', async () => {
      const outcome = await add(buildInput({ anySize: true }))

      expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    })
  })

  it('should queue a planner row for a task that links no plan', async () => {
    const outcome = await add(buildInput({ task: 'v1.4', role: 'planner' }))

    expect(outcome).toMatchObject({
      ok: true,
      prompt: {
        lines: [
          'Run /canon:role-planner, then /canon:plan-change .canon/tasks/v1.4-unplanned.md',
          `Controller: ${CONTROLLER}`,
        ],
      },
    })
  })

  it('should refuse a reviewer row with no pull request number', async () => {
    const outcome = await add(buildInput({ role: 'reviewer' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should carry the pull request number on a reviewer row', async () => {
    const outcome = await add(buildInput({ role: 'reviewer', pr: '3230' }))

    expect(outcome).toMatchObject({
      ok: true,
      prompt: {
        pr: 3230,
        lines: [
          'Run /canon:role-reviewer, then /canon:review-pr 3230',
          `Controller: ${CONTROLLER}`,
        ],
      },
    })
  })

  it('should refuse a task no live file matches', async () => {
    const outcome = await add(buildInput({ task: 'v9.9' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'no-task' })
  })

  it('should refuse a controller that is not a full sessionId', async () => {
    const outcome = await add(buildInput({ controller: 'ac740c2e' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should refuse a prompts file a hand edit broke rather than overwrite it', async () => {
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    await writeFile(promptsPath(ROOT), '# Dispatch prompts\n\nstray\n', 'utf8')

    const outcome = await add(buildInput())

    expect(outcome).toMatchObject({ ok: false, reason: 'malformed' })
    expect(await readQueueFile()).toBe('# Dispatch prompts\n\nstray\n')
  })

  describe('merge order', () => {
    it('should keep the order while two queued plans share a file', async () => {
      await add(buildInput())

      const outcome = await add(
        buildInput({ task: 'v1.2', mergeOrder: 'v1.1 first, then v1.2.' }),
      )

      expect(outcome).toMatchObject({
        ok: true,
        mergeOrder: 'v1.1 first, then v1.2.',
        mergeOrderDropped: false,
      })
      expect(await readQueueFile()).toContain(
        'Merge order: v1.1 first, then v1.2.',
      )
    })

    it('should drop the order when no two queued plans share a file', async () => {
      await add(buildInput())

      const outcome = await add(
        buildInput({ task: 'v1.3', mergeOrder: 'v1.1 first, then v1.3.' }),
      )

      expect(outcome).toMatchObject({
        ok: true,
        mergeOrder: null,
        mergeOrderDropped: true,
      })
      expect(await readQueueFile()).not.toContain('Merge order')
    })
  })
})

describe('session names', () => {
  const project = (): string => basename(ROOT)

  it.each([
    ['a worker row', buildInput(), 'worker-{p}-alpha'],
    [
      'a plan-first worker row',
      buildInput({ task: 'v1.4', planFirst: true }),
      'worker-{p}-unplanned',
    ],
    [
      'a planner row',
      buildInput({ task: 'v1.4', role: 'planner' }),
      'planner-{p}-unplanned',
    ],
    [
      'a reviewer row',
      buildInput({ role: 'reviewer', pr: '3230' }),
      'reviewer-{p}-3230',
    ],
  ])(
    'should name %s by its role, project, and slug',
    async (_, input, name) => {
      const expected = name.replace('{p}', project())

      const outcome = await add(input)

      expect(outcome).toMatchObject({ ok: true, prompt: { name: expected } })
      expect(await readQueueFile()).toContain(
        `Effort: high\nName: ${expected}\n`,
      )
    },
  )

  it('should keep the command at position zero of the fence', async () => {
    await add(buildInput())

    const text = await readQueueFile()

    expect(text).toContain(
      '```text\n/canon:auto-ship .canon/plans/feature-alpha.md\n',
    )
  })

  it('should cap a long name at 200 characters', async () => {
    const slug = 'x'.repeat(240)
    await writePlan(slug, ['src/x.ts'])
    await writeTask('v1.5-long', 'Long row', `feature-${slug}`)

    const outcome = await add(buildInput({ task: 'v1.5' }))

    expect(outcome).toMatchObject({ ok: true })
    expect(outcome.ok && outcome.prompt.name?.length).toBe(200)
  })

  it('should round-trip the name through the queue file', async () => {
    await add(buildInput())

    expect(await listPrompts(ROOT)).toMatchObject({
      ok: true,
      prompts: [{ label: 'v1.1', name: `worker-${project()}-alpha` }],
    })
  })

  it('should read a queue written before the name line as valid', async () => {
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    await writeFile(
      promptsPath(ROOT),
      [
        '# Dispatch prompts',
        '',
        '## v1.1: Alpha row',
        '',
        '### Worker',
        '',
        'Model: opus',
        'Effort: high',
        '',
        '```text',
        '/canon:auto-ship .canon/plans/feature-alpha.md',
        `Controller: ${CONTROLLER}`,
        '```',
        '',
      ].join('\n'),
      'utf8',
    )

    const listed = await listPrompts(ROOT)

    expect(listed).toMatchObject({
      ok: true,
      prompts: [{ label: 'v1.1', branch: 'feat/alpha' }],
    })
    expect(listed).not.toHaveProperty('prompts.0.name')
  })
})

describe('claimed branches', () => {
  it('should refuse a worker row whose branch is already claimed and write nothing', async () => {
    CLAIMED.add('feat/alpha')

    const outcome = await add(buildInput())

    expect(outcome).toMatchObject({ ok: false, reason: 'claimed' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should drop a queued worker row once its branch is claimed and name it', async () => {
    await add(buildInput())
    CLAIMED.add('feat/alpha')

    const outcome = await add(buildInput({ task: 'v1.3' }))

    expect(outcome).toMatchObject({
      ok: true,
      dropped: [{ label: 'v1.1', role: 'worker', branch: 'feat/alpha' }],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'v1.3', role: 'worker' }],
    })
  })

  it('should keep a queued row whose claim could not be read and report it unread', async () => {
    await add(buildInput())
    UNREADABLE.add('feat/alpha')

    const outcome = await add(buildInput({ task: 'v1.3' }))

    expect(outcome).toMatchObject({
      ok: true,
      dropped: [],
      claimUnread: ['feat/alpha'],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'v1.1' }, { label: 'v1.3' }],
    })
  })

  it('should queue a worker row whose own claim could not be read and report it unread', async () => {
    UNREADABLE.add('feat/alpha')

    const outcome = await add(buildInput())

    expect(outcome).toMatchObject({
      ok: true,
      action: 'added',
      claimUnread: ['feat/alpha'],
    })
  })

  describe('plan-first rows', () => {
    const linkPlan = async (): Promise<void> => {
      await writePlan('delta', ['src/d.ts'])
      await writeTask('v1.4-unplanned', 'Unplanned row', 'feature-delta')
    }

    it('should report its own row under claimUnread by label before a plan links', async () => {
      const outcome = await add(buildInput({ task: 'v1.4', planFirst: true }))

      expect(outcome).toMatchObject({ ok: true, claimUnread: ['v1.4'] })
      expect(outcome).not.toHaveProperty('prompt.branch')
    })

    it('should keep a queued row with no plan and report it under claimUnread', async () => {
      await add(buildInput({ task: 'v1.4', planFirst: true }))

      const outcome = await add(buildInput({ task: 'v1.3' }))

      expect(outcome).toMatchObject({
        ok: true,
        dropped: [],
        claimUnread: ['v1.4'],
      })
      expect(await listPrompts(ROOT)).toMatchObject({
        prompts: [{ label: 'v1.4' }, { label: 'v1.3' }],
      })
    })

    it('should list the branch and plan once the task links a plan', async () => {
      await add(buildInput({ task: 'v1.4', planFirst: true }))
      await linkPlan()

      const listed = await listPrompts(ROOT)

      expect(listed).toMatchObject({
        prompts: [
          {
            label: 'v1.4',
            role: 'worker',
            plan: '.canon/plans/feature-delta.md',
            branch: 'feat/delta',
          },
        ],
      })
    })

    it('should list the branch of an --any-size row once the task links a plan', async () => {
      await add(buildInput({ task: 'v1.4', planFirst: true, anySize: true }))
      await linkPlan()

      const listed = await listPrompts(ROOT)

      expect(listed).toMatchObject({
        prompts: [{ label: 'v1.4', branch: 'feat/delta' }],
      })
    })

    it('should drop a queued row once the branch its linked plan names is claimed', async () => {
      await add(buildInput({ task: 'v1.4', planFirst: true }))
      await linkPlan()
      CLAIMED.add('feat/delta')

      const outcome = await add(buildInput({ task: 'v1.3' }))

      expect(outcome).toMatchObject({
        ok: true,
        dropped: [{ label: 'v1.4', role: 'worker', branch: 'feat/delta' }],
        claimUnread: [],
      })
    })
  })

  it('should queue a reviewer row for a task whose worker branch is claimed', async () => {
    CLAIMED.add('feat/alpha')

    const outcome = await add(buildInput({ role: 'reviewer', pr: '7' }))

    expect(outcome).toMatchObject({ ok: true, action: 'added' })
  })
})

describe('removePrompts', () => {
  it('should answer ok with nothing removed for a row not queued', async () => {
    const outcome = await removePrompts(ROOT, { task: 'v1.1' })

    expect(outcome).toMatchObject({ ok: true, removed: [] })
  })

  it('should remove one role and leave the task’s other role queued', async () => {
    await add(buildInput())
    await add(buildInput({ role: 'reviewer', pr: '7' }))

    const outcome = await removePrompts(ROOT, {
      task: 'v1.1-alpha',
      role: 'worker',
    })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'v1.1', role: 'worker' }],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'v1.1', role: 'reviewer', pr: 7 }],
    })
  })

  it('should drop the merge order once the rows sharing a file are gone', async () => {
    await add(buildInput())
    await add(
      buildInput({ task: 'v1.2', mergeOrder: 'v1.1 first, then v1.2.' }),
    )

    const outcome = await removePrompts(ROOT, { task: 'v1.2' })

    expect(outcome).toMatchObject({ mergeOrder: null, mergeOrderDropped: true })
  })

  it('should leave an emptied queue reading no prompts waiting with no lead line', async () => {
    await add(buildInput())

    await removePrompts(ROOT, { task: 'v1.1' })

    expect(await readQueueFile()).toBe(
      '# Dispatch prompts\n\nNo prompts waiting.\n',
    )
  })
})

describe('a task split into several plans', () => {
  const ALPHA = '.canon/plans/feature-alpha.md'
  const GAMMA = '.canon/plans/feature-gamma.md'

  const linkPlans = (slugs: string[]): Promise<void> =>
    writeFile(
      join(ROOT, '.canon', 'tasks', 'v1.6-split.md'),
      `# v1.6: Split row\n\nPlan: ${slugs
        .map((slug) => `[feature-${slug}](../plans/feature-${slug}.md)`)
        .join(', ')}\n`,
      'utf8',
    )

  const splitInput = (overrides: Partial<AddInput> = {}): AddInput =>
    buildInput({ task: 'v1.6', ...overrides })

  beforeEach(() => linkPlans(['alpha', 'gamma']))

  it('should queue one worker row per plan and read both back', async () => {
    await add(splitInput({ plan: ALPHA }))

    const outcome = await add(splitInput({ plan: GAMMA }))

    expect(outcome).toMatchObject({ ok: true, action: 'added' })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'v1.6', role: 'worker', plan: ALPHA, branch: 'feat/alpha' },
        { label: 'v1.6', role: 'worker', plan: GAMMA, branch: 'feat/gamma' },
      ],
    })
  })

  it('should replace only the row of the plan it names', async () => {
    await add(splitInput({ plan: ALPHA }))
    await add(splitInput({ plan: GAMMA }))

    const outcome = await add(splitInput({ plan: ALPHA, effort: 'low' }))

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    const listed = await listPrompts(ROOT)
    expect(listed.ok && listed.prompts).toHaveLength(2)
    expect(listed).toMatchObject({
      prompts: [
        { plan: ALPHA, effort: 'low' },
        { plan: GAMMA, effort: 'high' },
      ],
    })
  })

  it.each([
    ['a bare slug', 'gamma'],
    ['a task-relative link', '../plans/feature-gamma.md'],
  ])('should take the plan as %s', async (_, plan) => {
    const outcome = await add(splitInput({ plan }))

    expect(outcome).toMatchObject({ ok: true, prompt: { plan: GAMMA } })
  })

  it('should refuse a worker row naming no plan and list the linked ones', async () => {
    const outcome = await add(splitInput())

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
    const message = outcome.ok ? '' : outcome.message
    expect(message).toContain(ALPHA)
    expect(message).toContain(GAMMA)
    expect(message).toContain('--plan')
  })

  it('should refuse a plan the task does not link and write nothing', async () => {
    const outcome = await add(splitInput({ plan: 'beta' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'no-plan' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it.each([
    ['a planner row', { role: 'planner' }],
    ['a reviewer row', { role: 'reviewer', pr: '7' }],
    ['a plan-first row', { task: 'v1.4', planFirst: true }],
  ])('should refuse --plan on %s', async (_, overrides) => {
    const outcome = await add(splitInput({ plan: ALPHA, ...overrides }))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should replace a queued row whose plan the task no longer links', async () => {
    await linkPlans(['alpha'])
    await add(splitInput())
    await linkPlans(['gamma'])

    const outcome = await add(splitInput())

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    const listed = await listPrompts(ROOT)
    expect(listed.ok && listed.prompts).toHaveLength(1)
    expect(listed).toMatchObject({ prompts: [{ plan: GAMMA }] })
  })

  it('should remove one plan’s row and leave the other queued', async () => {
    await add(splitInput({ plan: ALPHA }))
    await add(splitInput({ plan: GAMMA }))

    const outcome = await removePrompts(ROOT, {
      task: 'v1.6',
      role: 'worker',
      plan: 'alpha',
    })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'v1.6', role: 'worker', plan: ALPHA }],
    })
    const listed = await listPrompts(ROOT)
    expect(listed.ok && listed.prompts).toHaveLength(1)
    expect(listed).toMatchObject({ prompts: [{ plan: GAMMA }] })
  })

  it('should remove every plan’s row when none is named', async () => {
    await add(splitInput({ plan: ALPHA }))
    await add(splitInput({ plan: GAMMA }))

    await removePrompts(ROOT, { task: 'v1.6', role: 'worker' })

    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should refuse to remove a planner row by plan', async () => {
    const outcome = await removePrompts(ROOT, {
      task: 'v1.6',
      role: 'planner',
      plan: ALPHA,
    })

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('board order', () => {
  const writeBoard = (groups: Record<string, string[]>): Promise<void> =>
    writeFile(
      join(ROOT, '.canon', 'tasks', 'priority.md'),
      [
        '# Priority',
        ...Object.entries(groups).flatMap(([group, stems]) => [
          '',
          `## ${group}`,
          '',
          '| Task | Touches |',
          '| ---- | ------- |',
          ...stems.map((stem) => `| [${stem}: A row](${stem}.md) | src |`),
        ]),
        '',
      ].join('\n'),
      'utf8',
    )

  const queuedLabels = async (): Promise<string[]> =>
    [...(await readQueueFile()).matchAll(/^## (\S+): /gm)].map(
      ([, label]) => label,
    )

  it('should list rows queued out of order in the order of all three groups', async () => {
    await writeBoard({
      'In flight': ['v1.3-gamma'],
      'Up next': ['v1.2-beta', 'v1.1-alpha'],
      'Needs a plan': ['v1.4-unplanned'],
    })

    await add(buildInput({ task: 'v1.4', role: 'planner' }))
    await add(buildInput({ task: 'v1.1' }))
    await add(buildInput({ task: 'v1.2' }))
    await add(buildInput({ task: 'v1.3', role: 'reviewer', pr: '7' }))

    expect(await queuedLabels()).toEqual(['v1.3', 'v1.2', 'v1.1', 'v1.4'])
  })

  it('should return a row removed and queued again to its board place', async () => {
    await writeBoard({ 'Up next': ['v1.1-alpha', 'v1.2-beta'] })
    await add(buildInput({ task: 'v1.1' }))
    await add(buildInput({ task: 'v1.2' }))
    await removePrompts(ROOT, { task: 'v1.1' })

    await add(buildInput({ task: 'v1.1' }))

    expect(await queuedLabels()).toEqual(['v1.1', 'v1.2'])
  })

  it('should put rows the board does not hold last, in the order queued', async () => {
    await writeBoard({ 'Up next': ['v1.1-alpha', 'v1.2-beta'] })

    await add(buildInput({ task: undefined, wave: '2', role: 'reviewer' }))
    await add(buildInput({ task: 'v1.4', role: 'planner' }))
    await add(buildInput({ task: 'v1.3' }))
    await add(buildInput({ task: 'v1.2' }))
    await add(buildInput({ task: 'v1.1' }))

    expect(await queuedLabels()).toEqual([
      'v1.1',
      'v1.2',
      'wave-2',
      'v1.4',
      'v1.3',
    ])
  })

  it('should keep the order queued with no board', async () => {
    await add(buildInput({ task: 'v1.3' }))
    await add(buildInput({ task: 'v1.1' }))
    await add(buildInput({ task: 'v1.2' }))

    expect(await queuedLabels()).toEqual(['v1.3', 'v1.1', 'v1.2'])
  })

  it('should match a padded filename label to an unpadded board label', async () => {
    await writeTask('v03.9-low', 'Low row', 'feature-gamma')
    await writeBoard({ 'Up next': ['v3.9-low', 'v1.1-alpha'] })
    await add(buildInput({ task: 'v1.1' }))

    await add(buildInput({ task: 'v03.9' }))

    expect(await queuedLabels()).toEqual(['v03.9', 'v1.1'])
  })

  it('should keep the worker rows of a split task together in the order queued', async () => {
    const GAMMA = '.canon/plans/feature-gamma.md'
    const ALPHA = '.canon/plans/feature-alpha.md'
    await writeFile(
      join(ROOT, '.canon', 'tasks', 'v1.6-split.md'),
      '# v1.6: Split row\n\nPlan: [a](../plans/feature-alpha.md), [g](../plans/feature-gamma.md)\n',
      'utf8',
    )
    await writeBoard({ 'Up next': ['v1.6-split', 'v1.2-beta'] })

    await add(buildInput({ task: 'v1.6', plan: GAMMA }))
    await add(buildInput({ task: 'v1.2' }))
    await add(buildInput({ task: 'v1.6', plan: ALPHA }))

    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'v1.6', plan: GAMMA },
        { label: 'v1.6', plan: ALPHA },
        { label: 'v1.2' },
      ],
    })
  })

  it('should keep the merge order above the rows it sorts', async () => {
    await writeBoard({ 'Up next': ['v1.1-alpha', 'v1.2-beta'] })
    await add(buildInput({ task: 'v1.2' }))

    await add(buildInput({ task: 'v1.1', mergeOrder: 'v1.2 first.' }))

    expect(await readQueueFile()).toMatch(
      /^# Dispatch prompts\n\nMerge order: v1\.2 first\.\n\n## v1\.1: /,
    )
  })

  it.each([
    ['refresh', refresh],
    ['rm', () => removePrompts(ROOT, { task: 'v1.3' })],
  ])('should follow a board move on the next %s', async (_, run) => {
    await writeBoard({ 'Up next': ['v1.1-alpha', 'v1.2-beta', 'v1.3-gamma'] })
    await add(buildInput({ task: 'v1.1' }))
    await add(buildInput({ task: 'v1.2' }))
    await add(buildInput({ task: 'v1.3' }))
    await writeBoard({ 'Up next': ['v1.2-beta', 'v1.1-alpha', 'v1.3-gamma'] })

    const outcome = await run()

    expect(outcome).toMatchObject({ ok: true })
    expect((await queuedLabels()).slice(0, 2)).toEqual(['v1.2', 'v1.1'])
  })

  it('should report a refresh that only reorders, then report none on a repeat', async () => {
    await writeBoard({ 'Up next': ['v1.1-alpha', 'v1.2-beta'] })
    await add(buildInput({ task: 'v1.1' }))
    await add(buildInput({ task: 'v1.2' }))
    await writeBoard({ 'Up next': ['v1.2-beta', 'v1.1-alpha'] })

    const moved = await refresh()
    const repeated = await refresh()

    expect(moved).toMatchObject({ ok: true, reordered: true, refreshed: [] })
    expect(repeated).toMatchObject({ ok: true, reordered: false })
  })
})

describe('listPrompts', () => {
  it('should read a missing file as an empty queue', async () => {
    const outcome = await listPrompts(ROOT)

    expect(outcome).toEqual({
      ok: true,
      path: '.canon/dispatch/prompts.md',
      mergeOrder: null,
      prompts: [],
    })
  })

  it('should group two roles of one task under one heading', async () => {
    await add(buildInput({ role: 'planner' }))
    await add(buildInput({ task: 'v1.3' }))
    await add(buildInput({ role: 'reviewer', pr: '9' }))

    const text = await readQueueFile()

    expect(text.match(/^## v1\.1: Alpha row$/gm)).toHaveLength(1)
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'v1.1', role: 'planner' },
        { label: 'v1.1', role: 'reviewer' },
        { label: 'v1.3', role: 'worker', branch: 'feat/gamma' },
      ],
    })
  })
})

describe('ui-reviewer rows', () => {
  it('should queue the UI review command under the name a background launch takes', async () => {
    const outcome = await add(buildInput({ role: 'ui-reviewer', pr: '3230' }))

    expect(outcome).toMatchObject({
      ok: true,
      prompt: {
        role: 'ui-reviewer',
        pr: 3230,
        name: `reviewer-ui-${basename(ROOT)}-3230`,
        lines: [
          'Run /canon:role-reviewer, then /canon:review-ui 3230',
          `Controller: ${CONTROLLER}`,
        ],
      },
    })
  })

  it('should refuse a row with no pull request number', async () => {
    const outcome = await add(buildInput({ role: 'ui-reviewer' }))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should sit beside the code reviewer row of one task', async () => {
    await add(buildInput({ role: 'reviewer', pr: '7' }))

    const outcome = await add(buildInput({ role: 'ui-reviewer', pr: '7' }))

    expect(outcome).toMatchObject({ ok: true, action: 'added' })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'v1.1', role: 'reviewer', pr: 7 },
        { label: 'v1.1', role: 'ui-reviewer', pr: 7 },
      ],
    })
  })
})

describe('shared wave reviewer rows', () => {
  const waveInput = (overrides: Partial<AddInput> = {}): AddInput =>
    buildInput({ task: undefined, wave: '2', role: 'reviewer', ...overrides })

  it.each([
    ['reviewer', 'reviewer-{p}-wave2', 'shared code reviewer', 'review-pr'],
    ['ui-reviewer', 'reviewer-ui-{p}-wave2', 'shared UI reviewer', 'review-ui'],
  ])(
    'should queue a %s that waits for each pull request',
    async (role, name, title, pass) => {
      const outcome = await add(waveInput({ role }))

      expect(outcome).toMatchObject({
        ok: true,
        prompt: {
          label: 'wave-2',
          wave: 2,
          name: name.replace('{p}', basename(ROOT)),
          lines: [
            `Run /canon:role-reviewer. You are the ${title} for wave 2. Wait for the controller to message you each pull request, then run /canon:${pass} on that number. Review nothing before a message names it.`,
            `Controller: ${CONTROLLER}`,
          ],
        },
      })
    },
  )

  it('should hold both roles of one wave under one heading', async () => {
    await add(waveInput())
    await add(waveInput({ role: 'ui-reviewer' }))

    const text = await readQueueFile()

    expect(text.match(/^## wave-2: /gm)).toHaveLength(1)
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'wave-2', role: 'reviewer' },
        { label: 'wave-2', role: 'ui-reviewer' },
      ],
    })
  })

  it('should replace the row of the same wave and role', async () => {
    await add(waveInput())

    const outcome = await add(waveInput({ effort: 'low' }))

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
  })

  it.each([
    ['a task', { task: 'v1.1' }],
    ['--pr', { pr: '7' }],
    ['a worker role', { role: 'worker' }],
    ['a planner role', { role: 'planner' }],
    ['a value that is no wave number', { wave: '0' }],
    ['no wave and no task', { wave: undefined, pr: '7' }],
  ])('should refuse %s', async (_, overrides) => {
    const outcome = await add(waveInput(overrides))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should drop one role of a wave and leave the rest queued', async () => {
    await add(buildInput())
    await add(waveInput())
    await add(waveInput({ role: 'ui-reviewer' }))

    const outcome = await removePrompts(ROOT, { wave: '2', role: 'reviewer' })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'wave-2', role: 'reviewer' }],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { label: 'v1.1', role: 'worker' },
        { label: 'wave-2', role: 'ui-reviewer' },
      ],
    })
  })

  it('should leave the rows of a task whose stem reads like the wave', async () => {
    await writeTask('wave-2', 'Oddly named row')
    await add(buildInput({ task: 'wave-2', role: 'planner' }))
    await add(waveInput())

    const outcome = await removePrompts(ROOT, { wave: '2' })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'wave-2', role: 'reviewer' }],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'wave-2', role: 'planner' }],
    })
  })

  it.each([
    ['a task beside the wave', { wave: '2', task: 'v1.1' }],
    ['neither a task nor a wave', {}],
    ['a worker role', { wave: '2', role: 'worker' }],
    ['a plan', { wave: '2', plan: 'alpha' }],
  ])('should refuse to remove by %s', async (_, input) => {
    const outcome = await removePrompts(ROOT, input)

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('shared planner rows', () => {
  const sharedInput = (overrides: Partial<AddInput> = {}): AddInput =>
    buildInput({
      task: undefined,
      shared: true,
      role: 'planner',
      ...overrides,
    })

  it('should queue a planner that names no task and waits for each row', async () => {
    const outcome = await add(sharedInput())

    expect(outcome).toMatchObject({
      ok: true,
      prompt: {
        label: 'planner',
        title: 'Shared planner',
        shared: true,
        name: `planner-${basename(ROOT)}-talk`,
        lines: [
          "Run /canon:role-planner. You are the shared planner for this project. This is a talk session: the operator will talk with you here, so run your role's talk clause. Tell the controller you are ready, then wait for it to message you each row, and run /canon:plan-change on that task. Stay open after each plan, and message the controller when the operator ends the conversation.",
          `Controller: ${CONTROLLER}`,
        ],
      },
    })
    expect(await readQueueFile()).toContain('## planner: Shared planner\n')
  })

  it('should replace the shared row already queued', async () => {
    await add(sharedInput())

    const outcome = await add(sharedInput({ effort: 'low' }))

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'planner', shared: true, effort: 'low' }],
    })
  })

  it('should leave the planner row of a task unmarked', async () => {
    await add(buildInput({ task: 'v1.4', role: 'planner' }))

    const listed = await listPrompts(ROOT)

    expect(listed).toMatchObject({
      prompts: [{ name: `planner-${basename(ROOT)}-unplanned` }],
    })
    expect(listed).not.toHaveProperty('prompts.0.shared')
  })

  it.each([
    ['a task', { task: 'v1.4' }],
    ['--wave', { wave: '2' }],
    ['--pr', { pr: '7' }],
    ['a worker role', { role: 'worker' }],
    ['a reviewer role', { role: 'reviewer' }],
    ['a ui-reviewer role', { role: 'ui-reviewer' }],
  ])('should refuse %s', async (_, overrides) => {
    const outcome = await add(sharedInput(overrides))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should clear the shared row and leave the planner row of a task', async () => {
    await add(buildInput({ task: 'v1.4', role: 'planner' }))
    await add(sharedInput())

    const outcome = await removePrompts(ROOT, { shared: true })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'planner', role: 'planner' }],
    })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ label: 'v1.4', role: 'planner' }],
    })
  })

  describe('beside a task named planner', () => {
    beforeEach(async () => {
      await writeTask('planner', 'Oddly named row')
      await add(buildInput({ task: 'planner', role: 'planner' }))
      await add(sharedInput())
    })

    it('should queue both rows', async () => {
      expect(await listPrompts(ROOT)).toMatchObject({
        prompts: [
          { name: `planner-${basename(ROOT)}-planner` },
          { name: `planner-${basename(ROOT)}-talk`, shared: true },
        ],
      })
    })

    it.each([
      ['the shared row alone by --shared', { shared: true }, 'planner'],
      ['the row of the task alone by name', { task: 'planner' }, 'talk'],
    ])('should clear %s', async (_, input, slug) => {
      await removePrompts(ROOT, input)

      const listed = await listPrompts(ROOT)

      expect(listed.ok && listed.prompts.map(({ name }) => name)).toEqual([
        `planner-${basename(ROOT)}-${slug}`,
      ])
    })
  })

  it.each([
    ['a task beside it', { shared: true, task: 'v1.4' }],
    ['a wave beside it', { shared: true, wave: '2' }],
    ['a worker role', { shared: true, role: 'worker' }],
    ['a plan', { shared: true, plan: 'alpha' }],
  ])('should refuse to remove by %s', async (_, input) => {
    const outcome = await removePrompts(ROOT, input)

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('saved lines', () => {
  const CONTROLLER_LINE = `Controller: ${CONTROLLER}`
  const ALPHA = '/canon:auto-ship .canon/plans/feature-alpha.md'

  const saveLines = async (...items: string[]): Promise<void> => {
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    const list = items.map((item) => `- ${item}\n`).join('')
    await writeFile(
      launchPath(ROOT),
      `# Launch\n\n## In every prompt\n\n${list}`,
      'utf8',
    )
  }

  const queued = async (at = 0): Promise<readonly string[]> => {
    const listed = await listPrompts(ROOT)
    if (!listed.ok) throw new Error(listed.message)

    return listed.prompts[at].lines
  }

  const readWithoutChecksums = async (): Promise<string> =>
    (await readQueueFile()).replace(/^(Saved lines: \d+) \S+$/gm, '$1')

  it('should end a prompt with the lines its role takes and count them', async () => {
    await saveLines('Be brief.', '**Builders:** Skip it.', '**Planner:** Ask.')

    await add(buildInput({ lines: ['Rebase over v1.2.'] }))

    expect(await readWithoutChecksums()).toContain(
      [
        `Name: worker-${basename(ROOT)}-alpha`,
        'Saved lines: 2',
        '',
        '```text',
        ALPHA,
        CONTROLLER_LINE,
        'Rebase over v1.2.',
        'Be brief.',
        'Skip it.',
        '```',
      ].join('\n'),
    )
  })

  it('should update the rows already queued on an add', async () => {
    await saveLines('Old wish.')
    await add(buildInput())
    await saveLines('New wish.')

    const outcome = await add(buildInput({ task: 'v1.3' }))

    expect(outcome).toMatchObject({
      ok: true,
      refreshed: [{ label: 'v1.1', role: 'worker' }],
    })
    expect(await queued()).toEqual([ALPHA, CONTROLLER_LINE, 'New wish.'])
  })

  it.each([
    ['edited', ['First.', 'Second.'], ['First.', 'Changed.']],
    ['removed', ['First.', 'Second.'], ['Second.']],
    ['added', ['First.'], ['First.', 'Second.']],
    ['emptied', ['First.'], []],
  ])(
    'should match the queue to a list with a line %s and keep its own lines',
    async (_, before, after) => {
      await saveLines(...before)
      await add(buildInput({ lines: ['Own line.'] }))
      await saveLines(...after)

      const outcome = await refresh()

      expect(outcome).toMatchObject({
        ok: true,
        refreshed: [{ label: 'v1.1', role: 'worker' }],
      })
      expect(await queued()).toEqual([
        ALPHA,
        CONTROLLER_LINE,
        'Own line.',
        ...after,
      ])
    },
  )

  it('should change nothing on a second refresh', async () => {
    await add(buildInput())
    await saveLines('Be brief.')
    await refresh()
    const first = await readQueueFile()

    const outcome = await refresh()

    expect(outcome).toMatchObject({ ok: true, refreshed: [] })
    expect(await readQueueFile()).toBe(first)
  })

  it('should keep the merge order and the other rows as they are', async () => {
    await saveLines('**Planner:** Ask.')
    await add(buildInput())
    await add(buildInput({ task: 'v1.2', mergeOrder: 'v1.1 first.' }))
    await add(buildInput({ task: 'v1.4', role: 'planner' }))
    await saveLines('**Planner:** Ask first.')
    const before = await readWithoutChecksums()

    const outcome = await refresh()

    expect(outcome).toMatchObject({
      refreshed: [{ label: 'v1.4', role: 'planner' }],
    })
    expect(await readWithoutChecksums()).toBe(
      before.replace('Ask.', 'Ask first.'),
    )
  })

  it('should carry a line once on a row queued with the same text by hand', async () => {
    await add(buildInput({ lines: ['Be brief.'] }))
    await saveLines('Be brief.', 'Be kind.')

    await refresh()

    expect(await queued()).toEqual([
      ALPHA,
      CONTROLLER_LINE,
      'Be brief.',
      'Be kind.',
    ])
  })

  it('should keep a --line matching a saved one after the saved one goes', async () => {
    await saveLines('Be brief.')
    await add(buildInput({ lines: ['Be brief.'] }))
    expect(await queued()).toEqual([ALPHA, CONTROLLER_LINE, 'Be brief.'])
    await saveLines('Be kind.')

    await refresh()

    expect(await queued()).toEqual([
      ALPHA,
      CONTROLLER_LINE,
      'Be brief.',
      'Be kind.',
    ])
  })

  it('should write no queue file when none exists', async () => {
    await saveLines('Be brief.')

    const outcome = await refresh()

    expect(outcome).toMatchObject({ ok: true, refreshed: [] })
    await expect(readQueueFile()).rejects.toThrow('ENOENT')
  })

  it.each([
    ['add', () => add(buildInput({ task: 'v1.3' }))],
    ['refresh', refresh],
  ])(
    'should refuse %s on a launch file it cannot read and leave the queue',
    async (_, run) => {
      await add(buildInput())
      const before = await readQueueFile()
      await saveLines('Fine.\nstray prose')

      const outcome = await run()

      expect(outcome).toMatchObject({ ok: false, reason: 'malformed-launch' })
      expect(await readQueueFile()).toBe(before)
    },
  )

  it.each([
    ['a line typed at the end', '\nSecond.\n', '\nSecond.\nTyped.\n'],
    ['a saved line deleted', '\nSecond.\n', '\n'],
    ['a saved line reworded', '\nSecond.\n', '\nSecond one.\n'],
    ['a count past the fence', 'Saved lines: 2', 'Saved lines: 9'],
  ])(
    'should refuse %s by hand and leave the file as it is',
    async (_, before, after) => {
      await saveLines('First.', 'Second.')
      await add(buildInput({ lines: ['Own line.'] }))
      const edited = (await readQueueFile()).replace(before, after)
      await writeFile(promptsPath(ROOT), edited, 'utf8')

      const outcome = await refresh()

      expect(outcome).toMatchObject({ ok: false, reason: 'malformed' })
      expect(await readQueueFile()).toBe(edited)
    },
  )
})

describe('the changed-files line', () => {
  const ALPHA_PLAN = '.canon/plans/feature-alpha.md'
  const GAMMA_PLAN = '.canon/plans/feature-gamma.md'
  const HEAD_LINES = [
    `/canon:auto-ship ${ALPHA_PLAN}`,
    `Controller: ${CONTROLLER}`,
  ]
  const OPENING =
    'Main changed these files of the plan since it was written, so read them as they are now: '

  const mainChanged = (...changed: string[]): void => {
    DRIFT = { [ALPHA_PLAN]: { kind: 'read', changed } }
  }

  const queued = async (): Promise<readonly string[]> => {
    const listed = await listPrompts(ROOT)
    if (!listed.ok) throw new Error(listed.message)

    return listed.prompts[0].lines
  }

  it('should name the changed files right after the controller on an add', async () => {
    mainChanged('src/shared.ts', 'src/a.ts')

    await add(buildInput({ lines: ['Rebase over v1.2.'] }))

    expect(await queued()).toEqual([
      ...HEAD_LINES,
      `${OPENING}src/shared.ts, src/a.ts`,
      'Rebase over v1.2.',
    ])
  })

  it('should write no line when main changed none of the files', async () => {
    const outcome = await add(buildInput())

    expect(outcome).toMatchObject({ ok: true, driftUnread: [] })
    expect(await queued()).toEqual(HEAD_LINES)
  })

  it('should write no line for a plan naming no commit and say it was not read', async () => {
    DRIFT = { [ALPHA_PLAN]: { kind: 'unread', reason: 'no-commit' } }

    const outcome = await add(buildInput())

    expect(outcome).toMatchObject({
      ok: true,
      driftUnread: [{ label: 'v1.1', plan: ALPHA_PLAN, reason: 'no-commit' }],
    })
    expect(await queued()).toEqual(HEAD_LINES)
  })

  it('should replace the line on a refresh and leave typed lines alone', async () => {
    mainChanged('src/a.ts')
    await add(buildInput({ lines: ['Typed.'] }))
    mainChanged('src/a.ts', 'src/shared.ts')

    const outcome = await refresh()

    expect(outcome).toMatchObject({ refreshed: [{ label: 'v1.1' }] })
    expect(await queued()).toEqual([
      ...HEAD_LINES,
      `${OPENING}src/a.ts, src/shared.ts`,
      'Typed.',
    ])
  })

  it('should remove an old line once nothing differs', async () => {
    mainChanged('src/a.ts')
    await add(buildInput({ lines: ['Typed.'] }))
    mainChanged()

    await refresh()

    expect(await queued()).toEqual([...HEAD_LINES, 'Typed.'])
  })

  it('should keep the line it has when git cannot answer', async () => {
    mainChanged('src/a.ts')
    await add(buildInput())
    DRIFT = { [ALPHA_PLAN]: { kind: 'unread', reason: 'git-failed' } }

    const outcome = await refresh()

    expect(outcome).toMatchObject({
      refreshed: [],
      driftUnread: [{ label: 'v1.1', reason: 'git-failed' }],
    })
    expect(await queued()).toEqual([...HEAD_LINES, `${OPENING}src/a.ts`])
  })

  it('should update a row already queued when another is added', async () => {
    await add(buildInput())
    mainChanged('src/a.ts')

    const outcome = await add(buildInput({ task: 'v1.3' }))

    expect(outcome).toMatchObject({ refreshed: [{ label: 'v1.1' }] })
    expect(await queued()).toEqual([...HEAD_LINES, `${OPENING}src/a.ts`])
  })

  it('should add the line to a file an older canon wrote and keep its saved lines', async () => {
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    await writeFile(launchPath(ROOT), '## In every prompt\n\n- Be brief.\n')
    await writeFile(
      promptsPath(ROOT),
      [
        '# Dispatch prompts',
        '',
        '## v1.1: Alpha row',
        '',
        '### Worker',
        '',
        'Model: opus',
        'Effort: high',
        'Saved lines: 1 213c22ed',
        '',
        '```text',
        ...HEAD_LINES,
        'Typed.',
        'Be brief.',
        '```',
        '',
      ].join('\n'),
    )
    mainChanged('src/a.ts')

    await refresh()

    expect(await queued()).toEqual([
      ...HEAD_LINES,
      `${OPENING}src/a.ts`,
      'Typed.',
      'Be brief.',
    ])
  })

  it('should read no plan for a row that builds none', async () => {
    DRIFT = { [GAMMA_PLAN]: { kind: 'read', changed: ['src/c.ts'] } }

    const outcome = await add(buildInput({ task: 'v1.3', role: 'planner' }))

    expect(outcome).toMatchObject({ ok: true, driftUnread: [] })
    expect((await queued()).join('\n')).not.toContain(OPENING)
  })
})

describe('judge rows', () => {
  const DESIGN = 'b6b7dad1-05e9-4358-8757-87251411bdf3'
  const TABLE = '.canon/tmp/logo/judge.md'

  const judgeInput = (overrides: Partial<AddInput> = {}): AddInput =>
    buildInput({
      task: undefined,
      role: 'judge',
      topic: 'logo',
      table: TABLE,
      ...overrides,
    })

  const queuedNames = async () => {
    const listed = await listPrompts(ROOT)

    return listed.ok && listed.prompts.map(({ name }) => name)
  }

  it('should queue a judge under its own heading, named as a background launch names it', async () => {
    const outcome = await add(judgeInput({ designSession: DESIGN }))

    expect(outcome).toMatchObject({
      ok: true,
      action: 'added',
      prompt: {
        label: 'judge-logo',
        role: 'judge',
        topic: 'logo',
        name: `judge-${basename(ROOT)}-logo`,
        lines: [
          expect.stringMatching(
            new RegExp(`^Run /canon:role-judge\\..*${DESIGN}`),
          ),
          `Controller: ${CONTROLLER}`,
        ],
      },
    })
    expect(await readQueueFile()).toContain(
      '## judge-logo: Judge for logo\n\n### Judge\n',
    )
  })

  it('should replace the judge of the same topic and keep one of another', async () => {
    await add(judgeInput())
    await add(judgeInput({ topic: 'card' }))

    const outcome = await add(judgeInput({ effort: 'low' }))

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [
        { topic: 'logo', effort: 'low' },
        { topic: 'card', effort: 'high' },
      ],
    })
  })

  it('should sort a judge after a worker on the board', async () => {
    await writeFile(
      join(ROOT, '.canon', 'tasks', 'priority.md'),
      [
        '# Priority',
        '',
        '## Up next',
        '',
        '| Task |',
        '| --- |',
        '| [v1.1: Alpha row](v1.1-alpha.md) |',
        '',
      ].join('\n'),
      'utf8',
    )
    await add(judgeInput())

    await add(buildInput())

    expect(await queuedNames()).toEqual([
      `worker-${basename(ROOT)}-alpha`,
      `judge-${basename(ROOT)}-logo`,
    ])
  })

  it.each([
    ['a task', { task: 'v1.1' }],
    ['--wave', { wave: '2' }],
    ['--shared', { shared: true }],
    ['--pr', { pr: '7' }],
    ['--plan-first', { planFirst: true }],
    ['a topic holding a slash', { topic: 'web/logo' }],
    ['no topic', { topic: undefined }],
    ['no table', { table: undefined }],
    ['another role', { role: 'worker' }],
  ])('should refuse %s and write nothing', async (_, overrides) => {
    const outcome = await add(judgeInput(overrides))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should refuse a table on a worker row and write nothing', async () => {
    const outcome = await add(buildInput({ table: TABLE }))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  describe('beside a task whose label is the one a judge takes', () => {
    beforeEach(async () => {
      await writeFile(
        join(ROOT, '.canon', 'tasks', 'judge-logo.md'),
        '# Oddly named row\n',
        'utf8',
      )
      await add(buildInput({ task: 'judge-logo', role: 'planner' }))
      await add(judgeInput())
    })

    it.each([
      ['the judge alone by --topic', { topic: 'logo' }, 'planner-%-judge-logo'],
      ['the task alone by name', { task: 'judge-logo' }, 'judge-%-logo'],
    ])('should clear %s', async (_, input, left) => {
      await removePrompts(ROOT, input)

      expect(await queuedNames()).toEqual([left.replace('%', basename(ROOT))])
    })
  })

  it.each([
    ['a topic beside a task', { topic: 'logo', task: 'v1.1' }],
    ['a topic with another role', { topic: 'logo', role: 'worker' }],
    ['a judge named by a task', { task: 'v1.1', role: 'judge' }],
    ['a topic holding a space', { topic: 'the logo' }],
    ['a plan', { topic: 'logo', plan: 'alpha' }],
  ])('should refuse to remove by %s', async (_, input) => {
    const outcome = await removePrompts(ROOT, input)

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})

describe('fixer rows', () => {
  const fixerInput = (overrides: Partial<AddInput> = {}): AddInput =>
    buildInput({
      task: undefined,
      role: 'fixer',
      prs: ['4086', '4087'],
      ...overrides,
    })

  const queuedLabels = async () => {
    const listed = await listPrompts(ROOT)

    return listed.ok && listed.prompts.map(({ label }) => label)
  }

  it('should queue one session for several pull requests under its own heading', async () => {
    const outcome = await add(fixerInput({ lines: ['#4086 merges first.'] }))

    expect(outcome).toMatchObject({
      ok: true,
      action: 'added',
      prompt: {
        label: 'fix-4086-4087',
        role: 'fixer',
        prs: [4086, 4087],
        name: `worker-${basename(ROOT)}-fix-4086-4087`,
        lines: [
          expect.stringMatching(
            /^Run \/canon:role-worker\..*#4086, #4087\..*\/canon:review-address/,
          ),
          `Controller: ${CONTROLLER}`,
          '#4086 merges first.',
        ],
      },
    })
    expect(await readQueueFile()).toContain(
      '## fix-4086-4087: Review fixes for #4086, #4087\n\n### Review fixer\n',
    )
  })

  it('should read back the row it wrote', async () => {
    await add(fixerInput())

    expect(await listPrompts(ROOT)).toMatchObject({
      ok: true,
      prompts: [{ role: 'fixer', prs: [4086, 4087] }],
    })
  })

  it('should replace the row of the same pull requests in another order', async () => {
    await add(fixerInput())

    const outcome = await add(fixerInput({ prs: ['4087', '4086'] }))

    expect(outcome).toMatchObject({ ok: true, action: 'replaced' })
    expect(await queuedLabels()).toEqual(['fix-4087-4086'])
  })

  it('should keep a row naming other pull requests', async () => {
    await add(fixerInput())

    await add(fixerInput({ prs: ['4090'] }))

    expect(await queuedLabels()).toEqual(['fix-4086-4087', 'fix-4090'])
  })

  it('should refuse a pull request another row holds and write nothing', async () => {
    await add(fixerInput())
    const before = await readQueueFile()

    const outcome = await add(fixerInput({ prs: ['4087', '4090'] }))

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'overlap',
      message: expect.stringContaining('fix-4086-4087'),
    })
    expect(await readQueueFile()).toBe(before)
  })

  it.each([
    ['a task', { task: 'v1.1' }],
    ['--wave', { wave: '2' }],
    ['--shared', { shared: true }],
    ['--topic', { topic: 'logo' }],
    ['--plan-first', { planFirst: true }],
    ['--plan', { plan: 'alpha' }],
    ['no pull request', { prs: undefined }],
    ['a pull request that is no number', { prs: ['next'] }],
    ['a reviewer naming several', { role: 'reviewer', task: 'v1.1' }],
  ])('should refuse %s and write nothing', async (_, overrides) => {
    const outcome = await add(fixerInput(overrides))

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
    expect(await listPrompts(ROOT)).toMatchObject({ ok: true, prompts: [] })
  })

  it('should remove the row naming a pull request and leave the others', async () => {
    await add(fixerInput())
    await add(fixerInput({ prs: ['4090'] }))
    await add(buildInput({ role: 'reviewer', pr: '4087' }))

    const outcome = await removePrompts(ROOT, { prs: ['4087'] })

    expect(outcome).toMatchObject({
      ok: true,
      removed: [{ label: 'fix-4086-4087', role: 'fixer' }],
    })
    expect(await queuedLabels()).toEqual(['fix-4090', 'v1.1'])
  })

  it('should leave the fixer when a task of the same label is cleared', async () => {
    await writeFile(
      join(ROOT, '.canon', 'tasks', 'fix-4090.md'),
      '# Oddly named row\n',
      'utf8',
    )
    await add(buildInput({ task: 'fix-4090', role: 'planner' }))
    await add(fixerInput({ prs: ['4090'] }))

    await removePrompts(ROOT, { task: 'fix-4090' })

    expect(await listPrompts(ROOT)).toMatchObject({
      prompts: [{ role: 'fixer', prs: [4090] }],
    })
  })

  it.each([
    ['a pull request beside a task', { prs: ['4086'], task: 'v1.1' }],
    ['a pull request with another role', { prs: ['4086'], role: 'reviewer' }],
    ['a fixer named by a task', { task: 'v1.1', role: 'fixer' }],
    ['a plan', { prs: ['4086'], plan: 'alpha' }],
  ])('should refuse to remove by %s', async (_, input) => {
    const outcome = await removePrompts(ROOT, input)

    expect(outcome).toMatchObject({ ok: false, reason: 'bad-input' })
  })
})
