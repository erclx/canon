import type { EvidenceGate } from '@/pr/lift'
import type { Baseline } from '@/pr/poll/baseline'

export interface Comment {
  body?: null | string
  createdAt?: null | string
}

export interface Review {
  body?: null | string
  commit?: { oid?: null | string } | null
  submittedAt?: null | string
}

export interface Payload {
  comments?: Comment[]
  reviews?: Review[]
}

/** Four fields describing the last review pass, in the order the line carries them. */
export interface Scope {
  age: number
  commit: string
  readAt: number
  state: string
}

/**
 * Whether the base moved under a path the pull request writes since the commit
 * it branched from. `unknown` is a written set this run could not read, which
 * must never pass for `fresh`.
 */
export type Staleness = 'fresh' | 'stale' | 'unknown'

/**
 * The routes the review dispatch table branches on. `unread` is stored only
 * when no reading was ever taken, so an earlier reading stands over a refusal.
 */
export type EvidenceState = 'owed' | 'settled' | 'uncaptured' | 'unread'

/** Out of draft with every gate clear at the head, so only the merge is owed. */
export type Readiness = 'not' | 'ready'

export interface Row {
  age: number
  head: string
  heading: string
  merges: string
  number: string
  /** The proof reading this run took, empty when it took none or the read was refused. */
  evidence: '' | EvidenceState
  passAt: number
  prior: string
  replyAt: number
  /** What the pull request writes, null when its diff could not be read. */
  paths: null | string[]
  resp: number
  stale: Staleness
  staleFiles: string[]
  ui: string
  /** The tip the review-state record read `ui` against, empty when it names none. */
  uiHead: string
  /** The code close carried to the head across a rebase or a merge of the base, with the UI family owing nothing. */
  isRebased: boolean
  /** The lift's readiness at the head, empty when this run took no reading or it was refused. */
  ready: '' | Readiness
  /** Non-required checks the lift named as failed at the head, carried onto the READY line. */
  advisory: string[]
  unmatchedCount: number
  unmatchedHeading: string
}

// An open pass this old has nobody on it. A review and a follow-up push run well
// under an hour, so two hours sits past the slowest observed.
export const STALE_AFTER = 7200

// Pinned from `review-pr`, `review-address`, and `canon pr evidence`, which ship
// separately, so a heading added there breaks a test no check reaches across. The
// review pair serves only the fallback for a review-state read that refused.
const REVIEW_HEADINGS = ['## Review', '## Review closed']
const REPLY_HEADINGS = [
  '## Review response',
  '## Rebase',
  '## Post-review findings',
]
// Neither an evidence comment nor a preview one answers a review, so both stay out
// of the reply family and are excluded from the unmatched filter on their own.
const KNOWN_HEADINGS = [
  ...REVIEW_HEADINGS,
  ...REPLY_HEADINGS,
  '## Evidence',
  '## Preview',
]

const firstLine = (body: null | string | undefined): string =>
  (body ?? '').split('\n')[0].replace(/\r$/, '')

const toEpoch = (stamp: null | string | undefined): null | number => {
  if (stamp === null || stamp === undefined) return null
  const ms = Date.parse(stamp)

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000)
}

const ageOf = (at: number, now: number): number => (at === 0 ? 0 : now - at)

/**
 * The count alone answers whether a reply is new to the poll, which is not
 * the same question as whether it is newer than the pass it answers, so the
 * newest reply's stamp comes out of the same selection.
 */
export const replyState = (
  comments: Comment[],
): { count: number; newestAt: number } => {
  const replies = comments.filter((comment) =>
    REPLY_HEADINGS.includes(firstLine(comment.body)),
  )
  const stamps = replies
    .map((reply) => toEpoch(reply.createdAt))
    .filter((stamp): stamp is number => stamp !== null)

  return { count: replies.length, newestAt: Math.max(0, ...stamps) }
}

/**
 * A comment matching no family is the gap this filter surfaces rather than
 * absorbs: a worker inventing a new heading would otherwise reach the poll
 * as silence, indistinguishable from no comment at all.
 */
export const unmatchedState = (
  comments: Comment[],
): { count: number; heading: string } => {
  const unclassified = comments
    .map((comment) => firstLine(comment.body))
    .filter((line) => line.startsWith('## ') && !KNOWN_HEADINGS.includes(line))

  return { count: unclassified.length, heading: unclassified.at(-1) ?? 'none' }
}

