import { describe, expect, it } from 'vitest'
import { lift, type LiftApi } from '@/pr/lift'
import {
  CODE_CLOSED,
  HEAD,
  makeApi,
  READ_AT,
  MOVED,
  REEL_AT_HEAD,
  REEL_AT_MOVED,
  CODE_OPEN,
  UI_CLOSED_AT_MOVED,
  CODE_CLOSED_EDITED,
  PENDING,
  PASSING,
} from '@/pr/fixtures/lift-api'
import type { ReviewRow } from '@/pr/review-scope'

const CODE_CLOSED_AT_MOVED: ReviewRow = {
  body: `## Review closed\n\nclean\n<!-- review-pr: commit=${MOVED} read-at=${READ_AT} -->`,
}

describe('lift', () => {
  it('should lift and report lifted when every gate passes', async () => {
    const { api, calls } = makeApi()

    const record = await lift(api, { isCheck: false, waitSeconds: 60 })

    expect(record.reason).toBe('lifted')
    expect(calls.marks).toEqual(['PR_node'])
  })

  describe('ready pull request', () => {
    const ready = { pull: { isDraft: false } }

    it('should stay ready and call no mutation when every gate clears', async () => {
      const { api, calls } = makeApi(ready)

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'already-ready', isOk: true })
      expect(calls.marks).toEqual([])
      expect(calls.drafts).toEqual([])
    })

    it.each([
      ['review-open', { reviews: [CODE_OPEN] }],
      ['review-missing', { reviews: [] }],
      ['evidence-owed', { evidence: { isSettled: false } }],
      ['painted-uncaptured', { evidence: { uncaptured: ['src/App.tsx'] } }],
      [
        'ui-missing',
        { evidence: { hasDrivableBox: true }, reviews: [CODE_CLOSED] },
      ],
    ] as const)('should return to draft naming %s', async (failed, fixture) => {
      const { api, calls } = makeApi({ ...ready, ...fixture })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'redrafted',
        isOk: false,
        failed,
      })
      expect(calls.drafts).toEqual(['PR_node'])
    })

    it('should return to draft on a painted push after a UI close', async () => {
      const { api, calls } = makeApi({
        ...ready,
        evidence: { hasDrivableBox: true },
        reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
        changed: { isAncestor: true, paths: ['src/App.tsx'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'redrafted',
        failed: 'ui-behind',
        paintedPaths: ['src/App.tsx'],
      })
      expect(calls.drafts).toEqual(['PR_node'])
    })

    it('should stay ready on a test-only push after a UI close', async () => {
      const { api, calls } = makeApi({
        ...ready,
        evidence: { hasDrivableBox: true, reels: REEL_AT_MOVED },
        reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
        changed: { isAncestor: true, paths: ['src/App.test.tsx'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'already-ready',
        carriedFrom: MOVED,
      })
      expect(calls.drafts).toEqual([])
    })

    const failingRun = {
      checks: [{ state: 'failing', isConflicted: false }],
    } as const
    it.each([
      ['standing-stale', false, { standing: 'stale' }],
      ['standing-stale', true, { standing: 'stale' }],
      ['ci-failing', false, failingRun],
      ['ci-failing', true, failingRun],
    ] as const)(
      'should refuse %s with isCheck %s and leave the ready mark in place',
      async (reason, isCheck, fixture) => {
        const { api, calls } = makeApi({ ...ready, ...fixture })

        const record = await lift(api, { isCheck, waitSeconds: 60 })

        expect(record).toMatchObject({ reason, isOk: false, isReady: true })
        expect(calls.drafts).toEqual([])
      },
    )

    it('should refuse a stale standing before it reads the check runs', async () => {
      const { api, calls } = makeApi({
        ...ready,
        standing: 'stale',
        checks: [PENDING],
      })

      await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(calls.checks).toBe(0)
      expect(calls.sleeps).toEqual([])
    })

    it('should report ci-pending under --check without waiting or writing', async () => {
      const { api, calls } = makeApi({ ...ready, checks: [PENDING] })

      const record = await lift(api, { isCheck: true, waitSeconds: 600 })

      expect(record).toMatchObject({
        reason: 'ci-pending',
        isOk: false,
        isReady: true,
      })
      expect(calls.sleeps).toEqual([])
      expect(calls.drafts).toEqual([])
    })

    it('should wait on a pending run and report already-ready once it passes', async () => {
      const { api, calls } = makeApi({
        ...ready,
        checks: [PENDING, PASSING],
      })

      const record = await lift(api, {
        isCheck: false,
        waitSeconds: 600,
        pollMs: 30_000,
      })

      expect(record).toMatchObject({
        reason: 'already-ready',
        isOk: true,
        isReady: true,
        waitedSeconds: 30,
      })
      expect(calls.marks).toEqual([])
    })

    it('should refuse ci-timeout on a run still pending at the deadline', async () => {
      const { api, calls } = makeApi({ ...ready, checks: [PENDING] })

      const record = await lift(api, {
        isCheck: false,
        waitSeconds: 60,
        pollMs: 30_000,
      })

      expect(record).toMatchObject({ reason: 'ci-timeout', isReady: true })
      expect(calls.drafts).toEqual([])
    })

    it('should refuse head-moved when a push lands during the wait', async () => {
      const harness = makeApi({ ...ready, checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readTip: async () => {
          reads += 1
          return reads === 1 ? HEAD : MOVED
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record).toMatchObject({ reason: 'head-moved', head: MOVED })
    })

    it('should refuse a review reopened during the wait and stay ready', async () => {
      const harness = makeApi({ ...ready, checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readReviews: async () => {
          reads += 1
          return reads === 1 ? [CODE_CLOSED] : [CODE_CLOSED, CODE_OPEN]
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record).toMatchObject({ reason: 'review-open', isReady: true })
      expect(harness.calls.drafts).toEqual([])
    })

    it('should refuse a standing that went stale during the wait', async () => {
      const harness = makeApi({ ...ready, checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readStanding: async () => {
          reads += 1
          return reads === 1 ? 'fresh' : 'stale'
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record).toMatchObject({ reason: 'standing-stale', isReady: true })
    })

    it('should refuse ready-withdrawn and mark nothing when drafted during the wait', async () => {
      const harness = makeApi({ ...ready, checks: [PENDING, PASSING] })
      let reads = 0
      const api: LiftApi = {
        ...harness.api,
        readPull: async () => {
          reads += 1
          const pull = await harness.api.readPull()
          return pull && { ...pull, isDraft: reads > 1 }
        },
      }

      const record = await lift(api, { isCheck: false, waitSeconds: 600 })

      expect(record.reason).toBe('ready-withdrawn')
      expect(record).not.toHaveProperty('isReady')
      expect(harness.calls.marks).toEqual([])
    })

    it('should keep the ci gate beside an open review under --check', async () => {
      const { api } = makeApi({
        ...ready,
        reviews: [CODE_OPEN],
        checks: [PENDING],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record.reason).toBe('review-open')
      expect(record.gates.find((gate) => gate.gate === 'ci')).toMatchObject({
        isOk: false,
        reason: 'ci-pending',
      })
    })

    it('should mark a redrafted record as no longer ready', async () => {
      const { api } = makeApi({ ...ready, reviews: [CODE_OPEN] })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'redrafted', isReady: false })
    })

    it('should refuse gh-failed when the draft mutation does not take', async () => {
      const { api } = makeApi({
        ...ready,
        reviews: [CODE_OPEN],
        isDrafted: false,
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('gh-failed')
    })

    it('should report a failing gate under --check and write nothing', async () => {
      const { api, calls } = makeApi({ ...ready, reviews: [CODE_OPEN] })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'review-open', isOk: false })
      expect(calls.drafts).toEqual([])
    })

    it('should report already-ready under --check when every gate clears', async () => {
      const { api, calls } = makeApi(ready)

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'already-ready', isOk: true })
      expect(calls.drafts).toEqual([])
    })
  })

  it('should refuse a closed pull request', async () => {
    const { api } = makeApi({ pull: { isOpen: false } })

    const record = await lift(api, { isCheck: false, waitSeconds: 60 })

    expect(record.reason).toBe('pull-closed')
  })

  describe('review gate', () => {
    it.each([
      ['review-missing', []],
      ['review-open', [CODE_OPEN]],
      [
        'review-unmarked',
        [{ body: '## Review closed\n\nclean', commit: { oid: HEAD } }],
      ],
      [
        'review-behind',
        [
          {
            body: `## Review closed\n<!-- review-pr: commit=${MOVED} read-at=${READ_AT} -->`,
          },
        ],
      ],
    ] as const)(
      'should refuse %s and call no mutation',
      async (reason, reviews) => {
        const { api, calls } = makeApi({ reviews })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe(reason)
        expect(calls.marks).toEqual([])
      },
    )
  })

  describe('both closes across a rebase', () => {
    const rebasedFrom = {
      evidence: { hasDrivableBox: true, reels: REEL_AT_HEAD },
      reviews: [CODE_CLOSED_AT_MOVED, UI_CLOSED_AT_MOVED],
      changed: { isAncestor: false, paths: [] },
    }

    it('should lift when the branch diff is equal at both commits', async () => {
      const { api, calls } = makeApi({
        ...rebasedFrom,
        rebased: { differingPaths: [], ownPaths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'lifted',
        carriedFrom: MOVED,
        reviewCarriedFrom: MOVED,
      })
      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: true,
        carriedFrom: MOVED,
        carriedAcross: 'rebase',
      })
      expect(calls.rebases[0]).toEqual([MOVED, HEAD])
    })

    it('should refuse the code review on one differing inert path and carry the UI close', async () => {
      const { api } = makeApi({
        ...rebasedFrom,
        rebased: { differingPaths: ['README.md'], ownPaths: ['README.md'] },
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record.reason).toBe('review-behind')
      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: false,
        reason: 'review-behind',
        differingPaths: ['README.md'],
      })
      expect(record.gates).toContainEqual({
        gate: 'ui',
        isOk: true,
        carriedFrom: MOVED,
        carriedAcross: 'rebase',
      })
    })

    it('should refuse ui-behind on a differing driven path', async () => {
      const { api } = makeApi({
        ...rebasedFrom,
        reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
        rebased: { differingPaths: ['src/App.tsx'], ownPaths: ['src/App.tsx'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'ui-behind',
        paintedPaths: ['src/App.tsx'],
        drivenPaths: ['src/App.tsx'],
      })
      expect(record.carriedFrom).toBeUndefined()
    })

    it('should refuse both closes when the comparison could not be read', async () => {
      const { api } = makeApi({ ...rebasedFrom })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record.reason).toBe('review-behind')
      expect(record.gates).toContainEqual({
        gate: 'ui',
        isOk: false,
        reason: 'ui-behind',
      })
    })

    it('should keep a code review behind across a push it descends from', async () => {
      const { api, calls } = makeApi({
        reviews: [CODE_CLOSED_AT_MOVED],
        changed: { isAncestor: true, paths: ['README.md'] },
        rebased: { differingPaths: [], ownPaths: [] },
        unmerged: [HEAD],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('review-behind')
      expect(calls.rebases).toEqual([])
    })

    it('should never list merged commits across a rebase', async () => {
      const { api, calls } = makeApi({
        ...rebasedFrom,
        rebased: { differingPaths: [], ownPaths: [] },
        unmerged: [],
      })

      const record = await lift(api, { isCheck: true, waitSeconds: 60 })

      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: true,
        carriedFrom: MOVED,
        carriedAcross: 'rebase',
      })
      expect(calls.unmerged).toEqual([])
    })

    it.each([
      ['ci-failing', { checks: [{ state: 'failing', isConflicted: false }] }],
      ['standing-stale', { standing: 'stale' }],
      [
        'reel-unsettled',
        { evidence: { hasDrivableBox: true, reels: REEL_AT_MOVED } },
      ],
    ] as const)(
      'should still refuse %s on a carried rebase',
      async (reason, fixture) => {
        const { api } = makeApi({
          ...rebasedFrom,
          rebased: { differingPaths: [], ownPaths: [] },
          ...fixture,
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe(reason)
      },
    )
  })

  describe('a code close across a merge of the base', () => {
    const mergedFrom = {
      reviews: [CODE_CLOSED_AT_MOVED],
      changed: { isAncestor: true, paths: ['src/main-only.ts'] },
    }

    it('should lift with the close carried across the merge', async () => {
      const { api, calls } = makeApi({
        ...mergedFrom,
        unmerged: [],
        rebased: { differingPaths: [], ownPaths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({
        reason: 'lifted',
        reviewCarriedFrom: MOVED,
      })
      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: true,
        carriedFrom: MOVED,
        carriedAcross: 'merge',
      })
      expect(calls.unmerged[0]).toEqual([MOVED, HEAD])
      expect(calls.rebases[0]).toEqual([MOVED, HEAD])
    })

    it('should refuse a merge beside a commit of the branch without reading the diff', async () => {
      const { api, calls } = makeApi({
        ...mergedFrom,
        unmerged: [HEAD],
        rebased: { differingPaths: [], ownPaths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: false,
        reason: 'review-behind',
      })
      expect(calls.rebases).toEqual([])
      expect(calls.marks).toEqual([])
    })

    it('should refuse when the comparison could not be read', async () => {
      const { api, calls } = makeApi({ ...mergedFrom, unmerged: [] })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.gates).toContainEqual({
        gate: 'review',
        isOk: false,
        reason: 'review-behind',
      })
      expect(calls.marks).toEqual([])
    })

    it('should refuse when the head could not be read against the close', async () => {
      const { api, calls } = makeApi({
        ...mergedFrom,
        changed: null,
        unmerged: [],
        rebased: { differingPaths: [], ownPaths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('review-behind')
      expect(calls.unmerged).toEqual([])
    })

    it('should carry the UI close across the merge beside the code close', async () => {
      const { api, calls } = makeApi({
        ...mergedFrom,
        reviews: [CODE_CLOSED_AT_MOVED, UI_CLOSED_AT_MOVED],
        evidence: { hasDrivableBox: true, reels: REEL_AT_HEAD },
        unmerged: [],
        rebased: { differingPaths: [], ownPaths: ['src/App.tsx'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record).toMatchObject({ reason: 'lifted', carriedFrom: MOVED })
      expect(record.gates).toContainEqual({
        gate: 'ui',
        isOk: true,
        carriedFrom: MOVED,
        carriedAcross: 'merge',
      })
      expect(calls.marks).toEqual(['PR_node'])
    })

    it.each([
      ['ci-failing', { checks: [{ state: 'failing', isConflicted: false }] }],
      ['standing-stale', { standing: 'stale' }],
    ] as const)(
      'should still refuse %s on a carried merge',
      async (reason, fixture) => {
        const { api } = makeApi({
          ...mergedFrom,
          unmerged: [],
          rebased: { differingPaths: [], ownPaths: [] },
          ...fixture,
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe(reason)
      },
    )
  })

  describe('review gate on a rewritten close', () => {
    it('should pass on a code close rewritten in place to the head', async () => {
      const { api, calls } = makeApi({ reviews: [CODE_CLOSED_EDITED] })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
      expect(calls.marks).toEqual(['PR_node'])
    })
  })
})
