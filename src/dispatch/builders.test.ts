import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startBuilders } from '@/dispatch/builders'
import { addPrompt, type ClaimReading, listPrompts } from '@/dispatch/prompts'
import type { RosterSession } from '@/dispatch/roster'

const CONTROLLER = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'
const EARLIER = '99998888-1111-4222-8333-444455556666'
const FREE: ClaimReading = { claimed: false, readable: true }

let ROOT: string
let ROSTER: RosterSession[] | null
let LAUNCHES: (readonly string[])[]
let CLAIMS: Record<string, ClaimReading>
/** The names whose launch prints no id. */
let BROKEN: string[]
/** The names whose session starts and never reaches the roster. */
let UNSEEN: string[]

const idOf = (nth: number): string =>
  `${String(nth).repeat(8)}-1111-4222-8333-444455556666`
const nameOf = (slug: string): string => `worker-${basename(ROOT)}-${slug}`
const taskPath = (stem: string): string =>
  join(ROOT, '.canon', 'tasks', `${stem}.md`)
const planPath = (slug: string): string =>
  join(ROOT, '.canon', 'plans', `feature-${slug}.md`)
const boardPath = (): string => join(ROOT, '.canon', 'tasks', 'priority.md')
const read = (path: string): Promise<string> => readFile(path, 'utf8')

const writePlan = (slug: string, questions = 'None identified.') =>
  writeFile(
    planPath(slug),
    `# Feature: ${slug}\n\n## Files to touch\n\n- \`src/${slug}.ts\`: changed\n\n## Questions\n\n${questions}\n`,
  )

const writeTask = (stem: string, plans: readonly string[]) => {
  const links = plans.map(
    (slug) => `[feature-${slug}](../plans/feature-${slug}.md)`,
  )
  const line = links.length === 0 ? '' : `\nPlan: ${links.join(', ')}\n`
  return writeFile(taskPath(stem), `# ${stem.split('-')[0]}: Row\n${line}`)
}

/** The stems under one group of the board, read off their links. */
const stemsUnder = async (group: string): Promise<string[]> => {
  const section = (await read(boardPath())).split(`## ${group}\n`)[1] ?? ''
  const rows = section.split('\n## ')[0]
  return [...rows.matchAll(/\]\(([^\s/]+)\.md\)/g)].map((match) => match[1])
}

/** What a plan naming no commit answers, as every plan written here does. */
const unmeasured = (label: string, slug: string) => ({
  label,
  plan: `.canon/plans/feature-${slug}.md`,
  reason: 'no-commit',
})

const queue = async (
  task: string,
  more: { planFirst?: boolean; plan?: string; model?: string } = {},
): Promise<void> => {
  const outcome = await addPrompt(
    ROOT,
    {
      task,
      role: 'worker',
      model: 'opus',
      effort: 'high',
      controller: CONTROLLER,
      ...more,
    },
    { readClaim: async () => FREE },
  )
  if (!outcome.ok) throw new Error(outcome.message)
}

const queued = async (): Promise<(string | undefined)[]> => {
  const listed = await listPrompts(ROOT)
  if (!listed.ok) throw new Error(listed.message)
  return listed.prompts.map((prompt) => prompt.plan ?? prompt.label)
}