/**
 * Reads the `canon pr review-state` record, branching on `source`. A refusal
 * carries none and yields null, which sends the read to the fallback.
 */
export const scopeFromVerb = (record: unknown, now: number): null | Scope => {
  if (typeof record !== 'object' || record === null) return null
  const fields = record as Record<string, unknown>
  if (typeof fields.source !== 'string' || fields.source === '') return null

  const submitted = fields.submittedAt
  const at =
    submitted === null || submitted === undefined
      ? 0
      : toEpoch(String(submitted))
  if (at === null) return null

  const read = fields.readAt
  const readAt =
    read === null || read === undefined ? at : toEpoch(String(read))
  if (readAt === null) return null

  return {
    age: ageOf(at, now),
    commit: typeof fields.commit === 'string' ? fields.commit : 'none',
    readAt,
    state: typeof fields.state === 'string' ? fields.state : 'none',
  }
}

/**
 * The fallback for a review-state read that refused. Its submission stamps let
 * a push between a pass's read and its post land on a commit that pass never
 * opened, and it parses no marker, since a second reader of that format is the drift.
 */
export const scopeFallback = (payload: Payload, now: number): Scope => {
  const last = (payload.reviews ?? [])
    .filter((review) => REVIEW_HEADINGS.includes(firstLine(review.body)))
    .at(-1)
  if (last === undefined) {
    return { age: 0, commit: 'none', readAt: 0, state: 'none' }
  }

  const at = toEpoch(last.submittedAt) ?? 0

  return {
    age: ageOf(at, now),
    commit: last.commit?.oid ?? 'none',
    readAt: at,
    state: firstLine(last.body) === '## Review' ? 'open' : 'closed',
  }
}

/**
 * Reads the UI family off the review-state record, so the poll and the lift
 * agree on which head a close covers. A record with no `ui` object is a
 * refusal, and reads as unread, leaving the baseline's value standing.
 */
export const uiFromVerb = (record: unknown): string => {
  if (typeof record !== 'object' || record === null) return ''
  const ui = (record as Record<string, unknown>).ui
  if (typeof ui !== 'object' || ui === null) return ''

  const fields = ui as Record<string, unknown>
  if (fields.state !== 'open' && fields.state !== 'closed') return 'none'
  const commit = typeof fields.commit === 'string' ? fields.commit : 'none'
  const covered = fields.isCovered === true && commit !== 'none'

  return `${fields.state}-${covered ? 'head' : 'behind'}-${commit.slice(0, 7)}`
}

/** The tip the review-state record read, empty on a refusal or a record naming none. */
export const headFromVerb = (record: unknown): string => {
  if (typeof record !== 'object' || record === null) return ''
  const { head } = record as Record<string, unknown>

  return typeof head === 'string' ? head : ''
}

/**
 * Whether the record carried the code close across a rebase or a merge of the
 * base while the UI family reads covered, so a moved head owes neither
 * reviewer a pass.
 */
export const rebasedFromVerb = (record: unknown): boolean => {
  if (typeof record !== 'object' || record === null) return false
  const { review, ui } = record as Record<string, unknown>
  const family = (value: unknown) =>
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {}
  const { carriedAcross } = family(review)

  return (
    (carriedAcross === 'rebase' || carriedAcross === 'merge') &&
    family(ui).isCovered === true
  )
}

const short = (head: string): string => head.slice(0, 7)

/** At most three paths, then a count of the rest, as every line naming files prints them. */
export const listFiles = (files: string[]): string =>
  files.length > 3
    ? `${files.slice(0, 3).join(', ')}, +${files.length - 3} more`
    : files.join(', ')

/**
 * A conflict already sends the branch to its owner for a rebase, so a pull
 * request reading both reports the conflict alone and earns one handback.
 */
const staleLine = (row: Row, base: string): string[] =>
  row.stale === 'stale' && row.merges !== 'conflict'
    ? [
        `STALE     #${row.number} ${base} changed ${row.staleFiles.length} file(s) it writes since its base: ${listFiles(row.staleFiles)}`,
      ]
    : []

