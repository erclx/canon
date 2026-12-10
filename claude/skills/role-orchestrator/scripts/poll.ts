// Reports pull request movement since the last run. Reads only.
//
// Run as `bun poll.ts`. The pure pieces are exported so a test drives the code
// a loop runs, and `main` runs only when this file is the entry point.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import {
  baseBranch,
  baseRef,
  mainRoot,
  mapPool,
  readOpenPulls,
  run,
  runAsync,
  verbRecord,
} from './repo'

interface Comment {
  body?: null | string
  createdAt?: null | string
}

interface Review {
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
  /** The tip the verb read `ui` against, empty when its record names none. */
  uiHead: string
  /** The code close carried to the head across a rebase or a merge of the base, with the UI family owing nothing. */
  isRebased: boolean
  /** The lift verb's readiness at the head, empty when this run took no reading or it was refused. */
  ready: '' | Readiness
  /** Non-required checks the lift named as failed at the head, carried onto the READY line. */
  advisory: string[]
  unmatchedCount: number
  unmatchedHeading: string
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

/** One baseline line, kept as the strings it was written with. */
export interface Baseline {
  /** An `EvidenceState`, or empty on a line written before the field existed. */
  evidence: string
  head: string
  merges: string
  number: string
  /** Open pull requests this one conflicts with, comma-separated, or `none`. */
  overlaps: string
  prior: string
  /** The head READY reported at, or `none`, so a standing reading reports once. */
  ready: string
  resp: string
  stale: string
  state: string
  ui: string
  unmatched: string
}

// An open pass this old has nobody on it. A review and a follow-up push run well
// under an hour, so two hours sits past the slowest observed and inside a working
// session. A project whose workers run longer raises it here.
export const STALE_AFTER = 7200

// Pinned from `review-pr`, `review-address`, and `canon pr evidence`, which ship
// separately, so a heading added there breaks a test no check reaches across. The
// review pair serves only the fallback for a CLI predating `pr review-state`.
const REVIEW_HEADINGS = ['## Review', '## Review closed']
const REPLY_HEADINGS = [
  '## Review response',
  '## Rebase',
  '## Post-review findings',
]
// An evidence comment answers no review, so it stays out of the reply family
// and is excluded from the unmatched filter on its own.
const KNOWN_HEADINGS = [...REVIEW_HEADINGS, ...REPLY_HEADINGS, '## Evidence']

const firstLine = (body: null | string | undefined): string =>
  (body ?? '').split('\n')[0].replace(/\r$/, '')

const toEpoch = (stamp: null | string | undefined): null | number => {
  if (stamp === null || stamp === undefined) return null
  const ms = Date.parse(stamp)

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000)
}

const ageOf = (at: number, now: number): number => (at === 0 ? 0 : now - at)

/**
 * The count alone answers whether a reply is new to this script, which is not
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
 * absorbs: a worker inventing a new heading would otherwise reach this script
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
 * Branches on `source` rather than the exit, which a shell function wrapping
 * canon can flatten to zero. A refusal carries `reason` and no `source`, and
 * yields null, which sends the read to the fallback.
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
 * The fallback for a CLI predating the verb. Its submission stamps let a push
 * between a pass's read and its post land on a commit that pass never opened, and
 * it parses no marker, since a second reader of that format is the drift.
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
 * Reads the UI family off the verb's record, so the poll and the lift agree on
 * which head a close covers. A record with no `ui` object is a refusal or an
 * older CLI, and reads as unread, leaving the baseline's value standing.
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

/** The tip the verb read, empty on a refusal or an older CLI whose record names none. */
const headFromVerb = (record: unknown): string => {
  if (typeof record !== 'object' || record === null) return ''
  const { head } = record as Record<string, unknown>

  return typeof head === 'string' ? head : ''
}

/**
 * Whether the verb carried the code close across a rebase or a merge of the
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

/** Takes the first twelve fields and ignores the rest, so a short or padded line still reads. */
export const parseBaseline = (line: string): Baseline => {
  const fields = line.split(' ')

  return {
    evidence: fields[10] ?? '',
    head: fields[1] ?? '',
    merges: fields[4] ?? '',
    number: fields[0] ?? '',
    overlaps: fields[9] ?? '',
    prior: fields[2] ?? '',
    ready: fields[11] ?? '',
    resp: fields[3] ?? '',
    stale: fields[8] ?? '',
    state: fields[5] ?? '',
    ui: fields[7] ?? '',
    unmatched: fields[6] ?? '',
  }
}

