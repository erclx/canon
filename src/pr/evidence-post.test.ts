import { describe, expect, it, vi } from 'vitest'
import { renderEvidenceBody } from '@/pr/evidence'
import {
  evidenceWrites,
  type EvidenceWrite,
  sendEvidence,
} from '@/pr/evidence-post'

const HEAD = 'a'.repeat(40)
const BODY = '## Evidence\n\npictures\n'
const PREVIEW = '## Preview\n\nlinks\n'

describe('evidenceWrites', () => {
  it('should create both comments, the preview first, when neither is up', () => {
    expect(evidenceWrites({ body: BODY, previewBody: PREVIEW })).toEqual([
      { comment: 'preview', action: 'create', body: PREVIEW },
      { comment: 'evidence', action: 'create', body: BODY },
    ])
  })

  it('should edit both comments in place when both are up', () => {
    const writes = evidenceWrites({
      body: BODY,
      previewBody: PREVIEW,
      commentId: 11,
      previewCommentId: 12,
    })

    expect(writes).toEqual([
      { comment: 'preview', action: 'edit', id: 12, body: PREVIEW },
      { comment: 'evidence', action: 'edit', id: 11, body: BODY },
    ])
  })

  it('should delete a preview comment with no link left to show', () => {
    const writes = evidenceWrites({
      body: BODY,
      commentId: 11,
      previewCommentId: 12,
    })

    expect(writes[0]).toEqual({ comment: 'preview', action: 'delete', id: 12 })
  })

  it('should leave the preview alone when there is no link and no comment', () => {
    expect(evidenceWrites({ body: BODY })).toEqual([
      { comment: 'evidence', action: 'create', body: BODY },
    ])
  })

  describe('a render that only says nothing is on this head', () => {
    const empty = renderEvidenceBody([], 'o/r', HEAD, HEAD)

    it('should never open a comment', () => {
      expect(evidenceWrites({ body: empty })).toEqual([])
    })

    it('should edit the comment that is there', () => {
      expect(evidenceWrites({ body: empty, commentId: 11 })).toEqual([
        { comment: 'evidence', action: 'edit', id: 11, body: empty },
      ])
    })
  })
})

describe('sendEvidence', () => {
  const create: EvidenceWrite[] = [
    { comment: 'preview', action: 'create', body: PREVIEW },
    { comment: 'evidence', action: 'create', body: BODY },
  ]

  it('should report the act, the id, and the address of each comment', async () => {
    const sent = await sendEvidence(create, async ({ comment }) => ({
      kind: 'sent',
      posted: { id: comment === 'preview' ? 12 : 11, url: `u/${comment}` },
    }))

    expect(sent).toEqual({
      posted: {
        preview: { action: 'create', id: 12, url: 'u/preview' },
        evidence: { action: 'create', id: 11, url: 'u/evidence' },
      },
      failed: {},
    })
  })

  it('should report a delete by its id, with no address', async () => {
    const sent = await sendEvidence(
      [{ comment: 'preview', action: 'delete', id: 12 }],
      async () => ({ kind: 'deleted' }),
    )

    expect(sent.posted).toEqual({ preview: { action: 'delete', id: 12 } })
  })

  it('should keep the preview that landed and name the evidence that did not', async () => {
    const sent = await sendEvidence(create, async ({ comment }) =>
      comment === 'preview'
        ? { kind: 'sent', posted: { id: 12, url: 'u/preview' } }
        : { kind: 'refused', status: 403, detail: 'no' },
    )

    expect(sent).toEqual({
      posted: { preview: { action: 'create', id: 12, url: 'u/preview' } },
      failed: {
        evidence: { action: 'create', detail: 'no', mayHaveLanded: false },
      },
    })
  })

  it('should still post the evidence when the preview is refused', async () => {
    const sent = await sendEvidence(create, async ({ comment }) =>
      comment === 'preview'
        ? { kind: 'refused', detail: 'no' }
        : { kind: 'sent', posted: { id: 11, url: 'u/evidence' } },
    )

    expect(Object.keys(sent.posted)).toEqual(['evidence'])
  })

  it('should send a write once and say it may have landed when no answer came', async () => {
    const send = vi.fn(async () => ({
      kind: 'unconfirmed' as const,
      detail: 'slow',
    }))

    const sent = await sendEvidence(
      [{ comment: 'evidence', action: 'edit', id: 11, body: BODY }],
      send,
    )

    expect(send).toHaveBeenCalledTimes(1)
    expect(sent.failed).toEqual({
      evidence: { action: 'edit', id: 11, detail: 'slow', mayHaveLanded: true },
    })
  })
})