export interface Classification {
  baseline: Baseline
  isChanged: boolean
  lines: string[]
}

export interface ClassifyContext {
  base: string
  /** Commits between the prior pass and the head, zero when the range does not resolve. */
  countSince: (prior: string, head: string) => number
}

/**
 * A pull request first seen here may already carry a pass, when it opened and
 * was reviewed between two runs, so it reports SEEN rather than a new pull
 * request that invites a first pass the thread already has.
 */
const classifyFirstSighting = (
  row: Row,
  context: ClassifyContext,
): Classification => {
  const baseline: Baseline = {
    evidence: row.evidence === '' ? 'unread' : row.evidence,
    head: row.head,
    merges: row.merges,
    number: row.number,
    overlaps: 'none',
    prior: row.prior,
    ready: row.ready === 'ready' ? row.head : 'none',
    resp: String(row.resp),
    stale: row.stale,
    state: row.heading,
    ui: row.ui,
    unmatched: String(row.unmatchedCount),
  }
  const at = short(row.head)
  let line = `OPENED    #${row.number} at ${at}, ${row.merges} against ${context.base}`
  if (row.prior === row.head) {
    line = `SEEN      #${row.number} at ${at}, first sighting, already covered by a pass`
  } else if (row.merges === 'unknown') {
    line = `OPENED    #${row.number} at ${at}`
  }

  return {
    baseline,
    isChanged: true,
    lines: [line, ...staleLine(row, context.base), ...readyLine(row, 'none')],
  }
}

/**
 * Reported once per head, so a pull request waiting on the merge alone stops
 * ending every wait, and a push that readies a new head reports again.
 */
const readyLine = (row: Row, reportedAt: string): string[] =>
  row.ready === 'ready' && reportedAt !== row.head
    ? [
        `READY     #${row.number} at ${short(row.head)}, waiting only on the merge${
          row.advisory.length > 0
            ? `, advisory failed: ${row.advisory.join(', ')}`
            : ''
        }`,
      ]
    : []

const carriedReady = (row: Row, old: Baseline): string => {
  if (row.ready === 'ready') return row.head
  if (row.ready === 'not') return 'none'

  return old.ready || 'none'
}

/** A `settled` reading never carries onto a moved head, where it would stop every later read. */
const carriedEvidence = (row: Row, old: Baseline): string =>
  old.evidence === 'settled' && row.head !== old.head
    ? 'unread'
    : old.evidence || 'unread'

/**
 * Settled proof reports only off a reading that owed it, so a first sighting,
 * an older line, and a refused read each stay silent.
 */
const classifyEvidence = (row: Row, old: Baseline): string[] =>
  row.evidence === 'settled' &&
  (old.evidence === 'owed' || old.evidence === 'uncaptured')
    ? [`EVIDENCE  #${row.number} proof settled at ${short(row.head)}`]
    : []

/**
 * The UI token and the head come from two reads taken moments apart, so a push
 * between them pairs a token with a head it was never judged against. Neither
 * read alone is known current, so the transition waits for a run where both agree.
 */
const isUiSplit = (row: Row): boolean =>
  row.uiHead !== '' && row.uiHead !== row.head

const classifyUi = (row: Row, old: Baseline): string[] => {
  if (row.ui === '' || row.ui === 'none' || row.ui === old.ui) return []
  if (isUiSplit(row)) return []

  const heading = row.ui.split('-')[0]
  const commit = row.ui.split('-').at(-1)
  if (row.ui.startsWith('open-head-')) {
    return [`UI-OPEN   #${row.number} open at ${commit}`]
  }
  if (row.ui.startsWith('closed-head-')) {
    return [`UI-CLOSED #${row.number} closed at ${commit}`]
  }

  return [
    `UI-STALE  #${row.number} ${heading} at ${commit}, behind ${short(row.head)}`,
  ]
}