/**
 * New fields append at the end, so every positional read of an older line still
 * lands. A field an older line never carried stays empty and is not written
 * back as a trailing space.
 */
export const formatBaseline = (entry: Baseline): string =>
  [
    entry.number,
    entry.head,
    entry.prior,
    entry.resp,
    entry.merges,
    entry.state,
    entry.unmatched,
    entry.ui,
    entry.stale,
    entry.overlaps,
    entry.evidence,
    entry.ready,
  ]
    .join(' ')
    .trimEnd()

const short = (head: string): string => head.slice(0, 7)

const listFiles = (files: string[]): string =>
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
 * An unread pull request keeps its line, so the GONE sweep does not read the gap
 * as a merge. Its heading is blanked unless it reads `reported` or `closed`, and
 * a kept `closed` stops the close printing again on the next read.
 */
export const carryForward = (old: Baseline): Baseline => ({
  ...old,
  state:
    old.state === 'reported' || old.state === 'closed' ? old.state : 'carried',
})

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * One JSON object per line across every page. The projection keeps stdout to the
 * fields read, since whole REST rows could overrun the spawn buffer. A failed
 * read and an unparsed line both return null, never an empty thread.
 */
const readRows = async (
  path: string,
  fields: string,
): Promise<null | Record<string, unknown>[]> => {
  const read = await runAsync('gh', [
    'api',
    '--paginate',
    `repos/{owner}/{repo}/${path}`,
    '--jq',
    `.[] | {${fields}} | @json`,
  ])
  if (!read.isOk) return null

  const rows: Record<string, unknown>[] = []
  for (const line of read.stdout.split('\n')) {
    if (line.trim() === '') continue
    const row = parseJson(line)
    if (typeof row !== 'object' || row === null) return null
    rows.push(row as Record<string, unknown>)
  }

  return rows
}

const text = (value: unknown): null | string =>
  typeof value === 'string' ? value : null

/**
 * The REST rows carry snake_case names, mapped onto the camelCase shape the
 * classifiers read. `commit_id` becomes `commit.oid`. A pending review has no
 * `submitted_at`, which maps to null.
 */
export const toReview = (row: Record<string, unknown>): Review => ({
  body: text(row.body),
  commit: { oid: text(row.commit_id) },
  submittedAt: text(row.submitted_at),
})

export const toComment = (row: Record<string, unknown>): Comment => ({
  body: text(row.body),
  createdAt: text(row.created_at),
})

/**
 * The thread through `canon pr thread`, which reads every page through the etag
 * store. Its record already carries camelCase names, and a refusal record or a
 * malformed one returns null. Undefined means no record printed, which is how a
 * binary older than the verb answers.
 */
const readThread = async (
  number: string,
): Promise<null | Payload | undefined> => {
  const record = verbRecord(
    (await runAsync('canon', ['pr', 'thread', number, '--json'])).stdout,
  )
  if (record === undefined) return undefined
  const { comments, reviews } = record
  if (!Array.isArray(reviews) || !Array.isArray(comments)) return null
  const rows = [...reviews, ...comments] as unknown[]
  if (rows.some((row) => typeof row !== 'object' || row === null)) return null

  return {
    comments: (comments as Record<string, unknown>[]).map((row) => ({
      body: text(row.body),
      createdAt: text(row.createdAt),
    })),
    reviews: (reviews as Record<string, unknown>[]).map((row) => ({
      body: text(row.body),
      commit: { oid: text(row.commitId) },
      submittedAt: text(row.submittedAt),
    })),
  }
}

/**
 * Two reads feed one payload, so either failing makes the pull request
 * unreadable rather than a thread missing half its rows. The direct `gh` read
 * runs only when the installed binary predates `canon pr thread`.
 */
const readPayload = async (number: string): Promise<null | Payload> => {
  const thread = await readThread(number)
  if (thread !== undefined) return thread

  const [reviews, comments] = await Promise.all([
    readRows(
      `pulls/${number}/reviews?per_page=100`,
      'body, commit_id, submitted_at',
    ),
    readRows(`issues/${number}/comments?per_page=100`, 'body, created_at'),
  ])
  if (reviews === null || comments === null) return null

  return { comments: comments.map(toComment), reviews: reviews.map(toReview) }
}

