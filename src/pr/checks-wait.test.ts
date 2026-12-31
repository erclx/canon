import { describe, expect, it } from 'vitest'
import {
  type CheckJob,
  type ChecksWaitApi,
  type JobsReading,
  type PriorRun,
  type PriorRuns,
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

const RUN = '100'

/** A job of the one workflow run whose earlier runs were read. */
const inRun = (job: CheckJob): CheckJob => ({ ...job, run: RUN })

/** The earlier runs' answer, served to a wait and counted. */
function withPrior(
  api: ChecksWaitApi<JobsReading>,
  withoutPlaywright: readonly string[],
  awaited: PriorRun['awaited'] = [],
) {
  let priorReads = 0
  const prior: PriorRuns = new Map([
    [RUN, { withoutPlaywright: new Set(withoutPlaywright), awaited }],
  ])
  const readPrior = async () => {
    priorReads++
    return prior
  }
  return { api: { ...api, readPrior }, priorReads: () => priorReads }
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

describe('waitForJobs over earlier runs', () => {
  it('should finish past a running job that ran no Playwright, on two reads that agree', async () => {
    const fake = fakeApi({ jobs: [done('static'), inRun(going(LINUX))] })
    const { api, priorReads } = withPrior(fake.api, [LINUX])

    expect(await wait(api)).toMatchObject({
      reason: 'finished',
      waitedSeconds: 10,
      jobs: { unfinished: [LINUX] },
    })
    expect([fake.reads(), priorReads()]).toEqual([2, 1])
  })

  it('should not count a job finishing between two reads as agreement', async () => {
    const fake = fakeApi(
      { jobs: [inRun(going('build')), inRun(going(LINUX))] },
      { jobs: [inRun(done('build')), inRun(going(LINUX))] },
      { jobs: [inRun(done('build')), inRun(going(LINUX)), going('e2e')] },
    )
    const { api } = withPrior(fake.api, [LINUX, 'build'])

    expect(await wait(api, [], 60)).toMatchObject({
      reason: 'timeout',
      jobs: { unfinished: [LINUX, 'e2e'] },
    })
  })

  it.each([
    ['earlier runs settled nothing about', inRun(going('e2e'))],
    [
      'another workflow runs under a settled name',
      { ...going(LINUX), run: '2' },
    ],
    ['no workflow run reported', going(LINUX)],
  ])('should hold for a job %s', async (_name, job) => {
    const { api } = withPrior(fakeApi({ jobs: [job] }).api, [LINUX])

    expect(await wait(api, [], 60)).toMatchObject({ reason: 'timeout' })
  })

  it('should hold while a Playwright job of an unfinished run is unlisted', async () => {
    const { api } = withPrior(
      fakeApi({ jobs: [inRun(going(LINUX))] }).api,
      [LINUX],
      [['e2e']],
    )

    expect(await wait(api, [], 60)).toMatchObject({ reason: 'timeout' })
  })

  it('should hold while a run with a Playwright job has listed nothing yet', async () => {
    const other = { ...going('unit'), run: '2' }
    const { api } = withPrior(fakeApi({ jobs: [other] }).api, [], [['e2e']])
    const readPrior = async (): Promise<PriorRuns> =>
      new Map([
        ...(await api.readPrior()),
        ['2', { withoutPlaywright: new Set(['unit']), awaited: [] }],
      ])

    expect(await wait({ ...api, readPrior }, [], 60)).toMatchObject({
      reason: 'timeout',
    })
  })

  it('should hold while a run with no earlier success has listed nothing yet', async () => {
    const { api } = withPrior(fakeApi({ jobs: [inRun(going(LINUX))] }).api, [
      LINUX,
    ])
    const readPrior = async (): Promise<PriorRuns> =>
      new Map([
        ...(await api.readPrior()),
        ['2', { withoutPlaywright: new Set(), awaited: [] }],
      ])

    expect(await wait({ ...api, readPrior }, [], 60)).toMatchObject({
      reason: 'timeout',
    })
  })

  it('should finish when a job is listed under another name it can take', async () => {
    const template = 'E2E ${{ matrix.group }}'
    const { api } = withPrior(
      fakeApi({ jobs: [inRun(going(LINUX)), inRun(done(template))] }).api,
      [LINUX],
      [['E2E timed', template]],
    )

    expect(await wait(api)).toMatchObject({ reason: 'finished' })
  })

  it('should finish once the Playwright job is listed and done', async () => {
    const { api } = withPrior(
      fakeApi(
        { jobs: [inRun(going(LINUX))] },
        { jobs: [inRun(going(LINUX)), inRun(going('e2e'))] },
        { jobs: [inRun(going(LINUX)), inRun(done('e2e'))] },
      ).api,
      [LINUX],
      [['e2e']],
    )

    expect(await wait(api)).toMatchObject({
      reason: 'finished',
      reading: { jobs: [{ name: LINUX }, { name: 'e2e', isDone: true }] },
    })
  })

  it('should not read earlier runs when nothing it waits for is going', async () => {
    const fake = fakeApi({ jobs: [done(LINUX), going(MAC)] })
    const { api, priorReads } = withPrior(fake.api, [])

    expect(await wait(api, ['macos'])).toMatchObject({ reason: 'finished' })
    expect(priorReads()).toBe(0)
  })
})

describe('sortJobs', () => {
  it('should name two jobs sharing a name once', () => {
    expect(sortJobs([going('check'), going('check')], []).unfinished).toEqual([
      'check',
    ])
  })
})