/** The heading field is the one column a classification rewrites. */
export const classify = (
  row: Row,
  old: Baseline | undefined,
  context: ClassifyContext,
): Classification => {
  if (old === undefined) return classifyFirstSighting(row, context)

  const lines: string[] = []
  let state = row.heading

  // A conflict reports on its transition, and again when a push leaves it standing.
  if (
    row.merges === 'conflict' &&
    (old.merges !== 'conflict' || row.head !== old.head)
  ) {
    lines.push(`CONFLICT  #${row.number} no longer merges into ${context.base}`)
  }

  // Reported once per branch, and after a push, since the lift reads MOVED alone as a rebase.
  if (old.stale !== 'stale' || row.head !== old.head) {
    lines.push(...staleLine(row, context.base))
  }

  // A first sighting takes the thread's existing comments as its baseline.
  if (row.unmatchedCount > (Number.parseInt(old.unmatched, 10) || 0)) {
    lines.push(
      `UNMATCHED #${row.number} posted under '${row.unmatchedHeading}'`,
    )
  }

  // A code close behind a held UI review has no other line, and each close reports once.
  if (row.heading === 'closed' && old.state !== 'closed') {
    lines.push(`CODE-CLOSED #${row.number} at ${short(row.head)}`)
  }

  // A post or a push moves the UI state, and either is when an action is owed.
  lines.push(...classifyUi(row, old))
  lines.push(...classifyEvidence(row, old))
  lines.push(...readyLine(row, old.ready))

  const oldResp = Number.parseInt(old.resp, 10)
  if (row.head !== old.head) {
    if (row.isRebased) {
      lines.push(
        `REBASED   #${row.number} -> ${short(row.head)}, verdicts carried`,
      )
    } else if (row.prior === 'none') {
      lines.push(
        `MOVED     #${row.number} -> ${short(row.head)}, never reviewed`,
      )
    } else if (row.prior === row.head) {
      // A pass covered this head before the poll saw it move, so the range is empty, not broken.
      lines.push(
        `SEEN      #${row.number} -> ${short(row.head)}, already covered by the last pass`,
      )
    } else {
      const since = context.countSince(row.prior, row.head)
      lines.push(
        since > 0
          ? `MOVED     #${row.number} -> ${short(row.head)}, ${since} commit(s) since your last pass`
          : `MOVED     #${row.number} -> ${short(row.head)}, range unresolved, likely force-pushed`,
      )
    }
  } else if (
    row.resp > oldResp &&
    (row.passAt === 0 || row.replyAt > row.passAt)
  ) {
    // The stamp must follow the pass, or a quick close-out reports an answered thread.
    lines.push(`RESPONSE  #${row.number} answered with no new commit`)
  } else if (
    row.heading === 'open' &&
    old.state !== 'reported' &&
    row.prior === row.head &&
    row.age >= STALE_AFTER
  ) {
    // The written marker keeps this standing condition from firing every run.
    lines.push(
      `STALLED   #${row.number} open at ${short(row.head)}, no commit or reply in ${Math.floor(row.age / 3600)}h`,
    )
    state = 'reported'
  } else if (row.heading === 'open' && old.state === 'reported') {
    // Carrying the marker keeps STALLED from oscillating instead of reporting once.
    state = 'reported'
  }

  const baseline: Baseline = {
    evidence: row.evidence === '' ? carriedEvidence(row, old) : row.evidence,
    head: row.head,
    merges: row.merges,
    number: row.number,
    overlaps: old.overlaps,
    prior: row.prior,
    ready: carriedReady(row, old),
    resp: String(row.resp),
    stale: row.stale,
    state,
    ui: row.ui === '' || isUiSplit(row) ? old.ui : row.ui,
    unmatched: String(row.unmatchedCount),
  }

  return { baseline, isChanged: lines.length > 0, lines }
}

/**
 * STALE and CONFLICT print in the poll only on a transition or a push, so a
 * reader deciding a draft lift reads this standing line instead. A reading that
 * could not be taken is unknown, never clear.
 */
export const standingLine = (
  entry: Pick<Baseline, 'head' | 'merges' | 'number' | 'stale'>,
): string => {
  const at = short(entry.head)
  if (entry.merges === 'conflict') {
    return `CONFLICT  #${entry.number} standing at ${at}`
  }
  if (entry.stale === 'stale') {
    return `STALE     #${entry.number} standing at ${at}`
  }
  if (entry.merges === 'clean' && entry.stale === 'fresh') {
    return `CLEAR     #${entry.number} at ${at}`
  }

  return `UNKNOWN   #${entry.number} at ${at}, whether it merges or is current could not be read`
}