type Snapshot = { baseline: Baseline } | { row: Row }

/** What one pull request's reads produced, before the baseline is consulted. */
type Collected = { number: string; reason: string } | { row: Row }

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

const readHead = async (number: string): Promise<string> => {
  // The tip is authoritative, since the object lags the ref after a push.
  const record = parseJson(
    (await runAsync('canon', ['pr', 'head', number, '--json'])).stdout,
  )
  const tip =
    typeof record === 'object' && record !== null
      ? (record as Record<string, unknown>).tip
      : undefined

  if (typeof tip === 'string' && tip !== '') return tip

  const pull = await runAsync('gh', [
    'api',
    `repos/{owner}/{repo}/pulls/${number}`,
    '--jq',
    '.head.sha',
  ])

  return pull.isOk ? pull.stdout.trim() : ''
}

/**
 * `mergeable_state` reads unknown until GitHub computes it, which is when a poll
 * asks, so merge-tree answers locally. It exits non-zero on an unresolved ref as
 * well as a conflict, so both sides are checked first.
 */
const readMerges = async (
  number: string,
  head: string,
  ref: string,
): Promise<string> => {
  // Concurrent fetches would each rewrite FETCH_HEAD, which nothing here reads.
  await runAsync('git', [
    'fetch',
    '-q',
    '--no-write-fetch-head',
    'origin',
    `pull/${number}/head`,
  ])
  const [commit, base] = await Promise.all([
    runAsync('git', ['cat-file', '-e', `${head}^{commit}`]),
    runAsync('git', ['rev-parse', '--verify', '-q', ref]),
  ])
  if (!commit.isOk || !base.isOk) return 'unknown'

  return (await runAsync('git', ['merge-tree', '--write-tree', ref, head])).isOk
    ? 'clean'
    : 'conflict'
}

interface Written {
  forkPoint: string
  paths: string[]
}

const nonEmptyLines = (output: string): string[] =>
  output.split('\n').filter((line) => line !== '')

/**
 * Diffs against the fork point. `--no-renames` lists both sides of a rename,
 * since a base change to either is a change under the branch. An unresolved head
 * or base, which a fork or a deleted head leaves, reads as null.
 */
const readWritten = async (
  head: string,
  ref: string,
): Promise<null | Written> => {
  const forkPoint = await runAsync('git', ['merge-base', ref, head])
  if (!forkPoint.isOk) return null
  const point = forkPoint.stdout.trim()
  const diff = await runAsync('git', [
    'diff',
    '--name-only',
    '--no-renames',
    point,
    head,
  ])
  if (!diff.isOk) return null

  return { forkPoint: point, paths: nonEmptyLines(diff.stdout) }
}

/**
 * Re-testing after every base merge is a merge queue's cost without its
 * batching, so only a change to a written path makes it stale. The net diff is
 * read rather than the log, so a change the base reverted moves nothing.
 */
const readStale = async (
  written: null | Written,
  ref: string,
): Promise<{ files: string[]; stale: Staleness }> => {
  if (written === null) return { files: [], stale: 'unknown' }
  if (written.paths.length === 0) return { files: [], stale: 'fresh' }

  const moved = await runAsync('git', [
    '--literal-pathspecs',
    'diff',
    '--name-only',
    '--no-renames',
    written.forkPoint,
    ref,
    '--',
    ...written.paths,
  ])
  if (!moved.isOk) return { files: [], stale: 'unknown' }

  const files = nonEmptyLines(moved.stdout)

  return { files, stale: files.length > 0 ? 'stale' : 'fresh' }
}

export interface Overlap {
  files: string[]
  pair: readonly [string, string]
}

/**
 * Pairwise merge-tree grows with the square of open pull requests, so only a
 * pair sharing a written path is tested. Each pair comes lower number first,
 * which fixes the order its line and its baseline entry are read in.
 */
export const sharedPairs = (rows: Row[]): [Row, Row][] => {
  const readable = rows
    .filter((row) => row.paths !== null && row.paths.length > 0)
    .toSorted((a, b) => Number(a.number) - Number(b.number))
  const pairs: [Row, Row][] = []
  for (const [index, first] of readable.entries()) {
    const written = new Set(first.paths)
    for (const second of readable.slice(index + 1)) {
      if ((second.paths ?? []).some((path) => written.has(path))) {
        pairs.push([first, second])
      }
    }
  }

  return pairs
}

