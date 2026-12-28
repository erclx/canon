import { describe, expect, it } from 'vitest'
import { type ChecksGate, lift, type LiftApi } from '@/pr/lift'
import {
  CODE_CLOSED,
  HEAD,
  makeApi,
  MOVED,
  CODE_OPEN,
  PENDING,
  PASSING,
} from '@/pr/fixtures/lift-api'

const STUCK_RUN = { id: 43095326656, workflow: 'Verify', queuedSeconds: 900 }
const STALLED: ChecksGate = {
  state: 'pending',
  isConflicted: false,
  stalled: [STUCK_RUN],
}

describe('lift', () => {
  describe('CI wait', () => {
    it('should wait on a pending run and lift once it passes', async () => {
      const { api, calls } = makeApi({ checks: [PENDING, PENDING, PASSING] })

      const record = await lift(api, {
        isCheck: false,
        waitSeconds: 600,
        pollMs: 30_000,
      })

      expect(record.reason).toBe('lifted')
      expect(calls.sleeps).toEqual([30_000, 45_000])
    })

    it('should refuse ci-timeout when the run is still pending at the deadline', async () => {
      const { api, calls } = makeApi({ checks: [PENDING] })

      const record = await lift(api, {
        isCheck: false,
        waitSeconds: 60,
        pollMs: 30_000,
      })

      expect(record.reason).toBe('ci-timeout')
      expect(calls.marks).toEqual([])
    })

    it('should stop waiting at once on a conflicted branch', async () => {
      const { api, calls } = makeApi({
        checks: [{ state: 'pending', isConflicted: true }],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('ci-conflicted')
      expect(calls.sleeps).toEqual([])
    })

    it('should stop waiting at once on a stalled run and name it', async () => {
      const { api, calls } = makeApi({ checks: [STALLED] })

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('ci-stalled')
      expect(record.stalled).toEqual([STUCK_RUN])
      expect(calls.sleeps).toEqual([])
    })

    it('should refuse ci-failing without waiting', async () => {
      const { api, calls } = makeApi({
        checks: [{ state: 'failing', isConflicted: false }],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('ci-failing')
      expect(calls.sleeps).toEqual([])
    })

    it('should refuse an open review before it reads the check runs', async () => {
      const { api, calls } = makeApi({
        reviews: [CODE_OPEN],
        checks: [PENDING],
      })

      await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(calls.checks).toBe(0)
    })

    it('should refuse head-moved when a push lands during the wait', async () => {
      const harness = makeApi({ checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readTip: async () => {
          reads += 1
          return reads === 1 ? HEAD : MOVED
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('head-moved')
      expect(harness.calls.marks).toEqual([])
    })

    it('should refuse head-moved when another session readied it and a push landed', async () => {
      const harness = makeApi({ checks: [PENDING, PASSING] })
      let pulls = 0
      let tips = 0
      const api: LiftApi = {
        ...harness.api,
        readPull: async () => {
          pulls += 1
          const pull = await harness.api.readPull()
          return pull && { ...pull, isDraft: pulls === 1 }
        },
        readTip: async () => {
          tips += 1
          return tips === 1 ? HEAD : MOVED
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record).toMatchObject({
        reason: 'head-moved',
        head: MOVED,
        isReady: true,
      })
    })

    it('should re-read the standing and refuse one that went stale during the wait', async () => {
      const harness = makeApi({ checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readStanding: async () => {
          reads += 1
          return reads === 1 ? 'fresh' : 'stale'
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('standing-stale')
      expect(harness.calls.marks).toEqual([])
    })

    it('should re-read the reviews and refuse one that opened during the wait', async () => {
      const harness = makeApi({ checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readReviews: async () => {
          reads += 1
          return reads === 1 ? [CODE_CLOSED] : [CODE_CLOSED, CODE_OPEN]
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('review-open')
      expect(harness.calls.marks).toEqual([])
    })
  })

  describe('mutation', () => {
    it('should refuse gh-failed on a blocked mutation rather than reporting a lift', async () => {
      const { api } = makeApi({ isMarked: false })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'gh-failed', isLifted: false })
    })
  })

  describe('--check', () => {
    it('should report every gate and call no mutation when all pass', async () => {
      const { api, calls } = makeApi()

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record.reason).toBe('clear')
      expect(record.gates.map((gate) => gate.gate)).toEqual([
        'review',
        'ui',
        'evidence',
        'measurement',
        'standing',
        'ci',
      ])
      expect(calls.marks).toEqual([])
    })

    it('should read a pending run once rather than wait on it', async () => {
      const { api, calls } = makeApi({ checks: [PENDING] })

      const record = await lift(api, { isCheck: true, waitSeconds: 600 })

      expect(record.reason).toBe('ci-pending')
      expect(calls.sleeps).toEqual([])
    })

    it('should report a stalled run as ci-stalled with its id', async () => {
      const { api } = makeApi({ checks: [STALLED] })

      const record = await lift(api, { isCheck: true, waitSeconds: 600 })

      expect(record.reason).toBe('ci-stalled')
      expect(record.stalled).toEqual([STUCK_RUN])
    })

    it('should keep ci-pending when the reading names no stalled run', async () => {
      const { api } = makeApi({ checks: [{ ...PENDING, stalled: [] }] })

      const record = await lift(api, { isCheck: true, waitSeconds: 600 })

      expect(record.reason).toBe('ci-pending')
      expect(record.stalled).toBeUndefined()
    })

    it('should keep every failing gate in the record, not the first alone', async () => {
      const { api } = makeApi({
        reviews: [CODE_OPEN],
        evidence: { isSettled: false },
        standing: 'stale',
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(
        record.gates.filter((gate) => !gate.isOk).map((gate) => gate.reason),
      ).toEqual(['review-open', 'evidence-owed', 'standing-stale'])
    })
  })
})