/**
 * The evidence check's gate, undefined on a refusal. `owed` holding only
 * `preview` is the deploy wait rather than missing proof, so it reads as settled.
 */
export const evidenceFromGate = (
  gate: EvidenceGate | undefined,
): '' | EvidenceState => {
  if (gate === undefined) return ''
  if (gate.uncaptured !== undefined && gate.uncaptured.length > 0) {
    return 'uncaptured'
  }

  return gate.owed.includes('evidence') ? 'owed' : 'settled'
}

/** A settled reading at an unmoved head costs no read, so a settled wave adds none. */
export const needsEvidenceRead = (
  old: Baseline | undefined,
  head: string,
): boolean =>
  old === undefined || old.evidence !== 'settled' || old.head !== head

const namesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string')
    : []

/**
 * Branches on `reason`, which a refusal carries too. The lift gates CI on the
 * required set, so `already-ready` reads `not` while it names a check
 * `running`. A failed read is unread, so it reprints nothing.
 */
export const readinessFromLift = (
  record: unknown,
  head: string,
): '' | Readiness => {
  if (typeof record !== 'object' || record === null) return ''
  const fields = record as Record<string, unknown>
  if (typeof fields.reason !== 'string' || fields.reason === 'gh-failed') {
    return ''
  }

  return fields.reason === 'already-ready' &&
    fields.isReady === true &&
    fields.head === head &&
    namesOf(fields.running).length === 0
    ? 'ready'
    : 'not'
}

/** The non-required checks the lift record names as failed. */
export const advisoryFromLift = (record: unknown): string[] =>
  typeof record === 'object' && record !== null
    ? namesOf((record as Record<string, unknown>).advisory)
    : []

const LIFT_STANDING: Record<
  string,
  Pick<Baseline, 'merges' | 'stale'> | undefined
> = {
  'standing-conflict': { merges: 'conflict', stale: 'unknown' },
  'standing-stale': { merges: 'clean', stale: 'stale' },
  'standing-unknown': { merges: 'unknown', stale: 'unknown' },
}

/**
 * The lift's standing read, so the lift and the standing check answer from one
 * authority. Null when the record names no head or no standing gate, as a ready
 * or closed pull request and a refused read leave it.
 */
export const standingFromLift = (
  record: unknown,
): null | Pick<Baseline, 'head' | 'merges' | 'stale'> => {
  if (typeof record !== 'object' || record === null) return null
  const { gates, head } = record as Record<string, unknown>
  if (typeof head !== 'string' || head === '' || !Array.isArray(gates)) {
    return null
  }
  const gate: unknown = gates.find(
    (g: unknown) =>
      typeof g === 'object' &&
      g !== null &&
      (g as Record<string, unknown>).gate === 'standing',
  )
  if (gate === undefined) return null
  const { isOk, reason } = gate as Record<string, unknown>
  if (isOk === true) return { head, merges: 'clean', stale: 'fresh' }
  const standing =
    typeof reason === 'string' ? LIFT_STANDING[reason] : undefined

  return standing === undefined ? null : { head, ...standing }
}

/** Which list ends a wait, `reported` when the wave's sessions message the news themselves. */
export type WaitMode = 'plain' | 'reported'

// The lines that end a wait. Any other line is held and printed with the next
// exit, since a wake over one costs a turn that does nothing. A reported wait
// ends only on what no session owes a message for.
const ACTIONABLE: Record<WaitMode, readonly string[]> = {
  plain: [
    'READY',
    'CONFLICT',
    'STALE',
    'OVERLAP',
    'EVIDENCE',
    'UI-CLOSED',
    'CODE-CLOSED',
    'UNMATCHED',
    'poll:',
  ],
  reported: ['STALLED', 'CONFLICT', 'OVERLAP', 'UNMATCHED'],
}

/** Matches the token before the first space, so `STALE` never matches `UI-STALE`. */
export const isActionable = (line: string, mode: WaitMode): boolean =>
  ACTIONABLE[mode].includes(line.split(/\s+/)[0])

/** The count of lines an exit carries that ended no wait, printed only when above zero. */
export const heldLine = (lines: string[], mode: WaitMode): string[] => {
  const held = lines.filter((line) => !isActionable(line, mode)).length

  return held === 0 ? [] : [`HELD      ${held} line(s) above ended no wait`]
}
