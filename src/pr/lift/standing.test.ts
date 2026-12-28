import { describe, expect, it } from 'vitest'
import { type GateResult, lift } from '@/pr/lift'
import { nextEvidenceReels } from '@/pr/evidence'
import {
  CODE_CLOSED,
  HEAD,
  makeApi,
  READ_AT,
  MOVED,
  REEL_AT_MOVED,
  UI_CLOSED,
} from '@/pr/fixtures/lift-api'
import { DEFAULT_PAINTED, type PaintedPatterns } from '@/pr/painted'
import type { ReviewRow } from '@/pr/review-scope'

const REEL_AT_SHORT_HEAD = [{ width: 1280, head: HEAD.slice(0, 7) }]

describe('lift', () => {
  describe('evidence and standing gates', () => {
    it('should refuse evidence-owed', async () => {
      const { api } = makeApi({
        evidence: { isSettled: false, owed: ['preview'] },
      })

      const record = await lift(api, { isCheck: false, waitSeconds: 60 })

      expect(record.reason).toBe('evidence-owed')
    })

    describe('painted paths with no capture', () => {
      const waiver = (path: string): ReviewRow => ({
        body: `## UI review closed\n\n- **Waived capture:** \`${path}\`: focus order only\n<!-- review-ui: head=${HEAD} -->`,
      })

      it('should refuse painted-uncaptured, listing the paths sorted', async () => {
        const { api, calls } = makeApi({
          evidence: { uncaptured: ['src/b.tsx', 'src/a.css'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
        expect(record.gates.find((gate) => gate.gate === 'evidence')).toEqual({
          gate: 'evidence',
          isOk: false,
          reason: 'painted-uncaptured',
          uncaptured: ['src/a.css', 'src/b.tsx'],
        })
        expect(calls.marks).toEqual([])
      })

      it('should clear only the path a waiver names', async () => {
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx', 'src/a.css'] },
          reviews: [CODE_CLOSED, waiver('src/b.tsx')],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
        expect(
          record.gates.find((gate) => gate.gate === 'evidence'),
        ).toMatchObject({ uncaptured: ['src/a.css'], waived: ['src/b.tsx'] })
      })

      it('should lift once a waiver covers every path, reporting the waived', async () => {
        const { api, calls } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'] },
          reviews: [CODE_CLOSED, waiver('src/b.tsx')],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(record.gates.find((gate) => gate.gate === 'evidence')).toEqual({
          gate: 'evidence',
          isOk: true,
          waived: ['src/b.tsx'],
        })
        expect(calls.marks).toEqual(['PR_node'])
      })

      it('should clear nothing for a waiver naming a path the list does not hold', async () => {
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'] },
          reviews: [CODE_CLOSED, waiver('./src/b.tsx'), waiver('src/c.tsx')],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
        expect(
          record.gates.find((gate) => gate.gate === 'evidence'),
        ).not.toHaveProperty('waived')
      })

      it('should drop a waiver the newest pass of its family no longer restates', async () => {
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'] },
          reviews: [CODE_CLOSED, waiver('src/b.tsx'), UI_CLOSED],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
      })

      it('should read a waiver from the newest code pass beside a UI close', async () => {
        const codeWaiver: ReviewRow = {
          body: `## Review closed\n\n- **Waived capture:** \`src/b.tsx\`: focus order only\n<!-- review-pr: commit=${HEAD} read-at=${READ_AT} -->`,
        }
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'] },
          reviews: [codeWaiver, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
      })

      it.each([
        [
          'a review with no pass heading',
          { body: '- **Waived capture:** `src/b.tsx`: focus order only' },
        ],
        [
          'a pass with no marker',
          {
            body: '## UI review closed\n\n- **Waived capture:** `src/b.tsx`: focus order only',
          },
        ],
        [
          'a dismissed pass',
          {
            ...waiver('src/b.tsx'),
            state: 'DISMISSED',
          },
        ],
      ] as const)(
        'should clear nothing for a waiver in %s',
        async (_, row: ReviewRow) => {
          const { api } = makeApi({
            evidence: { uncaptured: ['src/b.tsx'] },
            reviews: [CODE_CLOSED, row],
          })

          const record = await lift(api, { isCheck: true, waitSeconds: 60 })

          expect(record.reason).toBe('painted-uncaptured')
        },
      )

      it('should clear the list with a reel filmed at the head', async () => {
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'], reels: REEL_AT_SHORT_HEAD },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
      })

      it('should not clear the list with a reel filmed before a push to a painted path', async () => {
        const { api } = makeApi({
          evidence: { uncaptured: ['src/b.tsx'], reels: REEL_AT_MOVED },
          changed: { isAncestor: true, paths: ['src/b.tsx'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
      })

      describe('a reel carried from an earlier head', () => {
        const TAKE: PaintedPatterns = {
          painted: [...DEFAULT_PAINTED.painted, 'src/take/**'],
          unpainted: DEFAULT_PAINTED.unpainted,
          repainted: ['src/take/**'],
          reelInputs: ['src/browser/engine.ts', 'bun.lock'],
        }
        const filmedEarlier = {
          uncaptured: ['src/take/film.ts'],
          reels: REEL_AT_MOVED,
        }

        it('should clear the list across a push to a source path the reel does not read, naming where it was filmed', async () => {
          const { api } = makeApi({
            evidence: filmedEarlier,
            changed: { isAncestor: true, paths: ['src/capture/render.ts'] },
          })

          const record = await lift(api, {
            isCheck: false,
            waitSeconds: 60,
            painted: TAKE,
          })

          expect(record.reason).toBe('lifted')
          expect(record.gates.find((gate) => gate.gate === 'evidence')).toEqual(
            { gate: 'evidence', isOk: true, reelCarriedFrom: MOVED },
          )
        })

        it.each([
          ['a painted path', { isAncestor: true, paths: ['src/take/film.ts'] }],
          [
            'a filmed fixture',
            { isAncestor: true, paths: ['src/take/fixtures/motion.html'] },
          ],
          [
            'the fixture harness',
            { isAncestor: true, paths: ['src/take/fixtures/film-suite.ts'] },
          ],
          [
            'a declared reel input',
            { isAncestor: true, paths: ['src/browser/engine.ts'] },
          ],
          ['a rewritten reel commit', { isAncestor: false, paths: [] }],
          ['a failed read', null],
        ] as const)(
          'should refuse painted-uncaptured across %s',
          async (_, changed) => {
            const { api } = makeApi({ evidence: filmedEarlier, changed })

            const record = await lift(api, {
              isCheck: true,
              waitSeconds: 60,
              painted: TAKE,
            })

            expect(record.reason).toBe('painted-uncaptured')
          },
        )

        it('should refuse across a source push when the project declares no reel inputs', async () => {
          const { api } = makeApi({
            evidence: filmedEarlier,
            changed: { isAncestor: true, paths: ['src/capture/render.ts'] },
          })

          const record = await lift(api, {
            isCheck: true,
            waitSeconds: 60,
            painted: { ...TAKE, reelInputs: undefined },
          })

          expect(record.reason).toBe('painted-uncaptured')
        })

        it('should refuse across a filmed fixture push when the project declares no reel inputs', async () => {
          const { api } = makeApi({
            evidence: filmedEarlier,
            changed: {
              isAncestor: true,
              paths: ['src/take/fixtures/motion.html'],
            },
          })

          const record = await lift(api, {
            isCheck: true,
            waitSeconds: 60,
            painted: { ...TAKE, reelInputs: undefined },
          })

          expect(record.reason).toBe('painted-uncaptured')
        })

        it('should carry across a push changing only evidence images, naming where it was filmed', async () => {
          const { api } = makeApi({
            evidence: filmedEarlier,
            changed: {
              isAncestor: true,
              paths: [
                'e2e/evidence/after/home-1280.png',
                'e2e/evidence/before/home-1280.png',
              ],
            },
          })

          const record = await lift(api, {
            isCheck: false,
            waitSeconds: 60,
            painted: {
              ...TAKE,
              reelInputs: ['src/browser/engine.ts', 'bun.lock', 'e2e/**'],
            },
          })

          expect(record.reason).toBe('lifted')
          expect(record.gates.find((gate) => gate.gate === 'evidence')).toEqual(
            { gate: 'evidence', isOk: true, reelCarriedFrom: MOVED },
          )
        })

        it('should carry across a docs-only push when the project declares no reel inputs', async () => {
          const { api } = makeApi({
            evidence: filmedEarlier,
            changed: { isAncestor: true, paths: ['README.md'] },
          })

          const record = await lift(api, { isCheck: false, waitSeconds: 60 })

          expect(record.reason).toBe('lifted')
        })
      })

      it('should pass as today when the record carries no uncaptured list', async () => {
        const { api } = makeApi({ evidence: { uncaptured: undefined } })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(record.gates.find((gate) => gate.gate === 'evidence')).toEqual({
          gate: 'evidence',
          isOk: true,
        })
      })

      it('should refuse evidence-owed ahead of painted-uncaptured', async () => {
        const { api } = makeApi({
          evidence: { isSettled: false, uncaptured: ['src/b.tsx'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('evidence-owed')
      })
    })

    describe('a drivable checklist with no reel at the head', () => {
      const drivable = { hasDrivableBox: true }
      const reelWaiver = (reason: string): ReviewRow => ({
        body: `## UI review closed\n\n- **Waived reel:** ${reason}\n<!-- review-ui: head=${HEAD} -->`,
      })
      const evidenceEntry = (record: { gates: readonly GateResult[] }) =>
        record.gates.find((gate) => gate.gate === 'evidence')

      it('should refuse reel-unsettled when no reel and no skip line are posted', async () => {
        const { api, calls } = makeApi({
          evidence: drivable,
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('reel-unsettled')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: false,
          reason: 'reel-unsettled',
          reelWidths: [1280],
        })
        expect(calls.marks).toEqual([])
      })

      it.each([
        'not-filmed: the reel step was not run',
        'target-missing: beat 2: no match',
        'server-unreachable: connection refused',
        'deferred: behind #3461',
      ])('should refuse reel-unsettled on the skip %s', async (reelSkip) => {
        const { api } = makeApi({
          evidence: { ...drivable, reelSkip },
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('reel-unsettled')
        expect(evidenceEntry(record)).toMatchObject({ reelSkip })
      })

      it.each([
        'no-interactive-box: every box asks only to look',
        'no-visible-change: box 3: hover only',
        'reel-too-large',
      ])('should settle on the skip %s', async (reelSkip) => {
        const { api } = makeApi({
          evidence: { ...drivable, reelSkip },
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelSkip,
        })
      })

      it('should settle on a reel filmed at the head beside an unsettled skip', async () => {
        const { api } = makeApi({
          evidence: {
            ...drivable,
            reels: REEL_AT_SHORT_HEAD,
            reelSkip: 'not-filmed',
          },
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({ gate: 'evidence', isOk: true })
      })

      it('should decide on the skip rather than a reel filmed at an earlier head', async () => {
        const settling = makeApi({
          evidence: {
            ...drivable,
            reels: REEL_AT_MOVED,
            reelSkip: 'no-visible-change',
          },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: { isAncestor: true, paths: ['src/App.tsx'] },
        })
        const unsettled = makeApi({
          evidence: {
            ...drivable,
            reels: REEL_AT_MOVED,
            reelSkip: 'wrong-state',
          },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: { isAncestor: true, paths: ['src/App.tsx'] },
        })

        const settled = await lift(settling.api, {
          isCheck: true,
          waitSeconds: 60,
        })
        const refused = await lift(unsettled.api, {
          isCheck: true,
          waitSeconds: 60,
        })

        expect(settled.reason).toBe('clear')
        expect(refused.reason).toBe('reel-unsettled')
      })

      it('should carry a reel across a push no box can observe, naming where it was filmed', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reels: REEL_AT_MOVED },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: { isAncestor: true, paths: ['src/App.test.tsx'] },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelCarriedFrom: MOVED,
        })
      })

      it('should carry a reel across a push changing only evidence images', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reels: REEL_AT_MOVED },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: {
            isAncestor: true,
            paths: ['e2e/evidence/after/home-1280.png'],
          },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelCarriedFrom: MOVED,
        })
      })

      it.each([
        [
          'a push a box can observe',
          { isAncestor: true, paths: ['src/App.tsx'] },
        ],
        [
          'a push mixing an evidence image and a source a box can observe',
          {
            isAncestor: true,
            paths: ['e2e/evidence/after/home-1280.png', 'src/App.tsx'],
          },
        ],
        ['a rewritten reel commit', { isAncestor: false, paths: [] }],
        ['a failed read', null],
      ] as const)('should not carry a reel across %s', async (_, changed) => {
        const { api } = makeApi({
          evidence: { ...drivable, reels: REEL_AT_MOVED },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed,
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('reel-unsettled')
      })

      it('should refuse an old reel posted again once the page it shows changed', async () => {
        const link =
          'https://github.com/o/r/blob/canon/frames/pr-7/1111111/20261026T120000Z/reel-1280.webp?raw=true'
        const { api } = makeApi({
          evidence: {
            ...drivable,
            reels: nextEvidenceReels([{ link }], HEAD, []),
          },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: { isAncestor: true, paths: ['src/App.tsx'] },
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(evidenceEntry(record)).toMatchObject({
          reason: 'reel-unsettled',
          reelHead: '1111111',
        })
      })

      it('should name the head a trailing reel was filmed at on a reel-unsettled refusal', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reels: REEL_AT_MOVED },
          reviews: [CODE_CLOSED, UI_CLOSED],
          changed: { isAncestor: true, paths: ['src/App.tsx'] },
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: false,
          reason: 'reel-unsettled',
          reelHead: MOVED,
          reelWidths: [1280],
        })
      })

      it('should settle on a reel waiver in the newest pass, naming its reason', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reelSkip: 'wrong-state: beat 1' },
          reviews: [CODE_CLOSED, reelWaiver('hover-only tooltip')],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelSkip: 'wrong-state: beat 1',
          reelWaived: 'hover-only tooltip',
        })
      })

      it('should settle on a reel waiver when no skip line is posted', async () => {
        const { api } = makeApi({
          evidence: drivable,
          reviews: [CODE_CLOSED, reelWaiver('screenshots show every box')],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelWaived: 'screenshots show every box',
        })
      })

      it.each([
        'target-missing: beat 1: button[name=Save]',
        'target-offscreen: beat 2',
        'target-covered: beat 1: div.hit-layer',
        'target-ambiguous: beat 2: text=New file',
        ' target-missing ',
        'no-server: unreachable',
        'deferred: behind #3461',
      ])(
        'should refuse a reel waiver over the skip %s, naming the waiver',
        async (reelSkip) => {
          const { api, calls } = makeApi({
            evidence: { ...drivable, reelSkip },
            reviews: [CODE_CLOSED, reelWaiver('hover-only tooltip')],
          })

          const record = await lift(api, { isCheck: false, waitSeconds: 60 })

          expect(record.reason).toBe('reel-unsettled')
          expect(evidenceEntry(record)).toEqual({
            gate: 'evidence',
            isOk: false,
            reason: 'reel-unsettled',
            reelSkip,
            reelWidths: [1280],
            reelWaiverRefused: 'hover-only tooltip',
          })
          expect(calls.marks).toEqual([])
        },
      )

      it('should settle on a settling skip beside a reel waiver without naming the waiver', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reelSkip: 'no-visible-change' },
          reviews: [CODE_CLOSED, reelWaiver('hover-only tooltip')],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({
          gate: 'evidence',
          isOk: true,
          reelSkip: 'no-visible-change',
        })
      })

      it('should settle on a reel filmed at the head beside a target-missing skip and a waiver', async () => {
        const { api } = makeApi({
          evidence: {
            ...drivable,
            reels: REEL_AT_SHORT_HEAD,
            reelSkip: 'target-missing: beat 1',
          },
          reviews: [CODE_CLOSED, reelWaiver('hover-only tooltip')],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({ gate: 'evidence', isOk: true })
      })

      it('should drop a reel waiver the newest pass of its family no longer restates', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, reelSkip: 'target-missing: beat 1' },
          reviews: [CODE_CLOSED, reelWaiver('hover-only tooltip'), UI_CLOSED],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('reel-unsettled')
      })

      it('should not read a capture waiver as a reel waiver', async () => {
        const captureOnly: ReviewRow = {
          body: `## UI review closed\n\n- **Waived capture:** \`src/b.tsx\`: focus order only\n<!-- review-ui: head=${HEAD} -->`,
        }
        const { api } = makeApi({
          evidence: drivable,
          reviews: [CODE_CLOSED, captureOnly],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('reel-unsettled')
      })

      it('should owe no reel when the checklist holds no drivable box', async () => {
        const { api } = makeApi({
          evidence: { hasDrivableBox: false, reelSkip: 'not-filmed' },
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe('lifted')
        expect(evidenceEntry(record)).toEqual({ gate: 'evidence', isOk: true })
      })

      it('should refuse painted-uncaptured ahead of reel-unsettled', async () => {
        const { api } = makeApi({
          evidence: { ...drivable, uncaptured: ['src/b.tsx'] },
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: true, waitSeconds: 60 })

        expect(record.reason).toBe('painted-uncaptured')
      })

      it('should return a ready pull request to draft naming reel-unsettled', async () => {
        const { api, calls } = makeApi({
          pull: { isDraft: false },
          evidence: { ...drivable, reelSkip: 'not-filmed' },
          reviews: [CODE_CLOSED, UI_CLOSED],
        })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record).toMatchObject({
          reason: 'redrafted',
          failed: 'reel-unsettled',
        })
        expect(calls.drafts).toEqual(['PR_node'])
      })
    })

    it.each(['stale', 'conflict', 'unknown'] as const)(
      'should refuse a %s standing',
      async (standing) => {
        const { api, calls } = makeApi({ standing })

        const record = await lift(api, { isCheck: false, waitSeconds: 60 })

        expect(record.reason).toBe(`standing-${standing}`)
        expect(calls.marks).toEqual([])
      },
    )
  })
})
