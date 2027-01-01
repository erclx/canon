import { describe, expect, it } from 'vitest'
import type { GateResult } from '@/pr/lift'
import type { RestCommit } from '@/pr/rest'
import {
  type LiftAnswer,
  type MergeAnswer,
  mergeWhenReady,
  type WaveApi,
  type WavePull,
  type WavePullRead,
  type WaveRow,
} from '@/pr/wave/when-ready'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const START = Date.parse('2026-12-28T10:00:00Z')

const READY: LiftAnswer = { reason: 'already-ready', head: 'h1' }

const BOT_COMMIT: RestCommit = {
  author: { login: 'dependabot[bot]' },
  committer: { login: 'web-flow' },
  parents: [{}],
}
const SESSION_COMMIT: RestCommit = {
  author: { login: 'erclx' },
  parents: [{}],
}

interface World {
  /** What each name reads as, given the clock in minutes since the start. */
  pulls: Record<string, (minute: number) => WavePullRead>
  /** What each number's lift reads, given the same clock. */
  lifts?: Record<number, (minute: number) => LiftAnswer | undefined>
  /** What a Dependabot branch's commits read as, the bot's own one when absent. */
  commits?: (minute: number) => readonly RestCommit[] | undefined
  /** What each merge call answers, by the count of calls before it. */
  merge?: (number: number, calls: number) => MergeAnswer | undefined
}

interface Run {
  api: WaveApi
  merges: number[]
  reports: WaveRow[]
  /** Each merged number the board was settled for, with the merges sent before it. */
  settled: { number: number; mergesBefore: number }[]
  minutes: () => number
}

function open(number: number, extra: Partial<WavePull> = {}): WavePullRead {
  return {
    kind: 'read',
    pull: { number, title: `feat: ${number}`, state: 'open', ...extra },
  }
}

function merged(number: number, mergedAt = '2026-12-01T00:00:00Z') {
  return open(number, { state: 'merged', mergedAt, sha: `sha${number}` })
}

/** A clock that moves only when the loop sleeps, and pulls that read merged once a merge lands. */
function start(world: World): Run {
  let now = START
  const minutes = () => (now - START) / MINUTE
  const merges: number[] = []
  const landed = new Set<number>()
  const reports: WaveRow[] = []
  const settled: Run['settled'] = []
  const api: WaveApi = {
    readPull: async (name) => {
      const read = world.pulls[name]?.(minutes()) ?? { kind: 'absent' }
      return read.kind === 'read' && landed.has(read.pull.number)
        ? merged(read.pull.number)
        : read
    },
    readLift: async (number) =>
      world.lifts?.[number] === undefined
        ? READY
        : world.lifts[number](minutes()),
    readCommits: async () =>
      world.commits === undefined ? [BOT_COMMIT] : world.commits(minutes()),
    merge: async (number) => {
      const answer = world.merge
        ? world.merge(number, merges.length)
        : { reason: 'merged', sha: `sha${number}` }
      merges.push(number)
      if (answer?.reason === 'merged') landed.add(number)
      return answer
    },
    report: (row) => {
      reports.push(row)
    },
    settleBoard: async (number) => {
      settled.push({ number, mergesBefore: merges.length })
    },
    readQuotaShare: async () => 1,
    sleep: async (ms) => {
      now += ms
    },
    now: () => now,
  }
  return { api, merges, reports, settled, minutes }
}

const wave = (run: Run, names: string[], wait = 4 * HOUR) =>
  mergeWhenReady(run.api, names, START + wait)

