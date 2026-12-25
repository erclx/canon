import { type BodyScan, scanBody } from '@/labels/body-scan'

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

/** Everything the verb reads or writes, injected so every refusal runs without a network. */
export interface PostApi {
  /** The pull request's head commit. */
  readHead(): Promise<PostRead<string>>
  /** The number of the thread an issue comment sits on. */
  readCommentThread(id: number): Promise<PostRead<number>>
  write(target: PostTarget, body: string): Promise<WriteOutcome>
}

export interface PostOptions {
  readonly number: number
  /** The file's text, read once by the caller and sent as scanned. */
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
}

export type PostRecord = SentPost | RefusedPost

const UNPROCESSABLE = 422
const NOT_FOUND = 404

/**
 * Scans one body and sends that same string, so nothing can change between the
 * check and the post. The write runs once whatever it answers, since a second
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
  const head = await api.readHead()
  if (head.kind === 'absent') return refuse('no-pull')
  if (head.kind === 'failed') return refuse('post-failed', head.detail)

  // A comment's edit endpoint carries no number, so a mistyped id would replace text on another thread.
  if (target.kind === 'edit-comment') {
    const thread = await api.readCommentThread(target.id)
    if (thread.kind === 'failed') return refuse('post-failed', thread.detail)
    if (thread.kind === 'absent' || thread.value !== number) {
      return refuse('bad-input', notHere('comment', target.id, number))
    }
  }

  const outcome = await api.write(target, body)
  if (outcome.kind === 'sent') {
    const isEdit =
      target.kind === 'edit-comment' || target.kind === 'edit-review'
    return {
      isOk: true,
      reason: isEdit ? 'edited' : 'posted',
      ...outcome.posted,
      scan,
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
    target.commit !== head.value &&
    outcome.status === UNPROCESSABLE
  return refuse(isPinRefused ? 'pin-refused' : 'post-failed', outcome.detail)
}

function notHere(what: string, id: number, number: number): string {
  return `No ${what} ${id} sits on pull request #${number}.`
}
