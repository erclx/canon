import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionRow } from '@/sessions/find'
import {
  checkRequest,
  type ClosedLog,
  launchReopen,
  planReopen,
  readClosedLog,
  type ReopenEffects,
  type ReopenPlan,
  settleClosed,
} from '@/sessions/reopen'

const ID = 'd78bd4ad-e0fd-4d67-a0e1-74a5a3098663'
const COPY = '716e7c64'

const CLOSED: SessionRow = {
  sessionId: ID,
  name: 'reviewer-parser',
  app: 'terminal',
  live: false,
  self: false,
  lastAt: '2027-01-01T10:00:00.000Z',
  firstWords: 'Review the row',
}

const LOG: ClosedLog = {
  folder: '/work/repo',
  folderStands: true,
  ranAt: { model: 'claude-opus-5-5', effort: 'high' },
}

const STOPPED = new Map([[ID, 'd78bd4ad']])
const REMOVED = new Map<string, string>()

function found(session: SessionRow) {
  return { state: 'found', session, transcript: '/log.jsonl' } as const
}

describe('checkRequest', () => {
  it.each([
    ['a blank name', ' ', { instructions: 'Go on' }],
    ['blank instructions', 'parser', { instructions: ' \n' }],
    ['a blank model', 'parser', { instructions: 'Go on', model: '' }],
    ['an effort of two words', 'p', { instructions: 'Go', effort: 'a b' }],
  ])('should refuse %s', (_, name, request) => {
    expect(checkRequest(name, request)).toMatchObject({ reason: 'bad-input' })
  })

  it('should pass a name with instructions', () => {
    expect(checkRequest('parser', { instructions: 'Go on' })).toBeNull()
  })
})

describe('settleClosed', () => {
  it('should settle on a session that has ended', () => {
    expect(settleClosed('reviewer-parser', found(CLOSED))).toMatchObject({
      state: 'found',
      session: CLOSED,
    })
  })

  it('should list every session sharing the name', () => {
    const sessions = [CLOSED, { ...CLOSED, sessionId: 'b2' }]

    expect(
      settleClosed('reviewer-parser', { state: 'several', sessions }),
    ).toMatchObject({ state: 'refused', reason: 'several', sessions })
  })

  it('should list the newest sessions when none has the name', () => {
    expect(
      settleClosed('nobody', { state: 'none', sessions: [CLOSED] }),
    ).toMatchObject({ reason: 'not-found', sessions: [CLOSED] })
  })

  it('should refuse a running session, naming the id to message', () => {
    const settled = settleClosed('p', found({ ...CLOSED, live: true }))

    expect(settled).toMatchObject({
      reason: 'live',
      message: expect.stringContaining(ID),
    })
  })

  it('should refuse a session the roster cannot place', () => {
    expect(settleClosed('p', found({ ...CLOSED, live: null }))).toMatchObject({
      reason: 'maybe-live',
    })
  })

  it('should refuse a desktop session', () => {
    expect(
      settleClosed('p', found({ ...CLOSED, app: 'desktop' })),
    ).toMatchObject({ reason: 'desktop' })
  })
})

describe('planReopen', () => {
  const request = { instructions: 'Review the next row' }

  it('should resume a stopped session with no option at all', () => {
    expect(planReopen(CLOSED, LOG, STOPPED, request)).toEqual({
      state: 'planned',
      sessionId: ID,
      name: 'reviewer-parser',
      closed: 'stopped',
      folder: '/work/repo',
      args: ['--bg', '--resume', ID, '--', 'Review the next row'],
      clientId: 'd78bd4ad',
    })
  })

  it('should resume a removed session at what its log says, named again', () => {
    expect(planReopen(CLOSED, LOG, REMOVED, request)).toMatchObject({
      closed: 'removed',
      args: [
        '--bg',
        '--resume',
        ID,
        '--model',
        'claude-opus-5-5',
        '--effort',
        'high',
        '--disallowedTools',
        'AskUserQuestion',
        '-n',
        'reviewer-parser',
        '--',
        'Review the next row',
      ],
      clientId: 'd78bd4ad',
    })
  })

  it('should take the model and effort asked for over the log', () => {
    const plan = planReopen(CLOSED, LOG, REMOVED, {
      ...request,
      model: 'sonnet',
      effort: 'low',
    })

    expect(plan).toMatchObject({
      args: expect.arrayContaining(['sonnet', 'low']),
    })
  })

  it('should leave the question tool on for a removed talk session', () => {
    const talk = { ...CLOSED, name: 'planner-canon-talk' }

    const plan = planReopen(talk, LOG, REMOVED, request)

    expect(plan).toMatchObject({
      args: [
        '--bg',
        '--resume',
        ID,
        '--model',
        'claude-opus-5-5',
        '--effort',
        'high',
        '-n',
        'planner-canon-talk',
        '--',
        'Review the next row',
      ],
    })
  })

  it('should leave the question tool on when asked to', () => {
    const plan = planReopen(CLOSED, LOG, REMOVED, { ...request, talk: true })

    expect(plan).toMatchObject({
      args: expect.not.arrayContaining(['--disallowedTools']),
    })
  })

  it('should name nothing when nothing ever named the session', () => {
    const plan = planReopen({ ...CLOSED, name: null }, LOG, REMOVED, request)

    expect(plan).toMatchObject({ args: expect.not.arrayContaining(['-n']) })
  })

  it.each(['-v is the flag to check', '/canon:review-pr 12', `say "it's"\nok`])(
    'should pass %j whole as the last argument',
    (instructions) => {
      const plan = planReopen(CLOSED, LOG, REMOVED, { instructions })

      expect((plan as ReopenPlan).args.slice(-2)).toEqual(['--', instructions])
    },
  )

  it.each([{ model: 'opus' }, { effort: 'high' }, { talk: true }])(
    'should refuse %j on a stopped session',
    (option) => {
      expect(
        planReopen(CLOSED, LOG, STOPPED, { ...request, ...option }),
      ).toMatchObject({ reason: 'keeps-settings' })
    },
  )

  it.each([
    { model: null, effort: 'high' },
    { model: 'claude-opus-5-5', effort: null },
  ])('should refuse a removed session whose log reads %j', (ranAt) => {
    expect(
      planReopen(CLOSED, { ...LOG, ranAt }, REMOVED, request),
    ).toMatchObject({ reason: 'no-settings' })
  })

  it('should refuse when the saved sessions cannot be read', () => {
    expect(planReopen(CLOSED, LOG, undefined, request)).toMatchObject({
      reason: 'no-list',
    })
  })

  it('should refuse when the launch folder is gone, naming it', () => {
    expect(
      planReopen(CLOSED, { ...LOG, folderStands: false }, STOPPED, request),
    ).toMatchObject({
      reason: 'folder-gone',
      message: expect.stringContaining('/work/repo'),
    })
  })
})

