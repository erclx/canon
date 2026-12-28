import { describe, expect, it } from 'vitest'
import { lift, readsDrivableBox } from '@/pr/lift'
import {
  CODE_CLOSED,
  HEAD,
  makeApi,
  MOVED,
  REEL_AT_HEAD,
  UI_CLOSED,
  UI_CLOSED_AT_MOVED,
  UI_CLOSED_EDITED,
} from '@/pr/fixtures/lift-api'
import type { ReviewRow } from '@/pr/review-scope'

const UNDRIVEN_LINE = '0 failed · 0 need your eyes · 0 passed · 10 not driven'
const UI_OPEN: ReviewRow = {
  body: `## UI review\n\n1 failed\n<!-- review-ui: head=${HEAD} -->`,
}
const UI_CLOSED_UNDRIVEN: ReviewRow = {
  body: `## UI review closed\n\n${UNDRIVEN_LINE}\n<!-- review-ui: head=${HEAD} -->`,
}
const UI_CLOSED_UNDRIVEN_AT_MOVED: ReviewRow = {
  body: `## UI review closed\n\n${UNDRIVEN_LINE}\n<!-- review-ui: head=${MOVED} -->`,
}
const UI_CLOSED_EYES_ONLY: ReviewRow = {
  body: `## UI review closed\n\n0 failed · 3 need your eyes · 0 passed · 0 not driven\n<!-- review-ui: head=${HEAD} -->`,
}
const UI_CLOSED_EMPTY: ReviewRow = {
  body: `## UI review closed\n\n0 failed · 0 need your eyes · 0 passed · 0 not driven\n<!-- review-ui: head=${HEAD} -->`,
}