describe('mergeWhenReady merging', () => {
  it('should merge every row ready at once in the order named', async () => {
    const run = start({ pulls: { '2': () => open(2), '1': () => open(1) } })

    const result = await wave(run, ['2', '1'])

    expect(result.reason).toBe('merged')
    expect(run.merges).toEqual([2, 1])
    expect(run.minutes()).toBe(0)
  })

  it('should merge a later row first when the earlier one still waits', async () => {
    const run = start({
      pulls: { '1': () => open(1), '2': () => open(2) },
      lifts: {
        1: (minute) => (minute < 20 ? { reason: 'review-open' } : READY),
      },
    })

    expect((await wave(run, ['1', '2'])).reason).toBe('merged')
    expect(run.merges).toEqual([2, 1])
  })

  it('should wait for a branch with no pull request yet', async () => {
    const run = start({
      pulls: {
        'feat/x': (minute) => (minute < 30 ? { kind: 'absent' } : open(5)),
      },
    })

    expect((await wave(run, ['feat/x'])).rows).toMatchObject([
      { name: 'feat/x', number: 5, state: 'merged', sha: 'sha5' },
    ])
  })

  it('should name the checks still going that the merge did not wait for', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: { 1: () => ({ ...READY, running: ['macOS'] }) },
    })

    expect((await wave(run, ['1'])).rows).toMatchObject([
      { state: 'merged', running: ['macOS'] },
    ])
  })

  it('should make one row of a number and a branch naming one pull request', async () => {
    const run = start({
      pulls: { '1': () => open(1), 'feat/x': () => open(1) },
    })

    const { rows } = await wave(run, ['1', 'feat/x'])

    expect(rows.map((row) => row.name)).toEqual(['1'])
    expect(run.merges).toEqual([1])
  })
})

describe('mergeWhenReady over merged rows', () => {
  it('should skip a merged row and report it first with its number and date', async () => {
    const run = start({
      pulls: { '1': () => open(1), 'feat/old': () => merged(9) },
    })

    const result = await wave(run, ['1', 'feat/old'])

    expect(run.reports[0]).toMatchObject({
      name: 'feat/old',
      number: 9,
      state: 'already-merged',
      mergedAt: '2026-12-01T00:00:00Z',
    })
    expect(run.merges).toEqual([1])
    expect(result.reason).toBe('merged')
  })

  it('should merge nothing on a second run once every row merged', async () => {
    const run = start({ pulls: { '1': () => merged(1), '2': () => merged(2) } })

    expect((await wave(run, ['1', '2'])).reason).toBe('merged')
    expect(run.merges).toEqual([])
  })

  it('should merge nothing when a number names no pull request', async () => {
    const run = start({ pulls: { '1': () => open(1) } })

    const result = await wave(run, ['1', '404'])

    expect(result.reason).toBe('no-pull')
    expect(run.merges).toEqual([])
  })
})

describe('mergeWhenReady over the board', () => {
  it('should settle the board for a row that merged already, before it merges another', async () => {
    const run = start({ pulls: { '1': () => open(1), '9': () => merged(9) } })

    await wave(run, ['1', '9'])

    expect(run.settled).toEqual([{ number: 9, mergesBefore: 0 }])
  })

  it('should leave the board alone when it refuses the list it was given', async () => {
    const run = start({ pulls: { '9': () => merged(9) } })

    await wave(run, ['9', '404'])

    expect(run.settled).toEqual([])
  })
})

describe('mergeWhenReady over a held row', () => {
  it('should merge the others and leave the held one, reading no lift for it', async () => {
    const lifted: number[] = []
    const run = start({
      pulls: { '1': () => open(1, { isHeld: true }), '2': () => open(2) },
      lifts: {
        1: () => {
          lifted.push(1)
          return READY
        },
      },
    })

    const result = await wave(run, ['1', '2'])

    expect(run.merges).toEqual([2])
    expect(result).toMatchObject({
      reason: 'timeout',
      rows: [
        { number: 1, state: 'left', reason: 'held', needsSomeone: false },
        { number: 2, state: 'merged' },
      ],
    })
    expect(lifted).toEqual([])
  })

  it('should hold a row placed on hold once the run is going', async () => {
    const run = start({
      pulls: {
        '1': (minute) => open(1, minute < 5 ? {} : { isHeld: true }),
      },
      lifts: {
        1: (minute) => (minute < 10 ? { reason: 'review-open' } : READY),
      },
    })

    expect((await wave(run, ['1'])).rows).toMatchObject([
      { state: 'left', reason: 'held' },
    ])
    expect(run.merges).toEqual([])
  })

  it('should merge the row once the hold comes off', async () => {
    const run = start({
      pulls: { '1': (minute) => open(1, { isHeld: minute < 30 }) },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
    expect(run.merges).toEqual([1])
  })

  it('should keep waiting when the merge itself finds the hold', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      merge: () => ({ reason: 'held' }),
    })

    expect(await wave(run, ['1'], HOUR)).toMatchObject({
      reason: 'timeout',
      rows: [{ state: 'left', reason: 'held', needsSomeone: false }],
    })
  })

  it('should wait on a held release the same way', async () => {
    const run = start({
      pulls: { '5': () => open(5, { bot: 'release-please', isHeld: true }) },
    })

    expect((await wave(run, ['5'], HOUR)).rows).toMatchObject([
      { reason: 'held' },
    ])
    expect(run.merges).toEqual([])
  })
})

