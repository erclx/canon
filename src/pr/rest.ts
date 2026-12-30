/**
 * The REST shapes `canon pr` reads a pull request through, and the one boundary
 * where pulls, reviews, and issue-comments payloads meet the field names the
 * rest of `src/pr/` was written against.
 */
import type { ReviewRow } from '@/pr/review-scope'
import { type DiffFile, isMarkedReply, type ReviewThread } from '@/pr/threads'

/** One row of `repos/{owner}/{repo}/pulls/<n>` or of the pulls listing. */
export interface RestPull {
  readonly number?: number
  readonly html_url?: string
  readonly title?: string
  readonly body?: string | null
  readonly head?: {
    readonly ref?: string
    readonly sha?: string
    /** Null when the fork the head lived in was deleted. */
    readonly repo?: { readonly full_name?: string } | null
  }
  readonly base?: {
    readonly ref?: string
    readonly repo?: { readonly full_name?: string }
  }
  readonly mergeable_state?: string
  readonly state?: string
  /** Null on a pull request that has not merged. */
  readonly merged_at?: string | null
  /** The squash commit once merged, and a test merge of the open branch before that. */
  readonly merge_commit_sha?: string | null
  readonly draft?: boolean
  readonly labels?: readonly { readonly name?: string }[]
  readonly user?: { readonly type?: string }
  /** How the author stands to the repository, such as `OWNER` or `NONE`. */
  readonly author_association?: string
  readonly node_id?: string
}

/** One row of `repos/{owner}/{repo}/pulls/<n>/reviews`. */
export interface RestReview {
  /** The id the update call `pulls/<n>/reviews/<id>` names. */
  readonly id?: number
  readonly body?: string | null
  readonly commit_id?: string | null
  readonly submitted_at?: string | null
  readonly state?: string | null
}

/** One row of `repos/{owner}/{repo}/issues/<n>/comments`. */
export interface RestComment {
  readonly html_url?: string
  readonly body?: string | null
}

/** One row of `repos/{owner}/{repo}/pulls/<n>/commits`, which GitHub cuts at 250. */
export interface RestCommit {
  readonly commit?: { readonly message?: string } | null
  /** Null when the commit's email belongs to no GitHub account. */
  readonly author?: { readonly login?: string } | null
  /** Who last wrote the commit, which an amend changes and `author` does not. */
  readonly committer?: { readonly login?: string } | null
  /** Two or more on a merge commit. */
  readonly parents?: readonly unknown[] | null
}

/** One row of `repos/{owner}/{repo}/pulls/<n>/comments`, where threads are listed flat. */
export interface RestInline {
  readonly id: number
  readonly pull_request_review_id: number | null
  /** The comment that opened the thread, null on that comment itself. */
  readonly in_reply_to_id: number | null
  readonly path: string
  /** Null once a push changed the line, while the original fields never move. */
  readonly line: number | null
  readonly start_line: number | null
  readonly original_line: number | null
  readonly original_start_line: number | null
  readonly body: string | null
  readonly html_url: string | null
  readonly created_at: string | null
  readonly user: { readonly login?: string } | null
}

/** The fields of `RestInline`, for a listing cut to them. */
export const INLINE_FIELDS = [
  'id',
  'pull_request_review_id',
  'in_reply_to_id',
  'path',
  'line',
  'start_line',
  'original_line',
  'original_start_line',
  'body',
  'html_url',
  'created_at',
  'user',
] as const satisfies readonly (keyof RestInline)[]

/** One file of `repos/{owner}/{repo}/compare/<base>...<commit>`. */
export interface RestCompareFile {
  readonly filename: string
  /** Absent on a binary file and on a diff too large to list. */
  readonly patch?: string | null
}

/** The head branch, reported head, and base of the pull request a caller named. */
export interface PullIdentity {
  readonly number: number | undefined
  readonly branch: string
  readonly head?: string
  readonly base?: string
  readonly mergeState?: string
  readonly body?: string
}

