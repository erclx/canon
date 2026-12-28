import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { palette } from '@/cli/ui'
import { launchPath } from '@/dispatch/lines'
import type { RosterSession } from '@/dispatch/roster'
import { type StartInput, startReviewer } from '@/dispatch/start'

const CONTROLLER = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'
const STARTED = '7c5dcf5d-1111-4222-8333-444455556666'
const EARLIER = '11112222-1111-4222-8333-444455556666'

let ROOT: string
let LAUNCHES: (readonly string[])[]
let ROSTER: RosterSession[] | null
let PRINTS: string

const taskPath = (stem: string): string =>
  join(ROOT, '.canon', 'tasks', `${stem}.md`)

const nameOf = (kind: string): string => `${kind}-${basename(ROOT)}-wave9`

const session = (sessionId: string, name: string): RosterSession => ({
  sessionId,
  name,
  branch: 'main',
})

const buildInput = (overrides: Partial<StartInput> = {}): StartInput => ({
  tasks: ['v1.1-alpha', 'v1.2'],
  wave: '9',
  role: 'reviewer',
  model: 'opus',
  effort: 'high',
  controller: CONTROLLER,
  ...overrides,
})

const start = (input: StartInput = buildInput()) =>
  startReviewer(ROOT, input, {
    launch: async (args) => {
      LAUNCHES.push(args)
      const name = args[args.indexOf('-n') + 1]
      if (ROSTER !== null && PRINTS.includes(STARTED.slice(0, 8))) {
        ROSTER.push(session(STARTED, name))
      }
      return { stdout: PRINTS, stderr: '' }
    },
    roster: async () => ROSTER,
    sleep: async () => {},
  })

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-start-'))
  LAUNCHES = []
  ROSTER = [session(CONTROLLER, 'orchestrator')]
  PRINTS = 'backgrounded · 7c5dcf5d · reviewer\n  claude agents  list\n'
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'dispatch'), { recursive: true })
  await writeFile(taskPath('v1.1-alpha'), '# v1.1: Alpha row\n')
  await writeFile(taskPath('v1.2-beta'), '# v1.2: Beta row\n')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(ROOT, { recursive: true, force: true })
})

describe('startReviewer', () => {
  it('should start one reviewer and record it on every row named', async () => {
    const outcome = await start()

    expect(outcome).toEqual({
      ok: true,
      session: { name: nameOf('reviewer'), sessionId: STARTED },
      recorded: ['v1.1-alpha', 'v1.2-beta'],
    })
    expect(LAUNCHES).toHaveLength(1)
    const line = `Sessions: ${nameOf('reviewer')} (${STARTED})`
    expect(await readFile(taskPath('v1.1-alpha'), 'utf8')).toContain(line)
    expect(await readFile(taskPath('v1.2-beta'), 'utf8')).toContain(line)
  })

  it('should launch in the background with the question tool off and the saved lines last', async () => {
    await writeFile(
      launchPath(ROOT),
      '## In every prompt\n\n- **Code reviewer:** Never merge.\n- **Builders:** Skip it.\n',
    )

    await start()

    const [args] = LAUNCHES
    expect(args.slice(0, -1)).toEqual([
      '--bg',
      '--model',
      'opus',
      '--effort',
      'high',
      '--disallowedTools',
      'AskUserQuestion',
      '-n',
      nameOf('reviewer'),
    ])
    const prompt = (args.at(-1) ?? '').split('\n')
    expect(prompt[0]).toMatch(
      /^Run \/canon:role-reviewer\. You are the shared code reviewer for wave 9\./,
    )
    expect(prompt.slice(1)).toEqual([
      `Controller: ${CONTROLLER}`,
      'Never merge.',
    ])
  })

  it('should start a UI reviewer under a name of its own beside a live code reviewer', async () => {
    ROSTER = [session(EARLIER, nameOf('reviewer'))]

    const outcome = await start(buildInput({ role: 'ui-reviewer' }))

    expect(outcome).toMatchObject({
      ok: true,
      session: { name: nameOf('reviewer-ui') },
    })
  })

  it('should record a row named twice once', async () => {
    const outcome = await start(buildInput({ tasks: ['v1.1', 'v1.1-alpha'] }))

    expect(outcome).toMatchObject({ ok: true, recorded: ['v1.1-alpha'] })
  })

  it('should read the id through the colors a terminal gets', async () => {
    vi.stubEnv('NO_COLOR', '')
    const { WHITE, NC } = palette({ isTTY: true })
    PRINTS = `backgrounded · ${WHITE}7c5dcf5d${NC} · reviewer\n`

    const outcome = await start()

    expect(WHITE).not.toBe('')
    expect(outcome).toMatchObject({
      ok: true,
      session: { sessionId: STARTED },
    })
  })
})