describe('mergeWhenReady waiting', () => {
  it.each([
    'review-missing',
    'review-open',
    'ui-open',
    'ci-pending',
    'full-run-pending',
  ])('should hold %s until the limit and then name the row', async (reason) => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: { 1: () => ({ reason, head: 'h1' }) },
    })

    const result = await wave(run, ['1'])

    expect(result).toMatchObject({
      reason: 'timeout',
      rows: [{ number: 1, state: 'left', reason, needsSomeone: false }],
    })
    expect(run.minutes()).toBe(240)
  })

  it('should end at a shorter limit when one is named', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: { 1: () => ({ reason: 'review-open' }) },
    })

    expect((await wave(run, ['1'], 5 * MINUTE)).reason).toBe('timeout')
    expect(run.minutes()).toBe(5)
  })

  it('should hold through a read that answers nothing', async () => {
    const run = start({
      pulls: { '1': (minute) => (minute < 30 ? { kind: 'unread' } : open(1)) },
      lifts: { 1: (minute) => (minute < 60 ? undefined : READY) },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
    expect(run.merges).toEqual([1])
  })
})

describe('mergeWhenReady ending on a row that needs someone', () => {
  it.each([
    ['ci-failing', 'ci-failing'],
    ['ci-not-started', 'ci-not-started'],
    ['full-run-missing', 'full-run-missing'],
    ['full-run-failing', 'full-run-failing'],
    ['full-run-misconfigured', 'full-run-misconfigured'],
    ['standing-stale', 'standing-stale'],
    ['standing-conflict', 'standing-conflict'],
    ['clear', 'not-marked-ready'],
    ['a-reason-from-later', 'a-reason-from-later'],
  ])('should stop on %s after 10 minutes', async (lifted, reason) => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: { 1: () => ({ reason: lifted, head: 'h1' }) },
    })

    const result = await wave(run, ['1'])

    expect(result).toMatchObject({
      reason: 'needs-someone',
      rows: [{ reason, needsSomeone: true }],
    })
    expect(run.minutes()).toBeGreaterThanOrEqual(10)
    expect(run.minutes()).toBeLessThan(13)
    expect(run.merges).toEqual([])
  })

  it('should carry each failing check with how it ended', async () => {
    const failed = [{ name: 'tests', conclusion: 'cancelled' }]
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: {
        1: () => ({
          reason: 'ci-failing',
          gates: [{ gate: 'ci', isOk: false, reason: 'ci-failing', failed }],
        }),
      },
    })

    expect((await wave(run, ['1'])).rows).toMatchObject([{ failed }])
  })

  it('should start the time over once a push fixes the row', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: {
        1: (minute) =>
          minute < 8
            ? { reason: 'standing-stale', head: 'h1' }
            : minute < 25
              ? { reason: 'ci-pending', head: 'h2' }
              : minute < 33
                ? { reason: 'ci-failing', head: 'h2' }
                : READY,
      },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
  })

  it('should still merge a row that clears inside the time another is given', async () => {
    const run = start({
      pulls: { '1': () => open(1), '2': () => open(2) },
      lifts: {
        1: () => ({ reason: 'ci-failing', head: 'h1' }),
        2: (minute) => (minute < 6 ? { reason: 'ci-pending' } : READY),
      },
    })

    const result = await wave(run, ['1', '2'])

    expect(result).toMatchObject({
      reason: 'needs-someone',
      rows: [
        { number: 1, state: 'left' },
        { number: 2, state: 'merged' },
      ],
    })
    expect(run.merges).toEqual([2])
  })

  it('should stop when the merge itself refuses, with what it found', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      merge: () => ({ reason: 'page-markup', markup: ['<details>'] }),
    })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'needs-someone',
      rows: [{ reason: 'page-markup', markup: ['<details>'] }],
    })
  })

  it('should stop on a closed pull request', async () => {
    const run = start({ pulls: { '1': () => open(1, { state: 'closed' }) } })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'needs-someone',
      rows: [{ reason: 'pull-closed' }],
    })
  })
})

