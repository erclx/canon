import { saysNothing } from '@/pr/evidence'
import type { WriteOutcome } from '@/pr/post'

/** The two comments `canon pr evidence` owns on a pull request. */
export type EvidenceCommentName = 'preview' | 'evidence'

export type EvidenceWrite = { readonly comment: EvidenceCommentName } & (
  | { readonly action: 'create'; readonly body: string }
  | { readonly action: 'edit'; readonly id: number; readonly body: string }
  | { readonly action: 'delete'; readonly id: number }
)

/** A finished render beside the id of each marked comment already up. */
export interface RenderedEvidence {
  readonly body: string
  /** Absent when there is no link to show. */
  readonly previewBody?: string
  readonly commentId?: number
  readonly previewCommentId?: number
}

function upsert(
  comment: EvidenceCommentName,
  body: string,
  id: number | undefined,
): EvidenceWrite {
  return id === undefined
    ? { comment, action: 'create', body }
    : { comment, action: 'edit', id, body }
}

/**
 * The writes that bring both comments to the render, the preview first so a new
 * pair puts the links above the pictures.
 */
export function evidenceWrites({
  body,
  previewBody,
  commentId,
  previewCommentId,
}: RenderedEvidence): EvidenceWrite[] {
  const writes: EvidenceWrite[] = []
  if (previewBody !== undefined) {
    writes.push(upsert('preview', previewBody, previewCommentId))
  } else if (previewCommentId !== undefined) {
    writes.push({ comment: 'preview', action: 'delete', id: previewCommentId })
  }
  // An empty render has nothing to compare, so it only ever replaces a fuller one.
  if (commentId !== undefined || !saysNothing(body)) {
    writes.push(upsert('evidence', body, commentId))
  }
  return writes
}

/** What one comment write left behind, with no address after a delete. */
export interface LandedWrite {
  readonly action: EvidenceWrite['action']
  readonly id: number
  readonly url?: string
}

export interface FailedWrite {
  readonly action: EvidenceWrite['action']
  /** Absent on a create, which had no comment to name. */
  readonly id?: number
  readonly detail: string
  /** Set when no answer came back, so the write may be up. */
  readonly mayHaveLanded: boolean
}

export interface SentEvidence {
  readonly posted: Partial<Record<EvidenceCommentName, LandedWrite>>
  readonly failed: Partial<Record<EvidenceCommentName, FailedWrite>>
}

/**
 * Sends each write once, in order. A failed preview does not hold the evidence
 * back, since a missing link costs a reader less than missing pictures.
 */
export async function sendEvidence(
  writes: readonly EvidenceWrite[],
  send: (
    write: EvidenceWrite,
  ) => Promise<WriteOutcome | { readonly kind: 'deleted' }>,
): Promise<SentEvidence> {
  const posted: Partial<Record<EvidenceCommentName, LandedWrite>> = {}
  const failed: Partial<Record<EvidenceCommentName, FailedWrite>> = {}
  for (const write of writes) {
    const { comment, action } = write
    const named = action === 'create' ? {} : { id: write.id }
    const outcome = await send(write)
    if (outcome.kind === 'sent') {
      posted[comment] = { action, ...outcome.posted }
    } else if (outcome.kind === 'deleted') {
      if (action === 'delete') posted[comment] = { action, id: write.id }
    } else {
      failed[comment] = {
        action,
        ...named,
        detail: outcome.detail,
        mayHaveLanded: outcome.kind === 'unconfirmed',
      }
    }
  }
  return { posted, failed }
}
