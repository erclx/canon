import { describe, expect, it } from 'vitest'
import { type ChecksGate, lift } from '@/pr/lift'
import { CODE_OPEN, makeApi } from '@/pr/fixtures/lift-api'

// The checks the base does not require never gate, so each case reads only how the record names them.
describe('lift over non-required checks', () => {
  describe('advisory checks', () => {
    const advisoryFailing: ChecksGate = {
      state: 'passing',
      isConflicted: false,
      advisory: ['🍎 macOS Unit Tests'],
    }

    it('should lift past a failing advisory check and name it in the record', async () => {
      const { api, calls } = makeApi({ checks: [advisoryFailing] })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'lifted',
        isOk: true,
        advisory: ['🍎 macOS Unit Tests'],
      })
      expect(calls.marks).toEqual(['PR_node'])
    })

    it('should read clear under --check and name the failing advisory check', async () => {
      const { api } = makeApi({ checks: [advisoryFailing] })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'clear',
        advisory: ['🍎 macOS Unit Tests'],
      })
    })

    // A non-required check still going never gates, so the draft still lifts, and the record names it.
    it('should lift past a non-required check still running and name it in the record', async () => {
      const { api, calls } = makeApi({
        checks: [
          {
            state: 'passing',
            isConflicted: false,
            advisory: [],
            running: ['🍎 macOS Unit Tests'],
          },
        ],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'lifted',
        isOk: true,
        running: ['🍎 macOS Unit Tests'],
      })
      expect(calls.marks).toEqual(['PR_node'])
    })

    it('should read clear under --check and name a non-required check still running', async () => {
      const { api } = makeApi({
        checks: [
          {
            state: 'passing',
            isConflicted: false,
            advisory: [],
            running: ['🍎 macOS Unit Tests'],
          },
        ],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'clear',
        isOk: true,
        running: ['🍎 macOS Unit Tests'],
      })
    })

    it('should carry no running field when nothing outside the required set runs', async () => {
      const { api } = makeApi({
        checks: [
          { state: 'passing', isConflicted: false, advisory: [], running: [] },
        ],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).not.toHaveProperty('running')
    })

    it('should carry no advisory field when none failed', async () => {
      const { api } = makeApi({
        checks: [{ state: 'passing', isConflicted: false, advisory: [] }],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).not.toHaveProperty('advisory')
    })
  })

  describe('ready pull request', () => {
    const ready = { pull: { isDraft: false } }

    it('should carry a failing advisory check on already-ready', async () => {
      const { api } = makeApi({
        ...ready,
        checks: [
          { state: 'passing', isConflicted: false, advisory: ['🍎 macOS'] },
        ],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'already-ready',
        advisory: ['🍎 macOS'],
      })
    })

    it('should name a non-required check still running on already-ready', async () => {
      const { api } = makeApi({
        ...ready,
        checks: [
          {
            state: 'passing',
            isConflicted: false,
            advisory: [],
            running: ['🍎 macOS'],
          },
        ],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'already-ready',
        isOk: true,
        running: ['🍎 macOS'],
      })
    })
  })
})

// The record names which gating check failed, so a reader need not find it by hand.
describe('lift naming the failing checks', () => {
  const STATIC_URL = 'https://github.com/o/r/actions/runs/1/job/11'
  const MAC_URL = 'https://github.com/o/r/actions/runs/1/job/12'

  it('should carry each failing check on the ci gate of a ci-failing refusal', async () => {
    const failed = [
      { name: '🛡️ Static Checks', conclusion: 'failure', url: STATIC_URL },
    ]
    const { api } = makeApi({
      checks: [{ state: 'failing', isConflicted: false, failed }],
    })

    const record = await lift(api, { isCheck: false, waitSeconds: 60 })

    expect(record.reason).toBe('ci-failing')
    expect(record.gates.find((gate) => gate.gate === 'ci')).toEqual({
      gate: 'ci',
      isOk: false,
      reason: 'ci-failing',
      failed,
    })
  })

  it('should carry cancelled conclusions on an all-cancelled tip under --check', async () => {
    const failed = [
      { name: '🍎 macOS Unit Tests', conclusion: 'cancelled', url: MAC_URL },
      { name: '🛡️ Static Checks', conclusion: 'cancelled', url: STATIC_URL },
    ]
    const { api } = makeApi({
      checks: [{ state: 'failing', isConflicted: false, failed }],
    })

    const record = await lift(api, { isCheck: true, waitSeconds: 60 })

    expect(record.reason).toBe('ci-failing')
    expect(record.gates.find((gate) => gate.gate === 'ci')?.failed).toEqual(
      failed,
    )
  })

  it('should carry no failed field on a ci gate whose reading named none', async () => {
    const { api } = makeApi({
      checks: [{ state: 'failing', isConflicted: false }],
    })

    const record = await lift(api, { isCheck: false, waitSeconds: 60 })

    expect(record.gates.find((gate) => gate.gate === 'ci')).not.toHaveProperty(
      'failed',
    )
  })
})

describe('lift over checks GitHub never started', () => {
  const failed = [
    {
      name: 'tests',
      conclusion: 'failure',
      message: 'The job was not started because payments have failed.',
    },
  ]
  const notStarted: ChecksGate = {
    state: 'failing',
    isConflicted: false,
    failed,
    isNotStarted: true,
  }

  it.each([true, false])(
    'should refuse ci-not-started and name why with isCheck %s',
    async (isCheck) => {
      const { api, calls } = makeApi({ checks: [notStarted] })

      const record = await lift(api, { isCheck, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'ci-not-started', isOk: false })
      expect(record.gates.find((gate) => gate.gate === 'ci')).toEqual({
        gate: 'ci',
        isOk: false,
        reason: 'ci-not-started',
        failed,
      })
      expect(calls.marks).toEqual([])
    },
  )

  describe('with the flag', () => {
    const flagged = { isCheck: false, waitSeconds: 60, allowsNotStarted: true }

    it('should lift and name the checks it went past', async () => {
      const { api, calls } = makeApi({ checks: [notStarted] })

      const record = await lift(api, flagged)

      expect(record).toMatchObject({
        reason: 'lifted',
        isOk: true,
        notStarted: failed,
      })
      expect(calls.marks).toEqual(['PR_node'])
    })

    it('should read clear under --check and name the checks it went past', async () => {
      const { api } = makeApi({ checks: [notStarted] })

      const record = await lift(api, { ...flagged, isCheck: true })

      expect(record).toMatchObject({ reason: 'clear', notStarted: failed })
    })

    it('should still refuse a check that ran and failed', async () => {
      const { api, calls } = makeApi({
        checks: [{ state: 'failing', isConflicted: false, failed }],
      })

      const record = await lift(api, flagged)

      expect(record.reason).toBe('ci-failing')
      expect(calls.marks).toEqual([])
    })

    it('should still refuse an open review', async () => {
      const { api, calls } = makeApi({
        checks: [notStarted],
        reviews: [CODE_OPEN],
      })

      const record = await lift(api, flagged)

      expect(record.reason).toBe('review-open')
      expect(calls.marks).toEqual([])
    })

    it('should name nothing when the checks pass', async () => {
      const { api } = makeApi()

      const record = await lift(api, flagged)

      expect(record.reason).toBe('lifted')
      expect(record).not.toHaveProperty('notStarted')
    })
  })
})
