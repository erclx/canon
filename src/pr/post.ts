import { type BodyScan, scanBody } from '@/labels/body-scan'
import {
  type LinkedPost,
  linkPost,
  namesIn,
  type PostFacts,
} from '@/pr/post-links'

/** Why the verb published nothing it can vouch for. */
export type PostRefusal =
  | 'bad-input'
  | 'scan-failed'
  | 'no-pull'
  | 'pin-refused'
  | 'post-failed'

/** What one write creates or replaces. */
export type PostTarget =
  | { readonly kind: 'comment' }
  | { readonly kind: 'review'; readonly commit?: string }
  | { readonly kind: 'edit-comment'; readonly id: number }
  | { readonly kind: 'edit-review'; readonly id: number }

export interface Posted {
  readonly id: number
  readonly url: string
}

/**
 * How a write ended. `refused` means GitHub answered no, so nothing landed, and
 * `unconfirmed` means no answer came back, so it may have.
 */
export type WriteOutcome =
  | { readonly kind: 'sent'; readonly posted: Posted }
  | {
      readonly kind: 'refused'
      readonly status?: number
      readonly detail: string
    }
  | { readonly kind: 'unconfirmed'; readonly detail: string }

/** A read ahead of the write. `absent` is GitHub's 404, which no retry changes. */
export type PostRead<T> =
  | { readonly kind: 'read'; readonly value: T }
  | { readonly kind: 'absent' }
  | { readonly kind: 'failed'; readonly detail: string }

export interface PostPull {
  /** The head commit. */
  readonly head: string
  /** The repository's web address, absent when GitHub's answer held none. */
  readonly repoUrl?: string
}

export interface PostedComment {
  /** The number of the thread the comment sits on. */
  readonly thread: number
  readonly createdAt?: string
}

/** Everything the verb reads or writes, injected so every refusal runs without a network. */
export interface PostApi {
  readPull(): Promise<PostRead<PostPull>>
  readComment(id: number): Promise<PostRead<PostedComment>>
  /** The full sha of a commit GitHub knows by this word. */
  readCommit(word: string): Promise<PostRead<string>>
  /** Every path the pull request changed. */
  readChanged(): Promise<PostRead<PostFacts['changed']>>
  /** The reviews the posting account wrote, since anyone can review a public repository. */
  readReviews(): Promise<PostRead<PostFacts['reviews']>>
  /** The comments the posting account wrote. */
  readComments(): Promise<PostRead<PostFacts['comments']>>
  write(target: PostTarget, body: string): Promise<WriteOutcome>
}

export interface PostOptions {
  readonly number: number
  /** The file's text, read once by the caller and scanned as written. */
  readonly body: string
  readonly target: PostTarget
}

interface RefusedPost {
  readonly isOk: false
  readonly reason: PostRefusal
  readonly scan: BodyScan
  readonly detail?: string
  /** True only when a failed write got no answer, so the thread may hold it. */
  readonly mayHaveLanded: boolean
}

interface SentPost extends Posted {
  readonly isOk: true
  readonly reason: 'posted' | 'edited'
  readonly scan: BodyScan
  /** How many names went out as links. */
  readonly linked: number
  /** Why the text went out with no link added, when a read for one failed. */
  readonly linkFailure?: string
}

export type PostRecord = SentPost | RefusedPost

const UNPROCESSABLE = 422
const NOT_FOUND = 404

/** The most characters GitHub takes in one comment or review. */
const MAX_BODY = 65_536

/** Stands in for a read the text did not need. */
const NOTHING: PostRead<never[]> = { kind: 'read', value: [] }

interface LinkedBody extends LinkedPost {
  readonly failure?: string
}

/**
 * The text with its links, or as written when a read fails or the links would
 * carry it past GitHub's limit, since a link is never worth the post. Each read
 * runs only when the text names something it settles.
 */
