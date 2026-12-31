import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type HandoverDeps,
  type HandoverEvidence,
  prepareHandover,
} from '@/dispatch/handover'
import type { RosterSession } from '@/dispatch/roster'

const WORKER = '7c5dcf5d-1111-4222-8333-444455556666'
const FIRST = '11112222-1111-4222-8333-444455556666'
const SECOND = '33334444-1111-4222-8333-444455556666'
const PLAN = '.canon/plans/feature-alpha.md'
const SETTLED: HandoverEvidence = { owed: [], hasDrivableBox: false }

let ROOT: string
let PROJECT: string
let ROSTER: RosterSession[] | null
let EVIDENCE: HandoverEvidence | undefined
let OPEN: { number: number; branch: string }[] | undefined
let FILES: Record<number, string[]>
let STATE: 'open' | 'closed'

const session = (
  sessionId: string,
  name: string,
  branch = 'main',
): RosterSession => ({ sessionId, name, branch })

const worker = () => session(WORKER, `worker-${PROJECT}-alpha`, 'feat/alpha')

const writeTask = (stem: string, ...lines: string[]): Promise<void> =>
  writeFile(
    join(ROOT, '.canon', 'tasks', `${stem}.md`),
    [`# ${stem.split('-')[0]}: Row`, '', ...lines, ''].join('\n'),
  )

const writePlan = (risk: string): Promise<void> =>
  writeFile(
    join(ROOT, PLAN),
    `# Feature: alpha\n\n## Weight\n\n- **Weight:** heavy\n- **Risk:** ${risk}\n`,
  )

const handover = (number = '12', role = 'reviewer') => {
  const deps: HandoverDeps = {
    pull: async () => ({ kind: 'read', branch: 'feat/alpha', state: STATE }),
    evidence: async () => EVIDENCE,
    openPulls: async () => OPEN,
    files: async (pull) => FILES[pull],
    roster: async () => ROSTER,
  }
  return prepareHandover(ROOT, { number, role }, deps)
}

const messageOf = async (role?: string): Promise<string[]> => {
  const outcome = await handover('12', role)
  if (!outcome.ok) throw new Error(outcome.message)
  return outcome.message.split('\n')
}

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-handover-'))
  PROJECT = basename(ROOT)
  mkdirSync(join(ROOT, '.canon', 'tasks'), { recursive: true })
  mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })
  await writePlan('low, since it only reads')
  await writeTask(
    'v1.1-alpha',
    'Plan: [feature-alpha](../plans/feature-alpha.md)',
    '',
    'Pull request: #12',
    '',
    `Sessions: worker-${PROJECT}-alpha (${WORKER}), reviewer-${PROJECT}-wave9 (${FIRST})`,
  )
  ROSTER = [worker(), session(FIRST, `reviewer-${PROJECT}-wave9`)]
  EVIDENCE = SETTLED
  OPEN = [{ number: 12, branch: 'feat/alpha' }]
  FILES = { 12: ['src/a.ts', 'src/b.ts'] }
  STATE = 'open'
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('prepareHandover', () => {
  it('should address the reviewer and name the row, the worker, and the plan', async () => {
    const outcome = await handover()

    expect(outcome).toMatchObject({
      ok: true,
      pullRequest: 12,
      task: 'v1.1-alpha',
      plan: PLAN,
      branch: 'feat/alpha',
      worker: { sessionId: WORKER },
      reviewer: { name: `reviewer-${PROJECT}-wave9`, sessionId: FIRST },
    })
    expect(await messageOf()).toEqual([
      `Review #12, row v1.1-alpha, as a fresh change. The worker holding its branch is the session whose sessionId is ${WORKER}.`,
      `Its plan is ${PLAN}.`,
    ])
  })

  it('should find the row and its plan when the task is parked', async () => {
    const tasks = join(ROOT, '.canon', 'tasks')
    mkdirSync(join(tasks, 'backlog'))
    await rm(join(tasks, 'v1.1-alpha.md'))
    await writeTask(
      'backlog/v1.1-alpha',
      'Plan: [feature-alpha](../../plans/feature-alpha.md)',
      '',
      'Pull request: #12',
    )

    expect(await handover()).toMatchObject({ task: 'v1.1-alpha', plan: PLAN })
  })

  it('should list the uncaptured paths and the files other pull requests change', async () => {
    EVIDENCE = { ...SETTLED, uncaptured: ['web/a.css', 'web/b.css'] }
    OPEN = [
      { number: 12, branch: 'feat/alpha' },
      { number: 13, branch: 'feat/beta' },
      { number: 14, branch: 'feat/gamma' },
    ]
    FILES = { 12: ['src/a.ts', 'src/b.ts'], 13: ['src/b.ts'], 14: ['src/c.ts'] }

    const outcome = await handover()

    expect(outcome).toMatchObject({
      uncaptured: ['web/a.css', 'web/b.css'],
      shared: [{ pullRequest: 13, files: ['src/b.ts'] }],
      isSharedRead: true,
    })
    const message = (await messageOf()).join('\n')
    expect(message).toContain('uncaptured: `web/a.css`, `web/b.css`.')
    expect(message).toContain('- **Waived capture:** `<path>`: <reason>')
    expect(message).toContain('#13 (`src/b.ts`)')
    expect(message).not.toContain('#14')
  })

  it.each([
    ['the open list', () => (OPEN = undefined)],
    ['one pull request’s files', () => OPEN?.push({ number: 15, branch: 'x' })],
  ])(
    'should say the comparison is incomplete when %s cannot be read',
    async (_, breakRead) => {
      breakRead()

      const outcome = await handover()

      expect(outcome).toMatchObject({ ok: true, isSharedRead: false })
      expect((await messageOf()).join('\n')).toContain('could not be compared')
    },
  )

  it('should give a high risk plan’s reason and point at its Review focus', async () => {
    await writePlan('high, since a wrong match deletes work.')

    expect((await messageOf()).join('\n')).toContain(
      'That plan is risk: high, since a wrong match deletes work. Look harder at what its Review focus names.',
    )
  })

  it('should say the evidence check went unread rather than settled', async () => {
    EVIDENCE = undefined

    expect(await handover()).toMatchObject({ ok: true, isEvidenceRead: false })
    expect((await messageOf()).join('\n')).toContain(
      'evidence check could not be read',
    )
  })

  it('should find the row by its plan when no task records the number', async () => {
    await writeTask(
      'v1.1-alpha',
      'Plan: [feature-alpha](../plans/feature-alpha.md)',
    )

    expect(await handover()).toMatchObject({ ok: true, task: 'v1.1-alpha' })
  })

  it('should name the plan its branch builds on a split task', async () => {
    await writeTask(
      'v1.1-alpha',
      'Plan: [feature-first](../plans/feature-first.md), [feature-alpha](../plans/feature-alpha.md)',
      '',
      'Pull request: #11, #12',
    )

    expect(await handover()).toMatchObject({ ok: true, plan: PLAN })
  })
})

