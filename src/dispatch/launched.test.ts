import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchCommand, recordLaunched } from '@/dispatch/launched'
import { addPrompt, listPrompts, promptsPath } from '@/dispatch/prompts'
import type { RosterSession } from '@/dispatch/roster'
import type { RunsAt } from '@/sessions/context'

const CONTROLLER = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'
const ONE = '7c5dcf5d-1111-4222-8333-444455556666'
const TWO = '11112222-1111-4222-8333-444455556666'
const ALPHA = '/canon:auto-ship .canon/plans/feature-alpha.md'
const NOWHERE: RunsAt = { model: null, effort: null }

let ROOT: string
let ROSTER: RosterSession[] | null
let COMMANDS: Record<string, string>
let RUNS: Record<string, RunsAt>

const session = (
  sessionId: string,
  name: string,
  branch = 'main',
): RosterSession => ({ sessionId, name, branch })

const taskPath = (stem: string): string =>
  join(ROOT, '.canon', 'tasks', `${stem}.md`)

const read = (path: string): Promise<string> => readFile(path, 'utf8')

const writeTask = async (stem: string, plan: string): Promise<void> => {
  const link = `[feature-${plan}](../plans/feature-${plan}.md)`
  await writeFile(
    taskPath(stem),
    `# ${stem.split('-')[0]}: Row\n\nPlan: ${link}\n`,
  )
  await writeFile(
    join(ROOT, '.canon', 'plans', `feature-${plan}.md`),
    `# Feature: ${plan}\n\n## Files to touch\n\n- \`src/${plan}.ts\`: changed\n`,
  )
}

const boardPath = () => join(ROOT, '.canon', 'tasks', 'priority.md')

/** The stems under one group of the board, read off their links. */
const stemsUnder = async (group: string): Promise<string[]> => {
  const section = (await read(boardPath())).split(`## ${group}\n`)[1] ?? ''
  const rows = section.split('\n## ')[0]
  return [...rows.matchAll(/\]\(([^\s/]+)\.md\)/g)].map((match) => match[1])
}

const queue = (task: string, planFirst = false) =>
  addPrompt(
    ROOT,
    {
      task,
      role: 'worker',
      model: 'opus',
      effort: 'high',
      controller: CONTROLLER,
      planFirst,
    },
    { readClaim: async () => ({ claimed: false, readable: true }) },
  )

const queuedLabels = async (): Promise<string[]> => {
  const listed = await listPrompts(ROOT)
  if (!listed.ok) throw new Error(listed.message)
  return listed.prompts.map((prompt) => prompt.label)
}