describe('mergeWhenReady over rows taking a full run in turn', () => {
  const missing: LiftAnswer = { reason: 'full-run-missing', head: 'h1' }
  const pending: LiftAnswer = { reason: 'full-run-pending', head: 'h1' }

  it("should hold a row waiting its turn through the whole of another row's run", async () => {
    const run = start({
      pulls: { '1': () => open(1), '2': () => open(2) },
      lifts: {
        1: (minute) => (minute < 20 ? pending : READY),
        2: (minute) => (minute < 25 ? missing : minute < 45 ? pending : READY),
      },
    })

    expect((await wave(run, ['1', '2'])).reason).toBe('merged')
    expect(run.merges).toEqual([1, 2])
  })

  it('should give the waiting row its 10 minutes once no run is going', async () => {
    const run = start({
      pulls: { '1': () => open(1), '2': () => open(2) },
      lifts: {
        1: (minute) => (minute < 20 ? pending : READY),
        2: () => missing,
      },
    })

    const result = await wave(run, ['1', '2'])

    expect(result).toMatchObject({
      reason: 'needs-someone',
      rows: [
        { number: 1, state: 'merged' },
        { number: 2, reason: 'full-run-missing', needsSomeone: true },
      ],
    })
    expect(run.minutes()).toBeGreaterThanOrEqual(30)
  })

  it("should not hold a failing row for another row's run", async () => {
    const run = start({
      pulls: { '1': () => open(1), '2': () => open(2) },
      lifts: {
        1: () => pending,
        2: () => ({ reason: 'ci-failing', head: 'h1' }),
      },
    })

    expect((await wave(run, ['1', '2'])).reason).toBe('needs-someone')
    expect(run.minutes()).toBeLessThan(13)
  })

  it('should carry the cause of a broken setting on its row', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      lifts: {
        1: () => ({
          reason: 'full-run-misconfigured',
          gates: [
            {
              gate: 'full-run',
              isOk: false,
              reason: 'full-run-misconfigured',
              message: 'no such workflow',
            },
          ],
        }),
      },
    })

    expect((await wave(run, ['1'])).rows).toMatchObject([
      { needsSomeone: true, message: 'no such workflow' },
    ])
  })
})