describe('a wave whose reviewer is alive', () => {
  it('should refuse and name the session', async () => {
    ROSTER = [session(EARLIER, nameOf('reviewer'))]

    const outcome = await start()

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'live',
      session: { name: nameOf('reviewer'), sessionId: EARLIER },
    })
    expect(LAUNCHES).toEqual([])
  })

  it('should refuse one renamed since a row recorded it', async () => {
    ROSTER = [session(EARLIER, 'my reviews')]
    await writeFile(
      taskPath('v1.2-beta'),
      `# v1.2: Beta row\n\nSessions: ${nameOf('reviewer')} (${EARLIER})\n`,
    )

    const outcome = await start()

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'live',
      session: { name: 'my reviews', sessionId: EARLIER },
    })
  })

  it('should start a second with --another and keep the first on the row', async () => {
    ROSTER = [session(EARLIER, nameOf('reviewer'))]
    await writeFile(
      taskPath('v1.1-alpha'),
      `# v1.1: Alpha row\n\nSessions: ${nameOf('reviewer')} (${EARLIER})\n`,
    )

    const outcome = await start(buildInput({ another: true }))

    expect(outcome).toMatchObject({
      ok: true,
      session: { sessionId: STARTED },
    })
    const text = await readFile(taskPath('v1.1-alpha'), 'utf8')
    expect(text.indexOf(EARLIER)).toBeGreaterThan(-1)
    expect(text.indexOf(STARTED)).toBeGreaterThan(text.indexOf(EARLIER))
  })
})

describe('a launch that cannot be trusted', () => {
  it.each([
    ['no row', { tasks: [] }, 'bad-input'],
    ['a builder role', { role: 'worker' }, 'bad-input'],
    ['a wave that is no number', { wave: 'nine' }, 'bad-input'],
    ['a short controller id', { controller: 'ac740c2e' }, 'bad-input'],
    ['a row that is not on the board', { tasks: ['v9.9'] }, 'no-task'],
  ])('should start nothing for %s', async (_, overrides, reason) => {
    const outcome = await start(buildInput(overrides))

    expect(outcome).toMatchObject({ ok: false, reason })
    expect(LAUNCHES).toEqual([])
  })

  it('should start nothing when the live sessions cannot be read', async () => {
    ROSTER = null

    expect(await start()).toMatchObject({ ok: false, reason: 'no-roster' })
    expect(LAUNCHES).toEqual([])
  })

  it('should report a launch that printed no id', async () => {
    PRINTS = 'error: unknown option'

    const outcome = await start()

    expect(outcome).toMatchObject({ ok: false, reason: 'launch-failed' })
  })

  it('should name the session and every row left when it never registers', async () => {
    PRINTS = 'backgrounded · 99999999 · reviewer\n'

    const outcome = await start()

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'unrecorded',
      session: { name: nameOf('reviewer'), sessionId: '99999999' },
      recorded: [],
      left: ['v1.1-alpha', 'v1.2-beta'],
    })
  })

  it('should record the other rows when one fails and name the one left', async () => {
    const input = buildInput()
    const outcome = await startReviewer(ROOT, input, {
      launch: async () => {
        rmSync(taskPath('v1.1-alpha'))
        ROSTER?.push(session(STARTED, nameOf('reviewer')))
        return { stdout: PRINTS, stderr: '' }
      },
      roster: async () => ROSTER,
      sleep: async () => {},
    })

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'unrecorded',
      session: { sessionId: STARTED },
      recorded: ['v1.2-beta'],
      left: ['v1.1-alpha'],
    })
  })
})