describe('the sessions a handover names', () => {
  const twoReviewers = () =>
    writeTask(
      'v1.1-alpha',
      'Pull request: #12',
      '',
      `Sessions: reviewer-${PROJECT}-wave9 (${FIRST}), reviewer-${PROJECT}-wave9 (${SECOND})`,
    )

  it('should take the last reviewer recorded when both are alive', async () => {
    await twoReviewers()
    ROSTER?.push(session(SECOND, `reviewer-${PROJECT}-wave9`))

    expect(await handover()).toMatchObject({ reviewer: { sessionId: SECOND } })
  })

  it('should take the one still alive when the last is gone', async () => {
    await twoReviewers()

    expect(await handover()).toMatchObject({ reviewer: { sessionId: FIRST } })
  })

  it('should say none is when every reviewer is gone', async () => {
    ROSTER = [worker()]

    expect(await handover()).toMatchObject({ ok: true, reviewer: null })
  })

  it('should give a renamed reviewer its live name', async () => {
    ROSTER = [worker(), session(FIRST, 'my reviews')]

    expect(await handover()).toMatchObject({
      reviewer: { name: 'my reviews', sessionId: FIRST },
    })
  })

  it('should send findings to the controller when no session holds the branch', async () => {
    ROSTER = [session(FIRST, `reviewer-${PROJECT}-wave9`)]

    expect(await handover()).toMatchObject({ ok: true, worker: null })
    expect((await messageOf())[0]).toContain(
      'so send its findings to the controller',
    )
  })

  it('should take the recorded builder when two sessions hold the branch', async () => {
    ROSTER?.unshift(session(SECOND, 'a visitor', 'feat/alpha'))

    expect(await handover()).toMatchObject({ worker: { sessionId: WORKER } })
  })
})

describe('a UI handover', () => {
  beforeEach(() => {
    ROSTER?.push(session(SECOND, `reviewer-ui-${PROJECT}-wave9`))
  })

  it('should address the UI reviewer and carry no code facts', async () => {
    await writePlan('high, since it is.')
    await writeTask(
      'v1.1-alpha',
      'Plan: [feature-alpha](../plans/feature-alpha.md)',
      '',
      'Pull request: #12',
      '',
      `Sessions: reviewer-ui-${PROJECT}-wave9 (${SECOND}), reviewer-${PROJECT}-wave9 (${FIRST})`,
    )
    EVIDENCE = { owed: [], hasDrivableBox: true, uncaptured: ['web/a.css'] }

    expect(await handover('12', 'ui-reviewer')).toMatchObject({
      reviewer: { sessionId: SECOND },
    })
    expect(await messageOf('ui-reviewer')).toEqual([
      `Drive #12, row v1.1-alpha. The worker holding its branch is the session whose sessionId is ${WORKER}.`,
    ])
  })

  it('should say the evidence check went unread', async () => {
    EVIDENCE = undefined

    expect((await messageOf('ui-reviewer')).join('\n')).toContain(
      'evidence check could not be read',
    )
  })

  it('should refuse a pull request with nothing to drive', async () => {
    expect(await handover('12', 'ui-reviewer')).toMatchObject({
      ok: false,
      reason: 'nothing-to-drive',
    })
  })
})

describe('a pull request that cannot be handed over', () => {
  it('should send one owing its evidence back to its worker', async () => {
    EVIDENCE = { owed: ['evidence'], hasDrivableBox: false }

    expect(await handover()).toMatchObject({
      ok: false,
      reason: 'evidence-owed',
      worker: { sessionId: WORKER },
    })
  })

  it('should hand over one waiting on its preview alone', async () => {
    EVIDENCE = { owed: ['preview'], hasDrivableBox: false }

    expect(await handover()).toMatchObject({ ok: true })
  })

  it('should refuse one already closed', async () => {
    STATE = 'closed'

    expect(await handover()).toMatchObject({ ok: false, reason: 'closed' })
  })

  it('should refuse one no task names', async () => {
    await writeTask('v1.1-alpha')

    expect(await handover()).toMatchObject({ ok: false, reason: 'no-task' })
  })

  it('should refuse when the live sessions cannot be read', async () => {
    ROSTER = null

    expect(await handover()).toMatchObject({ ok: false, reason: 'no-roster' })
  })

  it.each([
    ['a number that is none', '12x', 'reviewer'],
    ['a builder role', '12', 'worker'],
  ])('should refuse %s', async (_, number, role) => {
    expect(await handover(number, role)).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
  })
})