const partnersOf = (entry: Baseline | undefined): string[] =>
  entry === undefined || entry.overlaps === '' || entry.overlaps === 'none'
    ? []
    : entry.overlaps.split(',')

/**
 * A partner this run could not read keeps its place, so a pull request that
 * drops out of one run and returns does not report the same pair twice.
 */
export const overlapPartners = (
  number: string,
  overlaps: Overlap[],
  old: Baseline | undefined,
  carried: Set<string>,
): string => {
  const partners = new Set(
    overlaps.flatMap(({ pair: [first, second] }) =>
      first === number ? [second] : second === number ? [first] : [],
    ),
  )
  for (const partner of partnersOf(old)) {
    if (carried.has(partner)) partners.add(partner)
  }
  const sorted = [...partners].toSorted((a, b) => Number(a) - Number(b))

  return sorted.length === 0 ? 'none' : sorted.join(',')
}

/** A pair reports once, read off the lower-numbered side's baseline entry. */
export const overlapLines = (
  overlaps: Overlap[],
  known: Map<string, Baseline>,
): string[] =>
  overlaps
    .filter(
      ({ pair: [first, second] }) =>
        !partnersOf(known.get(first)).includes(second),
    )
    .map(
      ({ files, pair: [first, second] }) =>
        `OVERLAP   #${first} #${second} conflict on ${listFiles(files)}`,
    )

/**
 * The merge the second to land will make. merge-tree exits 1 on a conflict and
 * prints the tree then one path a line. Any other failure prints no tree, and
 * reads as null beside a clean merge, since neither names a file.
 */
const readOverlap = (first: string, second: string): null | string[] => {
  const merged = run('git', [
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    first,
    second,
  ])
  if (merged.isOk) return null
  const lines = nonEmptyLines(merged.stdout)
  if (lines.length < 2) return null

  return [...new Set(lines.slice(1))]
}

/**
 * Branches on `reason`, since the verb exits non-zero on a refusal it still
 * prints. `owed` holding only `preview` is the deploy wait rather than missing
 * proof, so it reads as settled, and any other record reads as unread.
 */
export const evidenceFromCheck = (record: unknown): '' | EvidenceState => {
  if (typeof record !== 'object' || record === null) return ''
  const { owed, reason, uncaptured } = record as Record<string, unknown>
  if (reason !== 'settled' && reason !== 'owed') return ''
  if (Array.isArray(uncaptured) && uncaptured.length > 0) return 'uncaptured'

  return Array.isArray(owed) && owed.includes('evidence') ? 'owed' : 'settled'
}

/** A settled reading at an unmoved head costs no read, so a settled wave adds none. */
export const needsEvidenceRead = (
  old: Baseline | undefined,
  head: string,
): boolean =>
  old === undefined || old.evidence !== 'settled' || old.head !== head

const readEvidence = async (
  number: string,
  isWanted: boolean,
): Promise<'' | EvidenceState> =>
  isWanted
    ? evidenceFromCheck(
        parseJson(
          (
            await runAsync('canon', [
              'pr',
              'evidence',
              number,
              '--check',
              '--json',
            ])
          ).stdout,
        ),
      )
    : ''

/**
 * Branches on `reason`, since the verb exits 1 on a refusal it still prints.
 * The lift gates CI on the required set, so `already-ready` reads `not` while it
 * names a check `running`. A failed read is unread, so it reprints nothing.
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

const namesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string')
    : []

interface LiftReading {
  ready: '' | Readiness
  advisory: string[]
}

/** Only a code close can be ready, and one reported at this head costs no second read. */
const readReadiness = async (
  number: string,
  head: string,
  heading: string,
  old: Baseline | undefined,
): Promise<LiftReading> => {
  if (heading !== 'closed' || old?.ready === head) {
    return { advisory: [], ready: '' }
  }
  const record = parseJson(
    (await runAsync('canon', ['pr', 'lift', number, '--check', '--json']))
      .stdout,
  )
  const advisory =
    typeof record === 'object' && record !== null
      ? namesOf((record as Record<string, unknown>).advisory)
      : []

  return { advisory, ready: readinessFromLift(record, head) }
}

