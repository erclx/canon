import { describe, expect, it } from 'vitest'
import {
  type CheckJob,
  type ChecksWaitApi,
  type JobsReading,
  sortJobs,
  waitForJobs,
} from '@/pr/checks-wait'

const done = (name: string): CheckJob => ({ name, isDone: true })
const going = (name: string): CheckJob => ({ name, isDone: false })

const LINUX = '🐧 Linux Unit Tests'
const MAC = '🍎 macOS Unit Tests'

/** Serves one reading per poll, the last repeating, on a clock only a sleep moves. */
function fakeApi(...readings: (Partial<JobsReading> | undefined)[]) {
  let clock = 0
  let reads = 0
  const api: ChecksWaitApi<JobsReading> = {
    read: async () => {
      const reading = readings[Math.min(reads++, readings.length - 1)]
      return reading === undefined
        ? undefined
        : { jobs: [], isPartial: false, isConflicted: false, ...reading }
    },
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock,
  }
  return { api, reads: () => reads }
}

const wait = (
  api: ChecksWaitApi<JobsReading>,
  skip: readonly string[] = [],
  waitSeconds = 1200,
) => waitForJobs(api, { waitSeconds, skip })

describe('waitForJobs', () => {
  it('should hold until the last job is done', async () => {
    const { api } = fakeApi(
      { jobs: [done('static'), going(LINUX)] },
      { jobs: [done('static'), going(LINUX)] },
      { jobs: [done('static'), done(LINUX)] },
    )

    const ending = await wait(api)

    expect(ending).toMatchObject({
      reason: 'finished',
      jobs: { unfinished: [] },
    })
    expect(ending.waitedSeconds).toBeGreaterThanOrEqual(75)
  })

  it('should end with a skipped job still going and name it', async () => {
    const { api } = fakeApi({ jobs: [done(LINUX), going(MAC)] })

    expect(await wait(api, ['macos'])).toMatchObject({
      reason: 'finished',
      jobs: { skipped: [MAC], unfinished: [], unmatchedSkips: [] },
    })
  })

  it('should keep waiting for a skip that matches no job, and report it', async () => {
    const { api } = fakeApi({ jobs: [done(LINUX), going(MAC)] })

    expect(await wait(api, ['macso'], 60)).toMatchObject({
      reason: 'timeout',
      jobs: { skipped: [], unfinished: [MAC], unmatchedSkips: ['macso'] },
    })
  })

  it.each([
    ['no job has started', {}],
    ['only a skipped job is listed', { jobs: [done(MAC)] }],
    [
      'the listing is cut short',
      { jobs: [done('static'), done(LINUX)], isPartial: true },
    ],
  ])('should not read as finished while %s', async (_name, first) => {
    const { api } = fakeApi(first, { jobs: [done(LINUX), going('late')] })

    expect(await wait(api, ['macos'], 120)).toMatchObject({
      reason: 'timeout',
      jobs: { unfinished: ['late'] },
    })
  })

  it('should not finish in the gap before a later job is created', async () => {
    const { api } = fakeApi(
      { jobs: [done('changes')] },
      { jobs: [done('changes'), going('e2e')] },
      { jobs: [done('changes'), done('e2e')] },
    )

    expect(await wait(api)).toMatchObject({
      reason: 'finished',
      reading: { jobs: [done('changes'), done('e2e')] },
    })
  })

  it('should stop at the deadline and name each job still going', async () => {
    const { api } = fakeApi({
      jobs: [going('e2e'), done('static'), going(LINUX)],
    })

    expect(await wait(api, [], 90)).toMatchObject({
      reason: 'timeout',
      waitedSeconds: 90,
      jobs: { unfinished: ['e2e', LINUX] },
    })
  })

  it('should stop at once on a branch that conflicts with its base', async () => {
    const { api, reads } = fakeApi({ isConflicted: true })

    expect(await wait(api)).toMatchObject({
      reason: 'conflicted',
      waitedSeconds: 0,
    })
    expect(reads()).toBe(1)
  })

  it('should refuse on a read that failed', async () => {
    const { api } = fakeApi({ jobs: [going(LINUX)] }, undefined)

    expect(await wait(api)).toMatchObject({ kind: 'refused' })
  })
})

describe('sortJobs', () => {
  it('should name two jobs sharing a name once', () => {
    expect(sortJobs([going('check'), going('check')], []).unfinished).toEqual([
      'check',
    ])
  })
})