export type BranchPull =
  | { readonly kind: 'found'; readonly number: number }
  | {
      readonly kind: 'refused'
      readonly reason: 'gh-failed' | 'ambiguous-pull'
    }

/**
 * Spells `mergeable_state` the way GraphQL's `mergeStateStatus` spells it, a
 * case change. `unknown` stays `UNKNOWN`, which `withMergeState` reads as not
 * conflicted while GitHub computes the state lazily.
 */
export function mergeStateOf(state: string | undefined): string | undefined {
  return state === undefined || state === '' ? undefined : state.toUpperCase()
}

export function identityOf(row: RestPull): PullIdentity {
  const mergeState = mergeStateOf(row.mergeable_state)
  return {
    number: row.number,
    branch: row.head?.ref ?? '',
    ...(row.head?.sha !== undefined && { head: row.head.sha }),
    ...(row.base?.ref !== undefined && { base: row.base.ref }),
    ...(mergeState !== undefined && { mergeState }),
    ...(typeof row.body === 'string' && { body: row.body }),
  }
}

/**
 * The one open pull request a branch carries. Two open pull requests on one head
 * against different bases refuse rather than resolving to the first, since the
 * listing's order says nothing about which one the caller meant.
 */
export function selectBranchPull(rows: readonly RestPull[]): BranchPull {
  const numbers = rows
    .map((row) => row.number)
    .filter((number): number is number => number !== undefined)
  if (numbers.length > 1) return { kind: 'refused', reason: 'ambiguous-pull' }
  const [number] = numbers
  return number === undefined
    ? { kind: 'refused', reason: 'gh-failed' }
    : { kind: 'found', number }
}

/**
 * A pending review carries no `submitted_at`, which reads as null the way the
 * GraphQL listing reported it.
 */
export function reviewRowOf(review: RestReview): ReviewRow {
  return {
    body: review.body ?? '',
    commit:
      review.commit_id === undefined || review.commit_id === null
        ? null
        : { oid: review.commit_id },
    submittedAt: review.submitted_at ?? null,
    ...(typeof review.state === 'string' && { state: review.state }),
  }
}

/** `html_url` ends in the same `#issuecomment-<id>` anchor GraphQL's `url` did. */
export function commentRowOf(comment: RestComment): {
  readonly url?: string
  readonly body: string
} {
  return {
    ...(comment.html_url !== undefined && { url: comment.html_url }),
    body: comment.body ?? '',
  }
}

/** A thread as its rows list it, the replies in the listing's order, oldest first. */
export interface InlineThread {
  readonly root: RestInline
  readonly replies: readonly RestInline[]
}

/** Groups the flat listing by the comment that opened each thread. */
export function inlineThreadsOf(rows: readonly RestInline[]): InlineThread[] {
  const replies = new Map<number, RestInline[]>()
  for (const row of rows) {
    if (row.in_reply_to_id === null) continue
    const group = replies.get(row.in_reply_to_id) ?? []
    replies.set(row.in_reply_to_id, [...group, row])
  }
  return rows
    .filter((row) => row.in_reply_to_id === null)
    .map((root) => ({ root, replies: replies.get(root.id) ?? [] }))
}

/** A thread `login` opened on a line, or nothing for another's thread or one on a whole file. */
export function reviewThreadOf(
  { root, replies }: InlineThread,
  login: string,
): ReviewThread | undefined {
  const last = root.original_line
  if (root.user?.login !== login || last === null) return undefined
  return {
    id: root.id,
    review: root.pull_request_review_id ?? 0,
    path: root.path,
    first: root.original_start_line ?? last,
    last,
    body: root.body ?? '',
    createdAt: root.created_at ?? '',
    replies: replies.map((reply) => ({
      id: reply.id,
      body: reply.body ?? '',
      createdAt: reply.created_at ?? '',
      isResponse:
        reply.user?.login === login && isMarkedReply(reply.body ?? ''),
    })),
  }
}

export function diffFileOf({ filename, patch }: RestCompareFile): DiffFile {
  return { path: filename, ...(typeof patch === 'string' && { patch }) }
}