const launched = () =>
  recordLaunched(ROOT, {
    roster: async () => ROSTER,
    commandOf: (sessionId) => COMMANDS[sessionId] ?? null,
    runsAt: (sessionId) => RUNS[sessionId] ?? NOWHERE,
    ownId: CONTROLLER,
  })

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-launched-'))
  ROSTER = []
  COMMANDS = {}
  RUNS = {}
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })
  await writeTask('v1.1-alpha', 'alpha')
  await writeTask('v1.2-beta', 'beta')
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
      '| [v1.1: Row](v1.1-alpha.md) | `src/alpha.ts` | worker, opus, high, hand | Wave 9. |',
      '| [v1.2: Row](v1.2-beta.md) | `src/beta.ts` | worker, opus, high, background | Wave 9. |',
      '',
      '## Needs a plan',
      '',
    ].join('\n'),
  )
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('recordLaunched', () => {
  it('should record a builder on its row, move the row, and clear its prompt', async () => {
    await queue('v1.1')
    ROSTER = [session(ONE, 'Build the alpha row', 'feat/alpha')]
    RUNS = { [ONE]: { model: 'claude-opus-5-6', effort: 'high' } }

    const outcome = await launched()

    expect(outcome).toMatchObject({
      ok: true,
      launched: [
        {
          task: 'v1.1-alpha',
          plan: '.canon/plans/feature-alpha.md',
          session: { name: 'Build the alpha row', sessionId: ONE },
          by: 'branch',
          runsAsPicked: true,
        },
      ],
      several: [],
      waiting: [],
    })
    expect(await read(taskPath('v1.1-alpha'))).toContain(
      `Sessions: Build the alpha row (${ONE})`,
    )
    expect(await stemsUnder('In flight')).toEqual(['v1.1-alpha'])
    expect(await queuedLabels()).toEqual([])
  })

  it('should keep a prompt queued while no session runs it', async () => {
    await queue('v1.1')
    ROSTER = [session(TWO, 'something else', 'feat/other')]
    const before = await read(promptsPath(ROOT))

    const outcome = await launched()

    expect(outcome).toMatchObject({
      ok: true,
      launched: [],
      waiting: [{ task: 'v1.1-alpha' }],
    })
    expect(await read(promptsPath(ROOT))).toBe(before)
    expect(await stemsUnder('In flight')).toEqual([])
  })

  it('should match the queued name before the session enters its branch', async () => {
    await queue('v1.1')
    ROSTER = [session(ONE, `worker-${basename(ROOT)}-alpha`)]

    expect(await launched()).toMatchObject({
      launched: [{ task: 'v1.1-alpha', by: 'name' }],
    })
  })

  it('should match the command in the log of a session under its own title', async () => {
    await queue('v1.1')
    ROSTER = [session(ONE, 'New chat'), session(TWO, 'Another chat')]
    COMMANDS = { [ONE]: ALPHA, [TWO]: `${ALPHA} --any-size` }

    expect(await launched()).toMatchObject({
      launched: [{ session: { sessionId: ONE }, by: 'command' }],
    })
  })

  it('should never match the session that runs it', async () => {
    await queue('v1.1')
    ROSTER = [session(CONTROLLER, 'orchestrator')]
    COMMANDS = { [CONTROLLER]: ALPHA }

    expect(await launched()).toMatchObject({
      launched: [],
      waiting: [{ task: 'v1.1-alpha' }],
    })
  })

  it('should leave a row two live sessions match and name both', async () => {
    await queue('v1.1')
    ROSTER = [
      session(ONE, 'first', 'feat/alpha'),
      session(TWO, 'second', 'feat/alpha'),
    ]

    const outcome = await launched()

    expect(outcome).toMatchObject({
      ok: true,
      launched: [],
      several: [
        {
          task: 'v1.1-alpha',
          by: 'branch',
          sessions: [{ sessionId: ONE }, { sessionId: TWO }],
        },
      ],
    })
    expect(await queuedLabels()).toEqual(['v1.1'])
    expect(await read(taskPath('v1.1-alpha'))).not.toContain('Sessions:')
  })

  it('should record a hand-launch row the queue already dropped', async () => {
    ROSTER = [session(ONE, 'Build alpha', 'feat/alpha')]

    const outcome = await launched()

    expect(outcome).toMatchObject({
      launched: [
        { task: 'v1.1-alpha', picked: { model: 'opus', effort: 'high' } },
      ],
    })
    expect(await stemsUnder('In flight')).toEqual(['v1.1-alpha'])
  })

  it('should leave alone a background row nothing queued', async () => {
    ROSTER = [session(ONE, 'Build beta', 'feat/beta')]

    expect(await launched()).toMatchObject({ launched: [], waiting: [] })
    expect(await stemsUnder('Up next')).toEqual(['v1.1-alpha', 'v1.2-beta'])
  })

  it('should change nothing on a second run', async () => {
    await queue('v1.1')
    ROSTER = [session(ONE, 'Build alpha', 'feat/alpha')]
    await launched()
    const before = await read(boardPath())

    expect(await launched()).toMatchObject({ ok: true, launched: [] })
    expect(await read(boardPath())).toBe(before)
  })

  it('should wait for a plan-first builder to enter its branch', async () => {
    await writeFile(taskPath('v1.3-gamma'), '# v1.3: Row\n')
    await queue('v1.3', true)
    const name = `worker-${basename(ROOT)}-gamma`
    ROSTER = [session(ONE, name)]

    expect(await launched()).toMatchObject({
      launched: [],
      waiting: [{ task: 'v1.3-gamma', plan: null }],
    })
  })
})

describe('a task split into several plans', () => {
  const THREE = '33334444-1111-4222-8333-444455556666'

  const plan = (slug: string) =>
    `[feature-${slug}](../plans/feature-${slug}.md)`

  beforeEach(async () => {
    await writeFile(
      taskPath('v1.1-alpha'),
      `# v1.1: Row\n\nPlan: ${plan('alpha')}, ${plan('second')}\n`,
    )
    ROSTER = [session(ONE, 'Build alpha', 'feat/alpha')]
    await launched()
  })

  it('should record a later builder once the first moved the row', async () => {
    ROSTER?.push(session(TWO, 'Build second', 'feat/second'))

    const outcome = await launched()

    expect(outcome).toMatchObject({
      ok: true,
      launched: [
        {
          task: 'v1.1-alpha',
          plan: '.canon/plans/feature-second.md',
          session: { sessionId: TWO },
          picked: { model: 'opus', effort: 'high' },
        },
      ],
      several: [],
    })
    expect(await read(taskPath('v1.1-alpha'))).toContain(
      `Build second (${TWO})`,
    )
    expect(await stemsUnder('In flight')).toEqual(['v1.1-alpha'])
  })

  it('should report nothing new once every builder is on the row', async () => {
    ROSTER?.push(session(TWO, 'Build second', 'feat/second'))
    await launched()

    expect(await launched()).toMatchObject({ launched: [], several: [] })
  })

  it('should not report a second session beside a builder the row names', async () => {
    ROSTER?.push(session(THREE, 'a visitor', 'feat/alpha'))

    expect(await launched()).toMatchObject({ launched: [], several: [] })
  })
})