const start = (...tasks: string[]) =>
  startBuilders(ROOT, tasks, {
    launch: async (args) => {
      LAUNCHES.push(args)
      const name = args[args.indexOf('-n') + 1]
      if (BROKEN.includes(name)) return { stdout: '', stderr: 'no credit' }
      const sessionId = idOf(LAUNCHES.length)
      if (!UNSEEN.includes(name)) {
        ROSTER?.push({ sessionId, name, branch: 'main' })
      }
      return {
        stdout: `backgrounded · ${sessionId.slice(0, 8)} · ${name}\n`,
        stderr: '',
      }
    },
    roster: async () => ROSTER,
    sleep: async () => {},
    readClaim: async (branch) => CLAIMS[branch] ?? FREE,
  })

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-builders-'))
  ROSTER = [{ sessionId: CONTROLLER, name: 'orchestrator', branch: 'main' }]
  LAUNCHES = []
  CLAIMS = {}
  BROKEN = []
  UNSEEN = []
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })
  await writeTask('v1.1-alpha', ['alpha'])
  await writeTask('v1.2-beta', ['beta'])
  await writeTask('v1.3-gamma', [])
  await writeTask('v1.4-delta', ['delta-one', 'delta-two'])
  await writeTask('v1.5-parked', ['parked'])
  for (const slug of ['alpha', 'beta', 'delta-one', 'delta-two', 'parked']) {
    await writePlan(slug)
  }
  await writeFile(
    boardPath(),
    [
      '# Priority',
      '',
      '## In flight',
      '',
      '## Up next',
      '',
      '| Task | Touches | Launch | Waiting on |',
      '| ---- | ------- | ------ | ---------- |',
      '| [v1.1: Row](v1.1-alpha.md) | `src/alpha.ts` | worker, opus, high, background | Wave 1. |',
      '| [v1.2: Row](v1.2-beta.md) | `src/beta.ts` | worker, opus, high, background | Wave 1. |',
      '| [v1.4: Row](v1.4-delta.md) | `src/delta-one.ts` | worker, opus, high, background | Wave 1. |',
      '',
      '## Needs a plan',
      '',
      '| Task | Waiting on |',
      '| ---- | ---------- |',
      '| [v1.3: Row](v1.3-gamma.md) | Leads its group |',
      '',
    ].join('\n'),
  )
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('startBuilders', () => {
  it('should start each named row at what its queued prompt says', async () => {
    await queue('v1.1')
    await queue('v1.2', { model: 'fable' })

    const outcome = await start('v1.1', 'v1.2-beta')

    expect(outcome).toEqual({
      ok: true,
      started: [
        {
          task: 'v1.1-alpha',
          plan: '.canon/plans/feature-alpha.md',
          session: { name: nameOf('alpha'), sessionId: idOf(1) },
          inFlight: true,
        },
        {
          task: 'v1.2-beta',
          plan: '.canon/plans/feature-beta.md',
          session: { name: nameOf('beta'), sessionId: idOf(2) },
          inFlight: true,
        },
      ],
      driftUnread: [unmeasured('v1.1', 'alpha'), unmeasured('v1.2', 'beta')],
    })
    expect(LAUNCHES[1]).toEqual([
      '--bg',
      '--model',
      'fable',
      '--effort',
      'high',
      '--disallowedTools',
      'AskUserQuestion',
      '-n',
      nameOf('beta'),
      `/canon:auto-ship .canon/plans/feature-beta.md\nController: ${CONTROLLER}`,
    ])
  })

  it('should record the builder, move its row, and clear its prompt alone', async () => {
    await queue('v1.1')
    await queue('v1.2')

    await start('v1.1')

    expect(await read(taskPath('v1.1-alpha'))).toContain(
      `Sessions: ${nameOf('alpha')} (${idOf(1)})`,
    )
    expect(await stemsUnder('In flight')).toEqual(['v1.1-alpha'])
    expect(await queued()).toEqual(['.canon/plans/feature-beta.md'])
  })

  it('should start a row named twice once', async () => {
    await queue('v1.1')

    await start('v1.1', 'v1.1-alpha')

    expect(LAUNCHES).toHaveLength(1)
  })

  it('should find the prompt of a task whose name carries no label', async () => {
    await writeTask('plain-row', [])
    await queue('plain-row', { planFirst: true })

    expect(await start('plain-row')).toMatchObject({
      ok: true,
      started: [{ task: 'plain-row' }],
    })
  })

  it('should launch on the lines launch.md saves now', async () => {
    await queue('v1.1')
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    await writeFile(
      join(ROOT, '.canon', 'dispatch', 'launch.md'),
      '## In every prompt\n\n- **Builders:** Skip it.\n',
    )

    await start('v1.1')

    expect(LAUNCHES[0].at(-1)?.split('\n').at(-1)).toBe('Skip it.')
  })

  it('should name no unread plan of a row left out of the call', async () => {
    await queue('v1.1')
    await queue('v1.2')

    expect(await start('v1.1')).toMatchObject({
      driftUnread: [unmeasured('v1.1', 'alpha')],
    })
  })

  it('should start every queued plan of a split task', async () => {
    await queue('v1.4', { plan: 'delta-one' })
    await queue('v1.4', { plan: 'delta-two' })

    const outcome = await start('v1.4')

    expect(outcome).toMatchObject({
      ok: true,
      started: [{ inFlight: true }, { inFlight: true }],
    })
    expect(await stemsUnder('In flight')).toEqual(['v1.4-delta'])
    expect(await queued()).toEqual([])
  })
})

