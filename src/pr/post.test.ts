import { describe, expect, it } from 'vitest'
import {
  post,
  type PostApi,
  type PostRead,
  type PostTarget,
  type WriteOutcome,
} from '@/pr/post'

const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)
const CLEAN = '## Review\n\nNothing owed.\n'
const SENT: WriteOutcome = {
  kind: 'sent',
  posted: { id: 11, url: 'https://github.com/o/r/pull/7#x' },
}

interface Answers {
  readonly head?: PostRead<string>
  readonly thread?: PostRead<number>
  readonly write?: WriteOutcome
}

/** Keeps what was sent, so a test reads the thread rather than a call count. */
function fakeApi(answers: Answers = {}) {
  const reads: string[] = []
  const sent: { target: PostTarget; body: string }[] = []
  const api: PostApi = {
    readHead: async () => {
      reads.push('head')
      return answers.head ?? { kind: 'read', value: HEAD }
    },
    readCommentThread: async () => {
      reads.push('thread')
      return answers.thread ?? { kind: 'read', value: 7 }
    },
    write: async (target, body) => {
      sent.push({ target, body })
      return answers.write ?? SENT
    },
  }
  return { api, reads, sent }
}

const run = (api: PostApi, target: PostTarget, body = CLEAN) =>
  post(api, { number: 7, body, target })

describe('post', () => {
  describe('scan', () => {
    it.each([
      ['a phase label', 'Ships the v228.6 track.'],
      ['a banned character', 'It landed \u2014 twice.'],
      ['a session link', 'See https://claude.ai/code/session_01abc.'],
    ])(
      'should refuse %s as scan-failed and call nothing',
      async (_name, line) => {
        const { api, reads, sent } = fakeApi()

        const record = await run(api, { kind: 'comment' }, `${line}\n`)

        expect(record.reason).toBe('scan-failed')
        expect([reads, sent]).toEqual([[], []])
      },
    )

    it('should refuse an empty body as bad-input and call nothing', async () => {
      const { api, reads, sent } = fakeApi()

      const record = await run(api, { kind: 'comment' }, '\n')

      expect(record.reason).toBe('bad-input')
      expect([reads, sent]).toEqual([[], []])
    })

    it('should send the body with its marker, backticks, and trailing newlines as written', async () => {
      const { api, sent } = fakeApi()
      const body =
        '## Review\r\n\r\n`$HOME` costs $5\n\n<!-- review-pr: commit=abc -->\n\n'

      await run(api, { kind: 'comment' }, body)

      expect(sent.map((write) => write.body)).toEqual([body])
    })
  })

  describe('posting', () => {
    it('should post a comment with its id and url', async () => {
      const { api } = fakeApi()

      const record = await run(api, { kind: 'comment' })

      expect(record).toMatchObject({
        isOk: true,
        reason: 'posted',
        id: 11,
        url: 'https://github.com/o/r/pull/7#x',
      })
    })

    it('should post a review pinned to its commit', async () => {
      const { api, sent } = fakeApi()

      const record = await run(api, { kind: 'review', commit: OLD })

      expect(record.reason).toBe('posted')
      expect(sent[0].target).toEqual({ kind: 'review', commit: OLD })
    })

    it('should refuse a number naming no pull request and send nothing', async () => {
      const { api, sent } = fakeApi({ head: { kind: 'absent' } })

      const record = await run(api, { kind: 'comment' })

      expect(record.reason).toBe('no-pull')
      expect(sent).toEqual([])
    })
  })

  describe('editing', () => {
    it.each(['edit-comment', 'edit-review'] as const)(
      'should report edited on %s',
      async (kind) => {
        const { api } = fakeApi()

        const record = await run(api, { kind, id: 11 })

        expect(record.reason).toBe('edited')
      },
    )

    it.each<[string, PostRead<number>]>([
      ['another thread', { kind: 'read', value: 8 }],
      ['no thread', { kind: 'absent' }],
    ])(
      'should refuse a comment on %s as bad-input and send nothing',
      async (_name, thread) => {
        const { api, sent } = fakeApi({ thread })

        const record = await run(api, { kind: 'edit-comment', id: 11 })

        expect(record.reason).toBe('bad-input')
        expect(sent).toEqual([])
      },
    )

    it('should refuse a review the pull request does not carry as bad-input', async () => {
      const { api } = fakeApi({
        write: { kind: 'refused', status: 404, detail: 'Not Found' },
      })

      const record = await run(api, { kind: 'edit-review', id: 11 })

      expect(record.reason).toBe('bad-input')
    })
  })

  describe('failed write', () => {
    const REFUSED: WriteOutcome = {
      kind: 'refused',
      status: 422,
      detail: 'gh: Unprocessable Entity (HTTP 422)',
    }

    it('should report a refused pin as pin-refused with what GitHub said', async () => {
      const { api } = fakeApi({ write: REFUSED })

      const record = await run(api, { kind: 'review', commit: OLD })

      expect(record).toMatchObject({
        reason: 'pin-refused',
        detail: REFUSED.detail,
        mayHaveLanded: false,
      })
    })

    it.each<[string, PostTarget]>([
      ['a review pinned to the live head', { kind: 'review', commit: HEAD }],
      ['a review with no pin', { kind: 'review' }],
      ['a comment', { kind: 'comment' }],
    ])('should report a 422 on %s as post-failed', async (_name, target) => {
      const { api } = fakeApi({ write: REFUSED })

      const record = await run(api, target)

      expect(record).toMatchObject({
        reason: 'post-failed',
        mayHaveLanded: false,
      })
    })

    it('should say a timed out post may have landed and send no second one', async () => {
      const { api, sent } = fakeApi({
        write: { kind: 'unconfirmed', detail: 'timed out' },
      })

      const record = await run(api, { kind: 'comment' })

      expect(record).toMatchObject({
        reason: 'post-failed',
        mayHaveLanded: true,
      })
      expect(sent).toHaveLength(1)
    })

    it('should report a failed read as post-failed with nothing landed', async () => {
      const { api, sent } = fakeApi({
        head: { kind: 'failed', detail: 'HTTP 502' },
      })

      const record = await run(api, { kind: 'comment' })

      expect(record).toMatchObject({
        reason: 'post-failed',
        mayHaveLanded: false,
      })
      expect(sent).toEqual([])
    })
  })

  it('should post past a density finding and return it', async () => {
    const { api } = fakeApi()

    const record = await run(
      api,
      { kind: 'comment' },
      `## Review\n\n- ${'word '.repeat(60)}\n`,
    )

    expect(record.reason).toBe('posted')
    expect(record.scan.postDensity.map(({ kind }) => kind)).toEqual([
      'bullet-length',
    ])
  })
})