describe('lift', () => {
  describe('UI gate', () => {
    // A reel at the head settles the evidence reel half, isolating the UI gate.
    const withDrivable = { hasDrivableBox: true, reels: REEL_AT_HEAD }

    it('should still refuse ui-open when the checklist holds no drivable box', async () => {
      const { api } = makeApi({
        evidence: { hasDrivableBox: false },
        reviews: [CODE_CLOSED, UI_OPEN],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-open')
    })

    it('should pass with no UI review on a checklist holding only taste boxes', async () => {
      const { api } = makeApi({
        evidence: {
          hasDrivableBox: readsDrivableBox({
            checklist: '- [ ] calm (taste)',
            drivable: 0,
          }),
        },
        reviews: [CODE_CLOSED],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
    })

    it('should pass with no UI review and no reel for a project declaring no address', async () => {
      const { api } = makeApi({
        evidence: {
          hasDrivableBox: readsDrivableBox({
            checklist: '- [ ] Open the panel → the list shows',
            drivable: 0,
          }),
          undrivable: 'A VS Code extension',
        },
        reviews: [CODE_CLOSED],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
      expect(
        record.gates.find((gate) => gate.gate === 'evidence')?.undrivable,
      ).toBe('A VS Code extension')
    })

    it('should refuse ui-missing on a checklist holding one drivable box beside taste ones', async () => {
      const { api } = makeApi({
        evidence: {
          hasDrivableBox: readsDrivableBox({
            checklist: '- [ ] opens\n- [ ] calm (taste)\n- [ ] paces (taste)',
            drivable: 1,
          }),
        },
        reviews: [CODE_CLOSED],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-missing')
    })

    it('should not bind when the evidence record carries no checklist', async () => {
      const { api } = makeApi({ reviews: [CODE_CLOSED] })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
    })

    it('should pass when the UI verdict is closed at the head', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
    })

    it('should pass on a UI close rewritten in place to the head', async () => {
      const { api, calls } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_EDITED],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
      expect(calls.reads).toEqual([])
    })

    it('should refuse ui-behind on a rewritten close whose marker names an older head', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [
          CODE_CLOSED,
          { body: UI_CLOSED_AT_MOVED.body, commit: { oid: HEAD } },
        ],
        changed: { isAncestor: false, paths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-behind')
    })

    it('should refuse ui-missing when a checklist exists and no verdict does', async () => {
      const { api } = makeApi({ evidence: withDrivable })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-missing')
    })

    it('should refuse ui-open on an open verdict', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [
          CODE_CLOSED,
          { body: `## UI review\n<!-- review-ui: head=${HEAD} -->` },
        ],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-open')
    })

    it('should refuse ui-behind on a close behind the head', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
        changed: { isAncestor: false, paths: [] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-behind')
    })

    it('should refuse ui-undriven on a close that drove no box at the head', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_UNDRIVEN],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-undriven')
    })

    it('should refuse ui-undriven on a close carried from an older head', async () => {
      const { api, calls } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_UNDRIVEN_AT_MOVED],
        changed: { isAncestor: true, paths: ['README.md'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-undriven')
      expect(calls.reads).toEqual([])
    })

    it('should lift on a close holding only needs-eyes boxes', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_EYES_ONLY],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
    })

    it('should not read an empty pass as undriven', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [CODE_CLOSED, UI_CLOSED_EMPTY],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('lifted')
    })

    describe('carried forward', () => {
      it('should carry a close across a push of tests and markdown', async () => {
        const { api, calls } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: { isAncestor: true, paths: ['src/a.test.ts', 'README.md'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(record.carriedFrom).toBe(MOVED)
        expect(calls.reads[0]).toEqual([MOVED, HEAD])
      })

      it('should read a close covering the head without a diff', async () => {
        const { api, calls } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.carriedFrom).toBeUndefined()
        expect(calls.reads).toEqual([])
      })

      it('should refuse ui-behind and name only the painted path of a mixed push', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: {
            isAncestor: true,
            paths: ['src/a.test.ts', 'src/App.tsx'],
          },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record).toMatchObject({
          reason: 'ui-behind',
          paintedPaths: ['src/App.tsx'],
        })
        expect(record.carriedFrom).toBeUndefined()
      })

      it('should carry a close across a push of evidence captures alone', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: {
            isAncestor: true,
            paths: ['evidence/board/light.png', 'evidence/board/dark.png'],
          },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(record.carriedFrom).toBe(MOVED)
      })

      it('should refuse ui-behind and name the source path of a gap that paints nothing', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: {
            isAncestor: true,
            paths: ['src/gesture.ts', 'src/gesture.test.ts'],
          },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record).toMatchObject({
          reason: 'ui-behind',
          drivenPaths: ['src/gesture.ts'],
        })
        expect(record.paintedPaths).toBeUndefined()
        expect(record.carriedFrom).toBeUndefined()
      })

      it('should name a painted path in both lists', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: { isAncestor: true, paths: ['src/Card.tsx'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record).toMatchObject({
          reason: 'ui-behind',
          paintedPaths: ['src/Card.tsx'],
          drivenPaths: ['src/Card.tsx'],
        })
      })

      it('should refuse ui-behind and carry nothing when the close is not an ancestor', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: { isAncestor: false, paths: [] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('ui-behind')
        expect(record.carriedFrom).toBeUndefined()
      })

      it('should refuse gh-failed when the diff read fails', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [CODE_CLOSED, UI_CLOSED_AT_MOVED],
          changed: null,
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('gh-failed')
      })

      it('should never carry an open verdict', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [
            CODE_CLOSED,
            UI_CLOSED_AT_MOVED,
            { body: `## UI review\n<!-- review-ui: head=${MOVED} -->` },
          ],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('ui-open')
      })

      it('should never carry a close with no marker', async () => {
        const { api } = makeApi({
          evidence: withDrivable,
          reviews: [
            CODE_CLOSED,
            { body: '## UI review closed', commit: { oid: MOVED } },
          ],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('ui-unmarked')
      })
    })

    it('should refuse ui-unmarked on a verdict stamped at the head with no marker', async () => {
      const { api } = makeApi({
        evidence: withDrivable,
        reviews: [
          CODE_CLOSED,
          { body: '## UI review closed\n\nall boxes', commit: { oid: HEAD } },
        ],
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('ui-unmarked')
    })
  })
})