describe('a row that writes its own plan first', () => {
  it('should start, be recorded, and move as being planned', async () => {
    await queue('v1.3', { planFirst: true })

    const outcome = await start('v1.3')

    expect(outcome).toEqual({
      ok: true,
      started: [
        {
          task: 'v1.3-gamma',
          plan: null,
          session: { name: nameOf('gamma'), sessionId: idOf(1) },
          inFlight: true,
        },
      ],
      driftUnread: [],
    })
    expect(LAUNCHES[0].at(-1)).toMatch(
      /^\/canon:auto-ship --plan-first \.canon\/tasks\/v1\.3-gamma\.md\n/,
    )
    expect(await read(taskPath('v1.3-gamma'))).toContain(idOf(1))
    expect(await stemsUnder('In flight')).toEqual(['v1.3-gamma'])
    expect(await read(boardPath())).toContain(
      `| planning | ${nameOf('gamma')} |`,
    )
    expect(await queued()).toEqual([])
  })

  it('should stay where it is when its session could not be recorded', async () => {
    await queue('v1.3', { planFirst: true })
    UNSEEN = [nameOf('gamma')]

    await start('v1.3')

    expect(await stemsUnder('Needs a plan')).toEqual(['v1.3-gamma'])
  })

  it('should read as not in flight when the board holds no row for it', async () => {
    await writeTask('v1.6-rowless', [])
    await queue('v1.6', { planFirst: true })

    expect(await start('v1.6')).toMatchObject({
      ok: true,
      started: [{ task: 'v1.6-rowless', inFlight: false }],
    })
  })

  it('should be checked on the plan its task links by now', async () => {
    await queue('v1.3', { planFirst: true })
    await writeTask('v1.3-gamma', ['gamma'])
    await writePlan('gamma')
    CLAIMS = { 'feat/gamma': { claimed: true, readable: true } }

    expect(await start('v1.3')).toMatchObject({
      reason: 'held',
      held: [{ task: 'v1.3-gamma', reason: 'claimed' }],
    })
    expect(LAUNCHES).toEqual([])
  })
})

describe('finishing a plan-first row that already runs', () => {
  const finish = (id: string, more = '') =>
    `canon tasks session ${id} v1.3-gamma, move its row with canon tasks promote v1.3-gamma, then clear its prompt with canon dispatch prompts rm v1.3-gamma --role worker${more}`

  it('should name the commands that record it when it is held', async () => {
    await queue('v1.3', { planFirst: true })
    ROSTER?.push({ sessionId: EARLIER, name: nameOf('gamma'), branch: 'main' })

    expect(await start('v1.3')).toMatchObject({
      held: [
        { reason: 'live', message: expect.stringContaining(finish(EARLIER)) },
      ],
    })
  })

  it('should name its plan once the task links one', async () => {
    await queue('v1.3', { planFirst: true })
    await writeTask('v1.3-gamma', ['gamma'])
    await writePlan('gamma')
    ROSTER?.push({ sessionId: EARLIER, name: nameOf('gamma'), branch: 'main' })

    expect(await start('v1.3')).toMatchObject({
      held: [
        {
          reason: 'live',
          message: expect.stringContaining(
            finish(EARLIER, ' --plan .canon/plans/feature-gamma.md'),
          ),
        },
      ],
    })
  })

  it('should name the commands when its record failed', async () => {
    await queue('v1.3', { planFirst: true })
    UNSEEN = [nameOf('gamma')]

    expect(await start('v1.3')).toMatchObject({
      reason: 'unrecorded',
      message: expect.stringContaining(finish('11111111')),
    })
  })

  it('should send a planned row to canon dispatch launched', async () => {
    await queue('v1.1')
    ROSTER?.push({ sessionId: EARLIER, name: nameOf('alpha'), branch: 'main' })

    expect(await start('v1.1')).toMatchObject({
      held: [{ message: expect.stringContaining('canon dispatch launched') }],
    })
  })
})