it('should leave a row in flight on one plan to the session that builds it', async () => {
  ROSTER = [session(ONE, 'Build alpha', 'feat/alpha')]
  await launched()
  ROSTER = [session(TWO, 'a visitor', 'feat/alpha')]

  expect(await launched()).toMatchObject({ launched: [], several: [] })
})

describe('the model and effort a builder runs at', () => {
  it.each([
    ['another model', 'claude-sonnet-5-6', 'high', false],
    ['another effort', 'claude-opus-5-6', 'low', false],
    ['another effort under an unread model', null, 'low', false],
    ['nothing readable yet', null, null, null],
  ])(
    'should record it all the same on %s',
    async (_, model, effort, runsAsPicked) => {
      await queue('v1.1')
      ROSTER = [session(ONE, 'Build alpha', 'feat/alpha')]
      RUNS = { [ONE]: { model, effort } }

      expect(await launched()).toMatchObject({
        ok: true,
        launched: [
          {
            picked: { model: 'opus', effort: 'high' },
            runs: { model, effort },
            runsAsPicked,
          },
        ],
      })
    },
  )
})

describe('a launch that cannot be recorded', () => {
  it('should refuse when the live sessions cannot be read', async () => {
    await queue('v1.1')
    ROSTER = null

    expect(await launched()).toMatchObject({ ok: false, reason: 'no-roster' })
  })

  it('should refuse when the board cannot be read', async () => {
    rmSync(boardPath())

    expect(await launched()).toMatchObject({ ok: false, reason: 'no-board' })
  })

  it('should refuse a queue a hand edit broke', async () => {
    mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
    await writeFile(promptsPath(ROOT), 'broken\n')

    expect(await launched()).toMatchObject({ ok: false, reason: 'malformed' })
  })

  it('should keep the prompt and name the row when a write fails', async () => {
    await queue('v1.1')
    ROSTER = [session(ONE, '', 'feat/alpha')]

    expect(await launched()).toMatchObject({
      ok: false,
      reason: 'unrecorded',
      launched: [],
      left: [{ task: 'v1.1-alpha', session: { sessionId: ONE } }],
    })
    expect(await queuedLabels()).toEqual(['v1.1'])
  })
})

describe('launchCommand', () => {
  const FOLDED = [
    '<command-message>canon:auto-ship</command-message>',
    '<command-name>/canon:auto-ship</command-name>',
    `<command-args>.canon/plans/feature-alpha.md\nController: ${CONTROLLER}</command-args>`,
  ].join('\n')

  const writeLog = async (...entries: object[]): Promise<void> => {
    const folder = join(ROOT, 'projects', 'one')
    mkdirSync(folder, { recursive: true })
    const lines = entries.map((entry, at) =>
      JSON.stringify({ uuid: String(at), ...entry }),
    )
    await writeFile(join(folder, `${ONE}.jsonl`), `${lines.join('\n')}\n`)
  }

  const said = (content: string, kind = 'human') => ({
    type: 'user',
    origin: { kind },
    message: { role: 'user', content },
  })

  const commandIn = () => launchCommand(ONE, join(ROOT, 'projects'))

  it.each([
    ['a slash command', FOLDED],
    ['a pasted fence', `\`\`\`text\n${ALPHA}\nController: x\n\`\`\``],
  ])('should read the command the operator ran as %s', async (_, content) => {
    await writeLog(said('Hello'), said(content))

    expect(commandIn()).toBe(ALPHA)
  })

  it('should read the last command of a session given two', async () => {
    await writeLog(
      said('/canon:auto-ship .canon/plans/feature-old.md'),
      said(ALPHA),
    )

    expect(commandIn()).toBe(ALPHA)
  })

  it('should not take a command another session sent or the session wrote', async () => {
    await writeLog(said(ALPHA, 'peer'), {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: ALPHA }] },
    })

    expect(commandIn()).toBeNull()
  })

  it('should not take a command named inside a sentence', async () => {
    await writeLog(said(`Did ${ALPHA} work?`))

    expect(commandIn()).toBeNull()
  })

  it('should read a log of an unknown shape as no command', async () => {
    await writeLog(said(ALPHA), {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: { odd: true } },
    })

    expect(commandIn()).toBeNull()
  })

  it('should read a missing log as no command', () => {
    expect(commandIn()).toBeNull()
  })
})