const buildRow = async (
  number: string,
  payload: Payload,
  head: string,
  ref: string,
  old: Baseline | undefined,
): Promise<Row> => {
  const now = nowSeconds()
  const replies = replyState(payload.comments ?? [])
  const unmatched = unmatchedState(payload.comments ?? [])
  const [state, merges, evidence] = await Promise.all([
    runAsync('canon', ['pr', 'review-state', number, '--json']),
    readMerges(number, head, ref),
    readEvidence(number, needsEvidenceRead(old, head)),
  ])
  const record = parseJson(state.stdout)
  const scope = scopeFromVerb(record, now) ?? scopeFallback(payload, now)
  const written = merges === 'unknown' ? null : await readWritten(head, ref)
  const [stale, lift] = await Promise.all([
    readStale(written, ref),
    readReadiness(number, head, scope.state, old),
  ])

  return {
    age: scope.age,
    evidence,
    head,
    heading: scope.state,
    merges,
    number,
    passAt: scope.readAt,
    paths: written?.paths ?? null,
    prior: scope.commit,
    ready: lift.ready,
    advisory: lift.advisory,
    replyAt: replies.newestAt,
    resp: replies.count,
    stale: stale.stale,
    staleFiles: stale.files,
    ui: uiFromVerb(record),
    uiHead: headFromVerb(record),
    isRebased: rebasedFromVerb(record),
    unmatchedCount: unmatched.count,
    unmatchedHeading: unmatched.heading,
  }
}

const countSince =
  (number: string) =>
  (prior: string, head: string): number => {
    // A force-push leaves the prior commit unreachable, so an unresolved range counts zero.
    run('git', ['fetch', '-q', 'origin', `pull/${number}/head`])
    const log = run('git', ['log', '--oneline', `${prior}..${head}`])

    return log.isOk ? log.stdout.split('\n').filter((l) => l !== '').length : 0
  }

const LIFT_STANDING: Record<
  string,
  Pick<Baseline, 'merges' | 'stale'> | undefined
> = {
  'standing-conflict': { merges: 'conflict', stale: 'unknown' },
  'standing-stale': { merges: 'clean', stale: 'stale' },
  'standing-unknown': { merges: 'unknown', stale: 'unknown' },
}

/**
 * The lift's standing read, so the lift and this check answer from one
 * authority. Null when the record names no head or no standing gate, as a ready
 * or closed pull request and a binary with no `pr lift` leave it.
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

/**
 * Reads at call time and writes nothing, since a sibling merging after the last
 * run would leave the baseline claiming clear. The lift verb's reading comes
 * first, and the read below is the fallback for an older binary.
 */
const check = async (number: string): Promise<number> => {
  // The verb exits 1 on any refused gate and still prints its record.
  const lifted = standingFromLift(
    parseJson(run('canon', ['pr', 'lift', number, '--check', '--json']).stdout),
  )
  if (lifted !== null) {
    console.log(standingLine({ ...lifted, number }))

    return 0
  }
  const ref = baseRef()
  run('git', ['fetch', '-q', 'origin', baseBranch(ref)])
  const head = await readHead(number)
  if (head === '') {
    console.error(
      `poll: #${number} returned no head, so nothing is known about it`,
    )

    return 1
  }
  const merges = await readMerges(number, head, ref)
  const written = merges === 'unknown' ? null : await readWritten(head, ref)
  console.log(
    standingLine({
      head,
      merges,
      number,
      stale: (await readStale(written, ref)).stale,
    }),
  )

  return 0
}

/** Pull requests read at once, which keeps a wave under GitHub's burst limit. */
const READ_POOL = 4

interface PollRun {
  /** Lines for stdout, the state lines and the closing `No movement.` */
  readonly out: string[]
  /** `poll:` lines for stderr, each a read that failed. */
  readonly err: string[]
  readonly isChanged: boolean
  readonly status: number
}

/**
 * The open pull request numbers through `canon pr list`, null when the list
 * could not be read. The direct `gh` read runs only when the installed binary
 * predates the verb, since an abort there would silence every pass.
 */