async function addLinks(
  api: PostApi,
  number: number,
  body: string,
  repoUrl: string | undefined,
  answeredBy: string | undefined,
): Promise<LinkedBody> {
  const names = namesIn(body)
  const needsRead =
    names.commits.length > 0 ||
    names.hasFindings ||
    names.hasFiles ||
    names.hasResponse
  if (!needsRead) return { body, linked: 0 }
  if (repoUrl === undefined) {
    const failure = 'The pull request carried no web address.'
    return { body, linked: 0, failure }
  }

  const [commits, changed, reviews, comments] = await Promise.all([
    Promise.all(
      names.commits.map(async (word) => ({
        word,
        read: await api.readCommit(word),
      })),
    ),
    names.hasFiles || names.hasFindings ? api.readChanged() : NOTHING,
    names.hasFindings ? api.readReviews() : NOTHING,
    names.hasResponse ? api.readComments() : NOTHING,
  ])

  const failed = [
    ...commits.map(({ read }) => read),
    changed,
    reviews,
    comments,
  ].find((read) => read.kind === 'failed')
  if (failed?.kind === 'failed') {
    return { body, linked: 0, failure: failed.detail }
  }

  const linked = linkPost(body, {
    repoUrl,
    number,
    commits: new Map(
      commits.flatMap(({ word, read }) =>
        read.kind === 'read' ? [[word, read.value] as const] : [],
      ),
    ),
    changed: changed.kind === 'read' ? changed.value : [],
    reviews: reviews.kind === 'read' ? reviews.value : [],
    comments: comments.kind === 'read' ? comments.value : [],
    ...(answeredBy !== undefined && { answeredBy }),
  })
  if (linked.body.length > MAX_BODY) {
    const failure = "The links would carry the text past GitHub's limit."
    return { body, linked: 0, failure }
  }
  return linked
}

/**
 * Scans one body and sends that string with its links added, so nothing else
 * can change between the check and the post. The write runs once whatever it answers, since a second
 * one after a timeout would publish the text twice.
 */
export async function post(
  api: PostApi,
  opts: PostOptions,
): Promise<PostRecord> {
  const { number, body, target } = opts
  const scan = scanBody({ title: '', body, headRefName: '' })
  const refuse = (
    reason: PostRefusal,
    detail?: string,
    mayHaveLanded = false,
  ): RefusedPost => ({
    isOk: false,
    reason,
    scan,
    mayHaveLanded,
    ...(detail !== undefined && { detail }),
  })

  if (body.trim() === '') return refuse('bad-input', 'The body file is empty.')
  if (!scan.isPublishable) return refuse('scan-failed')

  // GitHub takes a comment on an issue through the same endpoint, so the number is read as a pull request first.
  const pull = await api.readPull()
  if (pull.kind === 'absent') return refuse('no-pull')
  if (pull.kind === 'failed') return refuse('post-failed', pull.detail)

  // A comment's edit endpoint carries no number, so a mistyped id would replace text on another thread.
  let answeredBy: string | undefined
  if (target.kind === 'edit-comment') {
    const comment = await api.readComment(target.id)
    if (comment.kind === 'failed') return refuse('post-failed', comment.detail)
    if (comment.kind === 'absent' || comment.value.thread !== number) {
      return refuse('bad-input', notHere('comment', target.id, number))
    }
    answeredBy = comment.value.createdAt
  }

  const { repoUrl } = pull.value
  const linking = await addLinks(api, number, body, repoUrl, answeredBy)
  const outcome = await api.write(target, linking.body)
  if (outcome.kind === 'sent') {
    const isEdit =
      target.kind === 'edit-comment' || target.kind === 'edit-review'
    return {
      isOk: true,
      reason: isEdit ? 'edited' : 'posted',
      ...outcome.posted,
      scan,
      linked: linking.linked,
      ...(linking.failure !== undefined && { linkFailure: linking.failure }),
    }
  }
  if (outcome.kind === 'unconfirmed') {
    return refuse('post-failed', outcome.detail, true)
  }
  if (target.kind === 'edit-review' && outcome.status === NOT_FOUND) {
    return refuse('bad-input', notHere('review', target.id, number))
  }
  // A 422 also answers other bad posts, and a pin on the live head is one GitHub cannot refuse as gone.
  const isPinRefused =
    target.kind === 'review' &&
    target.commit !== undefined &&
    target.commit !== pull.value.head &&
    outcome.status === UNPROCESSABLE
  return refuse(isPinRefused ? 'pin-refused' : 'post-failed', outcome.detail)
}

function notHere(what: string, id: number, number: number): string {
  return `No ${what} ${id} sits on pull request #${number}.`
}