describe('readClosedLog', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canon-reopen-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('should read the launch folder and the settings of the last reply', () => {
    const transcript = join(dir, 'log.jsonl')
    const reply = (model: string, effort: string) => ({
      type: 'assistant',
      effort,
      message: { model, content: [] },
    })
    const entries = [
      { type: 'user', cwd: dir },
      reply('claude-opus-5-5', 'high'),
      reply('claude-sonnet-5-5', 'low'),
    ]
    writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join('\n'))

    expect(readClosedLog(transcript)).toEqual({
      folder: dir,
      folderStands: true,
      ranAt: { model: 'claude-sonnet-5-5', effort: 'low' },
    })
  })
})

describe('launchReopen', () => {
  const PLAN: ReopenPlan = {
    state: 'planned',
    sessionId: ID,
    name: 'reviewer-parser',
    closed: 'stopped',
    folder: '/work/repo',
    args: ['--bg', '--resume', ID, '--', 'Go on'],
    clientId: 'd78bd4ad',
  }

  /** A client that prints `launch` and drops a session once `rm` names it. */
  function client(launch: string, removes = true) {
    const ran: string[] = []
    const listed = new Set([COPY])
    const effects: ReopenEffects = {
      run: async (args, cwd) => {
        ran.push([...args, ...(cwd ? [`in ${cwd}`] : [])].join(' '))
        if (args[0] === 'rm' && removes) listed.delete(args[1] ?? '')
        const rows = [...listed].map((id) => ({ id, sessionId: `${id}-full` }))
        const stdout = args[0] === 'agents' ? JSON.stringify(rows) : launch
        return { exitCode: 0, stdout, output: stdout }
      },
      pause: async () => {},
    }
    return { effects, ran }
  }

  it('should report the session that came back under its own id', async () => {
    const { effects, ran } = client('backgrounded · d78bd4ad')

    expect(await launchReopen(PLAN, effects)).toEqual({ state: 'reopened' })
    expect(ran).toEqual([`--bg --resume ${ID} -- Go on in /work/repo`])
  })

  it('should close a copy by its own id and never the one asked for', async () => {
    const { effects, ran } = client(
      `note: background session d78bd4ad keeps its own saved options, so the flags you passed started a copy as ${COPY}.\nbackgrounded · ${COPY}`,
    )

    const result = await launchReopen(PLAN, effects)

    expect(result).toMatchObject({
      state: 'failed',
      reason: 'copy-started',
      copy: { id: COPY, closed: true },
    })
    expect(ran.slice(1, 3)).toEqual([`stop ${COPY}`, `rm ${COPY}`])
  })

  it('should say so when the copy is still listed', async () => {
    const { effects } = client(`backgrounded · ${COPY}`, false)

    expect(await launchReopen(PLAN, effects)).toMatchObject({
      reason: 'copy-started',
      copy: { closed: false },
    })
  })

  it.each([
    'error: not logged in',
    `No conversation found with session ID: ${ID}`,
    'in use by deadbeef',
  ])('should fail and close nothing when claude prints %j', async (printed) => {
    const { effects, ran } = client(printed)

    expect(await launchReopen(PLAN, effects)).toMatchObject({
      state: 'failed',
      reason: 'launch-failed',
      message: expect.stringContaining(printed),
    })
    expect(ran).toHaveLength(1)
  })
})