const readOpenNumbers = (): null | string[] => {
  const read = readOpenPulls()
  if (read.kind === 'refused') return null
  if (read.kind === 'read') return read.pulls.map((pull) => String(pull.number))

  const listed = run('gh', [
    'api',
    '--paginate',
    'repos/{owner}/{repo}/pulls?state=open&per_page=100',
    '--jq',
    '.[].number',
  ])

  return listed.isOk ? listed.stdout.split(/\s+/).filter((n) => n !== '') : null
}

/**
 * One classification pass. It writes the baseline only when `record` holds,
 * so a run made to time or inspect the board leaves the next run's view intact.
 */
const pollOnce = async (
  root: string,
  { record }: { record: boolean },
): Promise<PollRun> => {
  const out: string[] = []
  const err: string[] = []

  // Per-machine mutable state, so it stays in gitignored scratch.
  const stateDir = join(root, '.canon', 'tmp', 'pr', 'poll')
  const statePath = join(stateDir, 'baseline.txt')
  const previous = (
    existsSync(statePath) ? readFileSync(statePath, 'utf8') : ''
  )
    .split('\n')
    .filter((line) => line !== '')
    .map(parseBaseline)

  const ref = baseRef()
  const base = baseBranch(ref)
  const known = new Map<string, Baseline>()
  for (const entry of previous) {
    if (!known.has(entry.number)) known.set(entry.number, entry)
  }

  run('git', ['fetch', '-q', 'origin', base])

  // A failed list would report every tracked pull request GONE, so the run aborts.
  const numbers = readOpenNumbers()
  if (numbers === null) {
    err.push(
      'poll: the open pull request list could not be read',
      'poll: nothing is classified this run and the baseline is unchanged',
    )

    return { err, isChanged: false, out, status: 1 }
  }

  const collected = await mapPool(
    numbers,
    READ_POOL,
    async (number): Promise<Collected> => {
      // A failed read returns null, since an empty thread would look the same.
      const [payload, head] = await Promise.all([
        readPayload(number),
        readHead(number),
      ])
      if (payload === null) return { number, reason: 'could not be read' }
      if (head === '') return { number, reason: 'returned no head' }

      return {
        row: await buildRow(number, payload, head, ref, known.get(number)),
      }
    },
  )

  const snapshots: Snapshot[] = []
  for (const item of collected) {
    if ('row' in item) {
      snapshots.push({ row: item.row })
      continue
    }
    const old = known.get(item.number)
    if (old === undefined) {
      err.push(
        `poll: #${item.number} ${item.reason}, and it has no last known state, so it goes unclassified`,
      )
      continue
    }
    err.push(
      `poll: #${item.number} ${item.reason}, so it keeps its last known state and goes unclassified`,
    )
    snapshots.push({ baseline: carryForward(old) })
  }

  const rows = snapshots.flatMap((snapshot) =>
    'row' in snapshot ? [snapshot.row] : [],
  )
  const carried = new Set(
    snapshots.flatMap((snapshot) =>
      'baseline' in snapshot ? [snapshot.baseline.number] : [],
    ),
  )
  const overlaps = sharedPairs(rows).flatMap(([first, second]) => {
    const files = readOverlap(first.head, second.head)

    return files === null
      ? []
      : [{ files, pair: [first.number, second.number] as const }]
  })

  let isChanged = false
  const final: string[] = []
  const seen = new Set<string>()
  for (const snapshot of snapshots) {
    if ('baseline' in snapshot) {
      seen.add(snapshot.baseline.number)
      final.push(formatBaseline(snapshot.baseline))
      continue
    }

    const { row } = snapshot
    seen.add(row.number)
    const old = known.get(row.number)
    const result = classify(row, old, {
      base,
      countSince: countSince(row.number),
    })
    out.push(...result.lines)
    if (result.isChanged) isChanged = true
    final.push(
      formatBaseline({
        ...result.baseline,
        overlaps: overlapPartners(row.number, overlaps, old, carried),
      }),
    )
  }

  for (const line of overlapLines(overlaps, known)) {
    out.push(line)
    isChanged = true
  }

  for (const entry of previous) {
    if (seen.has(entry.number)) continue
    out.push(`GONE      #${entry.number} merged or closed`)
    isChanged = true
  }

  if (record) {
    mkdirSync(stateDir, { recursive: true })
    writeFileSync(statePath, final.map((line) => `${line}\n`).join(''))
  }

  return { err, isChanged, out, status: 0 }
}

