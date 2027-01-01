import { describe, expect, it } from 'vitest'
import type { FullRunReading } from '@/pr/full-run'
import { CODE_OPEN, HEAD, makeApi, PENDING } from '@/pr/fixtures/lift-api'
import { lift } from '@/pr/lift'

const RUN = 'https://github.com/acme/widgets/actions/runs/1'
const START = 'gh workflow run verify.yml --ref feat/x'
const MISSING: FullRunReading = { state: 'missing', next: START }
const RUNNING: FullRunReading = { state: 'running', run: RUN }
const FAILED: FullRunReading = { state: 'failed', run: RUN, next: START }
const PASSED: FullRunReading = { state: 'passed', run: RUN, isRerun: false }

const WAIT = { isCheck: false, waitSeconds: 600 }
const CHECK = { isCheck: true, waitSeconds: 0 }

describe('lift over a full run on a draft', () => {
  it('should refuse a missing run with the command that starts it and mark nothing', async () => {
    const { api, calls } = makeApi({ fullRun: [MISSING] })

    const record = await lift(api, WAIT)

    expect(record).toMatchObject({
      reason: 'full-run-missing',
      isOk: false,
      next: START,
    })
    expect(calls.marks).toEqual([])
    expect(calls.sleeps).toEqual([])
  })

  it('should refuse a failed run with its link and the command that starts another', async () => {
    const { api, calls } = makeApi({ fullRun: [FAILED] })

    const record = await lift(api, WAIT)

    expect(record).toMatchObject({ reason: 'full-run-failing', next: START })
    expect(record.gates.at(-1)).toMatchObject({
      gate: 'full-run',
      isOk: false,
      run: RUN,
    })
    expect(calls.marks).toEqual([])
  })

  it('should wait on a running run and lift once it passes', async () => {
    const { api, calls } = makeApi({ fullRun: [RUNNING, RUNNING, PASSED] })

    const record = await lift(api, WAIT)

    expect(record.reason).toBe('lifted')
    expect(calls.sleeps).toHaveLength(2)
    expect(record.waitedSeconds).toBe(75)
  })

  it('should spend one wait across the checks and the run, then name the run as pending', async () => {
    const { api, calls } = makeApi({
      checks: [PENDING, { state: 'passing', isConflicted: false }],
      fullRun: [RUNNING],
    })

    const record = await lift(api, { isCheck: false, waitSeconds: 60 })

    expect(record).toMatchObject({
      reason: 'full-run-pending',
      waitedSeconds: 60,
    })
    expect(record).not.toHaveProperty('next')
    expect(calls.marks).toEqual([])
  })

  it('should name a pass that took a rerun', async () => {
    const { api } = makeApi({ fullRun: [{ ...PASSED, isRerun: true }] })

    expect(await lift(api, WAIT)).toMatchObject({
      reason: 'lifted',
      rerun: RUN,
    })
  })

  it('should name no rerun on a first pass', async () => {
    const { api } = makeApi({ fullRun: [PASSED] })

    expect(await lift(api, WAIT)).not.toHaveProperty('rerun')
  })

  it('should refuse a broken setting at once with its cause', async () => {
    const { api, calls } = makeApi({
      fullRun: [{ state: 'misconfigured', message: 'no such workflow' }],
    })

    const record = await lift(api, WAIT)

    expect(record).toMatchObject({
      reason: 'full-run-misconfigured',
      message: 'no such workflow',
    })
    expect(record).not.toHaveProperty('next')
    expect(calls.sleeps).toEqual([])
    expect(calls.marks).toEqual([])
  })

  it('should refuse gh-failed when the runs could not be read', async () => {
    const { api, calls } = makeApi({ fullRun: [null] })

    expect(await lift(api, WAIT)).toMatchObject({ reason: 'gh-failed' })
    expect(calls.marks).toEqual([])
  })

  it('should read the run for the branch at the tip rather than the lagging object head', async () => {
    const tip = '2222222222222222222222222222222222222222'
    const { api, calls } = makeApi({
      tip,
      reviews: [
        {
          body: `## Review closed\n\n<!-- review-pr: commit=${tip} read-at=2026-10-12T10:00:00Z -->`,
        },
      ],
      fullRun: [PASSED],
    })

    await lift(api, WAIT)

    expect(calls.fullRuns).toEqual([['feat/x', tip]])
    expect(tip).not.toBe(HEAD)
  })
})

describe('lift asking for a full run last', () => {
  it('should name an open review and read no run', async () => {
    const { api, calls } = makeApi({
      reviews: [CODE_OPEN],
      fullRun: [MISSING],
    })

    const record = await lift(api, WAIT)

    expect(record.reason).toBe('review-open')
    expect(calls.fullRuns).toEqual([])
  })

  it('should name an open review first under --check, with no command to run', async () => {
    const { api } = makeApi({ reviews: [CODE_OPEN], fullRun: [MISSING] })

    const record = await lift(api, CHECK)

    expect(record.reason).toBe('review-open')
    expect(record).not.toHaveProperty('next')
    expect(record.gates.at(-1)).toMatchObject({ reason: 'full-run-missing' })
  })

  it('should name a failing check before the run', async () => {
    const { api } = makeApi({
      checks: [{ state: 'failing', isConflicted: false }],
      fullRun: [MISSING],
    })

    expect((await lift(api, CHECK)).reason).toBe('ci-failing')
    expect((await lift(api, WAIT)).reason).toBe('ci-failing')
  })

  it.each<[string, FullRunReading, string]>([
    ['missing', MISSING, 'full-run-missing'],
    ['running', RUNNING, 'full-run-pending'],
    ['failed', FAILED, 'full-run-failing'],
  ])(
    'should name a %s run under --check without waiting',
    async (_name, reading, reason) => {
      const { api, calls } = makeApi({ fullRun: [reading] })

      expect((await lift(api, CHECK)).reason).toBe(reason)
      expect(calls.sleeps).toEqual([])
    },
  )
})

describe('lift where no full run is owed', () => {
  it('should carry no full-run gate when the project names none', async () => {
    const { api } = makeApi()

    const record = await lift(api, CHECK)

    expect(record.reason).toBe('clear')
    expect(record.gates.map((gate) => gate.gate)).not.toContain('full-run')
  })

  it('should read no run for a release pull request', async () => {
    const { api, calls } = makeApi({
      pull: { isBot: true, isRelease: true },
      fullRun: [MISSING],
    })

    expect((await lift(api, WAIT)).reason).toBe('lifted')
    expect(calls.fullRuns).toEqual([])
  })

  it('should hold a Dependabot pull request', async () => {
    const { api } = makeApi({ pull: { isBot: true }, fullRun: [MISSING] })

    expect((await lift(api, WAIT)).reason).toBe('full-run-missing')
  })
})

describe('lift over a full run on a ready pull request', () => {
  it.each<[string, { isCheck: boolean; waitSeconds: number }]>([
    ['a lift', WAIT],
    ['--check', CHECK],
  ])(
    'should refuse a missing run under %s and leave the mark on',
    async (_name, opts) => {
      const { api, calls } = makeApi({
        pull: { isDraft: false },
        fullRun: [MISSING],
      })

      expect(await lift(api, opts)).toMatchObject({
        reason: 'full-run-missing',
        isOk: false,
        isReady: true,
        next: START,
      })
      expect(calls.drafts).toEqual([])
    },
  )

  it('should read already-ready once the run passed', async () => {
    const { api } = makeApi({ pull: { isDraft: false }, fullRun: [PASSED] })

    expect(await lift(api, CHECK)).toMatchObject({
      reason: 'already-ready',
      isOk: true,
    })
  })
})
