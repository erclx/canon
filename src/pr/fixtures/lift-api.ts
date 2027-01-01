import type {
  ChangedRead,
  ChecksGate,
  EvidenceGate,
  LiftApi,
  PullState,
  Standing,
} from '@/pr/lift'
import type { RebaseRead } from '@/pr/carry'
import type { FullRunReading } from '@/pr/full-run'
import type { ReviewRow } from '@/pr/review-scope'

export const HEAD = '9b1f2c3d4e5f60718293a4b5c6d7e8f901234567'
export const READ_AT = '2026-10-12T10:00:00Z'

export const CODE_CLOSED: ReviewRow = {
  body: `## Review closed\n\nclean\n<!-- review-pr: commit=${HEAD} read-at=${READ_AT} -->`,
}

export const MOVED = '1111111111111111111111111111111111111111'
export const REEL_AT_HEAD = [{ width: 1280, head: HEAD }]

export const REEL_AT_MOVED = [{ width: 1280, head: MOVED }]

export const CODE_OPEN: ReviewRow = {
  body: `## Review\n\n1 should-fix\n<!-- review-pr: commit=${HEAD} read-at=${READ_AT} -->`,
}
export const UI_CLOSED: ReviewRow = {
  body: `## UI review closed\n\nall boxes\n<!-- review-ui: head=${HEAD} -->`,
}

export const UI_CLOSED_AT_MOVED: ReviewRow = {
  body: `## UI review closed\n\nall boxes\n<!-- review-ui: head=${MOVED} -->`,
}

// A close rewritten in place by a `PUT`: GitHub keeps the stamp on the head the
// comment was first posted against, and the body's marker names the new head.
export const CODE_CLOSED_EDITED: ReviewRow = {
  body: CODE_CLOSED.body,
  commit: { oid: MOVED },
}
export const UI_CLOSED_EDITED: ReviewRow = {
  body: UI_CLOSED.body,
  commit: { oid: MOVED },
}

export const PENDING: ChecksGate = { state: 'pending', isConflicted: false }
export const PASSING: ChecksGate = { state: 'passing', isConflicted: false }

export interface Fixture {
  pull?: Partial<PullState>
  tip?: string
  reviews?: readonly ReviewRow[]
  evidence?: Partial<EvidenceGate>
  standing?: Standing
  /** One reading per call, the last repeating. */
  checks?: readonly (ChecksGate | undefined)[]
  /** One reading per call, the last repeating, null for a failed read. No run is owed when absent. */
  fullRun?: readonly (FullRunReading | null)[]
  isMarked?: boolean
  isDrafted?: boolean
  /** What the read answers, null for one that failed. */
  changed?: ChangedRead | null
  /** What the rebase comparison answers, a failed read when absent. */
  rebased?: RebaseRead
  /** The commits the head adds that are neither merges nor on the base, a failed read when absent. */
  unmerged?: readonly string[]
}

export interface Harness {
  readonly api: LiftApi
  readonly calls: {
    marks: string[]
    drafts: string[]
    reads: (readonly [string, string])[]
    rebases: (readonly [string, string])[]
    unmerged: (readonly [string, string])[]
    checks: number
    fullRuns: (readonly [string, string])[]
    sleeps: number[]
  }
}

/** The api over a fake clock that only `sleep` advances. */
export function makeApi(fixture: Fixture = {}): Harness {
  const calls = {
    marks: [] as string[],
    drafts: [] as string[],
    reads: [] as (readonly [string, string])[],
    rebases: [] as (readonly [string, string])[],
    unmerged: [] as (readonly [string, string])[],
    checks: 0,
    fullRuns: [] as (readonly [string, string])[],
    sleeps: [] as number[],
  }
  let clock = 0
  const pull: PullState = {
    isDraft: true,
    isOpen: true,
    nodeId: 'PR_node',
    branch: 'feat/x',
    head: HEAD,
    body: '',
    isBot: false,
    isRelease: false,
    ...fixture.pull,
  }
  const readings = fixture.checks ?? [{ state: 'passing', isConflicted: false }]
  const evidence: EvidenceGate = {
    isSettled: true,
    owed: [],
    hasDrivableBox: false,
    ...fixture.evidence,
  }

  const api: LiftApi = {
    readPull: async () => pull,
    readTip: async () => fixture.tip ?? HEAD,
    readReviews: async () => fixture.reviews ?? [CODE_CLOSED],
    readEvidence: async () => evidence,
    readStanding: async () => fixture.standing ?? 'fresh',
    readChecks: async () => {
      const reading = readings[Math.min(calls.checks, readings.length - 1)]
      calls.checks += 1
      return reading
    },
    readFullRun: async (branch, head) => {
      const answers = fixture.fullRun ?? [{ state: 'not-owed' }]
      const answer =
        answers[Math.min(calls.fullRuns.length, answers.length - 1)]
      calls.fullRuns.push([branch, head])
      return answer ?? undefined
    },
    markReady: async (nodeId) => {
      calls.marks.push(nodeId)
      return fixture.isMarked ?? true
    },
    readChanged: async (from, to) => {
      calls.reads.push([from, to])
      if (fixture.changed === null) return undefined
      return fixture.changed ?? { isAncestor: true, paths: [] }
    },
    readRebased: async (from, to) => {
      calls.rebases.push([from, to])
      return fixture.rebased
    },
    readUnmerged: async (from, to) => {
      calls.unmerged.push([from, to])
      return fixture.unmerged
    },
    markDraft: async (nodeId) => {
      calls.drafts.push(nodeId)
      return fixture.isDrafted ?? true
    },
    sleep: async (ms) => {
      calls.sleeps.push(ms)
      clock += ms
    },
    now: () => clock,
  }
  return { api, calls }
}