/** The gap between reads in a wait, the interval the scheduled prompt used. */
const DEFAULT_EVERY_S = 180

/** A flag's value in seconds, null when absent and NaN when not positive. */
const seconds = (args: string[], flag: string): null | number => {
  const at = args.indexOf(flag)
  if (at === -1) return null
  const value = Number(args[at + 1])

  return Number.isFinite(value) && value > 0 ? value : Number.NaN
}

const print = (result: PollRun): void => {
  for (const line of result.err) console.error(line)
  for (const line of result.out) console.log(line)
}

// The lines that route to an act. Any other line is held in a wait and printed
// with the next exit, since a wake over one costs a turn that does nothing.
const ACTIONABLE = [
  'READY',
  'CONFLICT',
  'STALE',
  'OVERLAP',
  'EVIDENCE',
  'UI-CLOSED',
  'CODE-CLOSED',
  'UNMATCHED',
  'poll:',
]

/** Matches the token before the first space, so `STALE` never matches `UI-STALE`. */
export const isActionable = (line: string): boolean =>
  ACTIONABLE.includes(line.split(/\s+/)[0])

/**
 * Held lines are movement the baseline already took, so a wait stopped before
 * it printed them would lose them. They sit beside the baseline until a run prints them.
 */
const heldPath = (root: string): string =>
  join(root, '.canon', 'tmp', 'pr', 'poll', 'held.txt')

const readHeld = (root: string): string[] =>
  existsSync(heldPath(root))
    ? readFileSync(heldPath(root), 'utf8')
        .split('\n')
        .filter((line) => line !== '')
    : []

const writeHeld = (root: string, lines: string[]): void => {
  mkdirSync(dirname(heldPath(root)), { recursive: true })
  writeFileSync(heldPath(root), lines.map((line) => `${line}\n`).join(''))
}

/** The count of lines an exit carries that ended no wait, printed only when above zero. */
export const heldLine = (lines: string[]): string[] => {
  const held = lines.filter((line) => !isActionable(line)).length

  return held === 0 ? [] : [`HELD      ${held} line(s) above ended no wait`]
}

const main = async (args: string[]): Promise<number> => {
  const root = mainRoot()
  if (root === null) {
    console.error('poll: not a git repository, so nothing is classified')

    return 1
  }

  if (args[0] === '--check') return check(args[1] ?? '')

  const record = !args.includes('--no-record')
  const wait = seconds(args, '--wait')
  const every = seconds(args, '--every') ?? DEFAULT_EVERY_S
  if (Number.isNaN(wait) || Number.isNaN(every)) {
    console.error('poll: --wait and --every take a positive number of seconds')

    return 1
  }

  if (wait === null) {
    const held = readHeld(root)
    const result = await pollOnce(root, { record })
    print({ ...result, out: [...held, ...result.out] })
    if (record) rmSync(heldPath(root), { force: true })
    if (result.status === 0 && !result.isChanged && held.length === 0) {
      console.log('No movement.')
    }

    return result.status
  }

  // Only an actionable line ends early, and a failed read holds to the cap rather than ending it.
  const deadline = Date.now() + wait * 1000
  const failed = new Set<string>()
  const carried: string[] = readHeld(root)
  const settle = (): void => {
    if (record) rmSync(heldPath(root), { force: true })
  }
  for (;;) {
    const result = await pollOnce(root, { record })
    for (const line of result.err) failed.add(line)
    if (result.status === 0) carried.push(...result.out)
    if (result.status === 0 && carried.some(isActionable)) {
      print({
        ...result,
        err: [...failed],
        out: [...carried, ...heldLine(carried)],
      })
      settle()

      return 0
    }
    if (record && carried.length > 0) writeHeld(root, carried)
    // An early exit is a re-arm the orchestrator spends a turn on, whatever `--every` says.
    const left = deadline - Date.now()
    if (left <= 0) {
      for (const line of failed) console.error(line)
      // Held lines are movement the baseline already took, so the cap prints them whatever the last read did.
      for (const line of [...carried, ...heldLine(carried)]) console.log(line)
      settle()
      if (result.status !== 0) return result.status
      if (carried.length === 0) console.log('No movement.')

      return 0
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(every * 1000, left)),
    )
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2))