describe('mergeWhenReady over a merge with no clear answer', () => {
  const TIMED_OUT: MergeAnswer = {
    reason: 'gh-failed',
    failure: { step: 'merge', message: 'No answer came' },
  }

  it.each([
    ['no record', undefined],
    ['a write that timed out', TIMED_OUT],
  ])(
    'should read the pull request and send no second merge after %s',
    async (_name, answer) => {
      let hasLanded = false
      const run = start({
        pulls: { '1': () => (hasLanded ? merged(1) : open(1)) },
        merge: () => {
          hasLanded = true
          return answer
        },
      })

      const result = await wave(run, ['1'])

      expect(result).toMatchObject({
        reason: 'merged',
        rows: [{ state: 'merged', sha: 'sha1' }],
      })
      expect(run.merges).toEqual([1])
    },
  )

  it('should send a second merge only after a fresh read shows it open', async () => {
    const run = start({
      pulls: { '1': () => open(1) },
      merge: (number, calls) =>
        calls === 0 ? TIMED_OUT : { reason: 'merged', sha: `sha${number}` },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
    expect(run.merges).toEqual([1, 1])
    expect(run.minutes()).toBeGreaterThan(0)
  })

  it('should send no second merge while the pull request cannot be read', async () => {
    let hasTried = false
    const run = start({
      pulls: { '1': () => (hasTried ? { kind: 'unread' } : open(1)) },
      merge: () => {
        hasTried = true
        return undefined
      },
    })

    expect((await wave(run, ['1'])).reason).toBe('timeout')
    expect(run.merges).toEqual([1])
  })
})

describe('mergeWhenReady over a bot pull request', () => {
  const gate = (name: GateResult['gate'], reason?: GateResult['reason']) =>
    reason === undefined
      ? { gate: name, isOk: true }
      : { gate: name, isOk: false, reason }

  it('should merge one on its standing and checks, since nobody reviews it', async () => {
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      lifts: {
        1: () => ({
          reason: 'review-missing',
          gates: [
            gate('review', 'review-missing'),
            gate('standing'),
            gate('ci'),
          ],
        }),
      },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
  })

  it('should wait on its pending checks', async () => {
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      lifts: {
        1: () => ({
          reason: 'review-missing',
          gates: [
            gate('review', 'review-missing'),
            gate('standing'),
            gate('ci', 'ci-pending'),
          ],
        }),
      },
    })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'timeout',
      rows: [{ reason: 'ci-pending' }],
    })
  })

  it('should hold one on a full run nobody started, with the command that starts it', async () => {
    const next = 'gh workflow run verify.yml --ref dependabot/bun/zod-4'
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      lifts: {
        1: () => ({
          reason: 'review-missing',
          gates: [
            gate('review', 'review-missing'),
            gate('standing'),
            gate('ci'),
            { ...gate('full-run', 'full-run-missing'), next },
          ],
        }),
      },
    })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'needs-someone',
      rows: [{ reason: 'full-run-missing', next }],
    })
    expect(run.merges).toEqual([])
  })

  it('should merge nothing when the lift stopped before reading its checks', async () => {
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      lifts: {
        1: () => ({ reason: 'gh-failed', gates: [gate('standing')] }),
      },
    })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'timeout',
      rows: [{ reason: 'gh-failed' }],
    })
    expect(run.merges).toEqual([])
  })

  it('should hold one a session committed to until its review closes', async () => {
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      commits: () => [BOT_COMMIT, SESSION_COMMIT],
      lifts: {
        1: (minute) =>
          minute < 30
            ? {
                reason: 'review-missing',
                gates: [
                  gate('review', 'review-missing'),
                  gate('standing'),
                  gate('ci'),
                ],
              }
            : READY,
      },
    })

    expect((await wave(run, ['1'])).reason).toBe('merged')
    expect(run.minutes()).toBeGreaterThanOrEqual(30)
    expect(run.reports[0]).toMatchObject({ reason: 'review-missing' })
  })

  it('should see a commit pushed while the lift was reading', async () => {
    let hasPushed = false
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      commits: () => (hasPushed ? [BOT_COMMIT, SESSION_COMMIT] : [BOT_COMMIT]),
      lifts: {
        1: () => {
          hasPushed = true
          return {
            reason: 'review-missing',
            gates: [gate('standing'), gate('ci')],
          }
        },
      },
    })

    expect((await wave(run, ['1'])).rows).toMatchObject([
      { state: 'left', reason: 'review-missing' },
    ])
    expect(run.merges).toEqual([])
  })

  it('should hold one whose commits cannot be read, though its checks pass', async () => {
    const run = start({
      pulls: { '1': () => open(1, { bot: 'dependabot' }) },
      commits: () => undefined,
      lifts: {
        1: () => ({
          reason: 'review-missing',
          gates: [gate('standing'), gate('ci')],
        }),
      },
    })

    expect(await wave(run, ['1'])).toMatchObject({
      reason: 'timeout',
      rows: [{ number: 1, reason: 'unread' }],
    })
    expect(run.merges).toEqual([])
  })

  it('should merge nothing when a release is named beside other rows', async () => {
    const run = start({
      pulls: {
        '1': () => open(1),
        '50': () => open(50, { bot: 'release-please' }),
      },
    })

    expect(await wave(run, ['1', '50'])).toMatchObject({
      reason: 'release-named',
      rows: [{ number: 1 }, { number: 50, reason: 'release-named' }],
    })
    expect(run.merges).toEqual([])
  })

  it('should never merge a release that opens on a branch named beside a row', async () => {
    const run = start({
      pulls: {
        '1': () => open(1),
        'release-please--branches--main': (minute) =>
          minute < 5 ? { kind: 'absent' } : open(50, { bot: 'release-please' }),
      },
    })

    expect(
      await wave(run, ['1', 'release-please--branches--main']),
    ).toMatchObject({ reason: 'needs-someone' })
    expect(run.merges).toEqual([1])
  })

  it('should merge a release named alone on its own checks', async () => {
    const run = start({
      pulls: { '50': () => open(50, { bot: 'release-please' }) },
      lifts: {
        50: () => ({
          reason: 'review-missing',
          gates: [gate('standing'), gate('ci')],
        }),
      },
    })

    expect((await wave(run, ['50'])).reason).toBe('merged')
  })
})