describe('a call that starts nothing', () => {
  const OPEN = [
    '1. Which color?',
    '   - Suggested: needs your call, it is taste',
    '   - Evidence: none, taste',
    '   - Answer:',
  ].join('\n')

  it('should name every held row and start none of the others', async () => {
    await queue('v1.1')
    await queue('v1.2')
    await writePlan('alpha', OPEN)

    const outcome = await start('v1.1', 'v1.2', 'v1.4')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'held',
      held: [
        { task: 'v1.1-alpha', reason: 'open-plan' },
        { task: 'v1.4-delta', reason: 'no-prompt' },
      ],
    })
    expect(LAUNCHES).toEqual([])
    expect(await queued()).toHaveLength(2)
  })

  it.each([
    ['taken', { claimed: true, readable: true }, 'claimed'],
    ['unread', { claimed: false, readable: false }, 'claim-unread'],
  ])('should hold a row whose branch is %s', async (_, claim, reason) => {
    await queue('v1.1')
    CLAIMS = { 'feat/alpha': claim }

    expect(await start('v1.1')).toMatchObject({
      reason: 'held',
      held: [{ task: 'v1.1-alpha', reason }],
    })
    expect(LAUNCHES).toEqual([])
  })

  it('should hold a row whose session runs and holds no branch yet', async () => {
    await queue('v1.1')
    ROSTER?.push({ sessionId: EARLIER, name: nameOf('alpha'), branch: 'main' })

    expect(await start('v1.1')).toMatchObject({
      reason: 'held',
      held: [{ task: 'v1.1-alpha', reason: 'live' }],
    })
    expect(LAUNCHES).toEqual([])
  })

  it('should hold a planned row the board could not move after the launch', async () => {
    await queue('v1.5')

    expect(await start('v1.5')).toMatchObject({
      reason: 'held',
      held: [{ task: 'v1.5-parked', reason: 'no-row' }],
    })
    expect(LAUNCHES).toEqual([])
  })

  it('should hold a row whose plan file is gone', async () => {
    await queue('v1.1')
    rmSync(planPath('alpha'))

    expect(await start('v1.1')).toMatchObject({
      reason: 'held',
      held: [{ task: 'v1.1-alpha', reason: 'no-plan' }],
    })
  })

  it('should refuse when the live sessions cannot be read', async () => {
    await queue('v1.1')
    ROSTER = null

    expect(await start('v1.1')).toMatchObject({ reason: 'no-roster' })
    expect(LAUNCHES).toEqual([])
  })

  it('should refuse a row that is no live task', async () => {
    expect(await start('v9.9')).toMatchObject({ reason: 'no-task' })
  })

  it('should refuse a missing board', async () => {
    await queue('v1.1')
    rmSync(boardPath())

    expect(await start('v1.1')).toMatchObject({ reason: 'no-board' })
    expect(LAUNCHES).toEqual([])
  })
})

describe('a wave that stops partway', () => {
  it('should stop at a launch that printed no id and keep what is left queued', async () => {
    await queue('v1.1')
    await queue('v1.2')
    await queue('v1.4', { plan: 'delta-one' })
    BROKEN = [nameOf('beta')]

    const outcome = await start('v1.1', 'v1.2', 'v1.4')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'launch-failed',
      started: [{ task: 'v1.1-alpha' }],
      left: [],
      unstarted: [{ task: 'v1.2-beta' }, { task: 'v1.4-delta' }],
      driftUnread: [
        unmeasured('v1.1', 'alpha'),
        unmeasured('v1.2', 'beta'),
        unmeasured('v1.4', 'delta-one'),
      ],
    })
    expect(LAUNCHES).toHaveLength(2)
    expect(await queued()).toEqual([
      '.canon/plans/feature-beta.md',
      '.canon/plans/feature-delta-one.md',
    ])
  })

  it('should keep the prompt of a session that never registered and start the rest', async () => {
    await queue('v1.1')
    await queue('v1.2')
    UNSEEN = [nameOf('alpha')]

    const outcome = await start('v1.1', 'v1.2')

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'unrecorded',
      started: [{ task: 'v1.2-beta' }],
      left: [
        {
          task: 'v1.1-alpha',
          session: { name: nameOf('alpha'), sessionId: '11111111' },
        },
      ],
      unstarted: [],
    })
    expect(await queued()).toEqual(['.canon/plans/feature-alpha.md'])
  })
})
