import { describe, expect, it } from 'vitest'
import {
  post,
  type PostApi,
  type PostedComment,
  type PostPull,
  type PostRead,
  type PostTarget,
  type WriteOutcome,
} from '@/pr/post'
import type { PostFacts } from '@/pr/post-links'

const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)
const REPO = 'https://github.com/o/r'
const CLEAN = '## Review\n\nNothing owed.\n'
const SENT: WriteOutcome = {
  kind: 'sent',
  posted: { id: 11, url: 'https://github.com/o/r/pull/7#x' },
}

interface Answers {
  readonly pull?: PostRead<PostPull>
  readonly comment?: PostRead<PostedComment>
  readonly commit?: PostRead<string>
  readonly changed?: PostRead<PostFacts['changed']>
  readonly reviews?: PostRead<PostFacts['reviews']>
  readonly comments?: PostRead<PostFacts['comments']>
  readonly write?: WriteOutcome
}

/** Keeps what was sent, so a test reads the thread rather than a call count. */
function fakeApi(answers: Answers = {}) {
  const reads: string[] = []
  const sent: { target: PostTarget; body: string }[] = []
  const api: PostApi = {
    readPull: async () => {
      reads.push('pull')
      return (
        answers.pull ?? { kind: 'read', value: { head: HEAD, repoUrl: REPO } }
      )
    },
    readComment: async () => {
      reads.push('comment')
      return answers.comment ?? { kind: 'read', value: { thread: 7 } }
    },
    readCommit: async () => {
      reads.push('commit')
      return answers.commit ?? { kind: 'read', value: OLD }
    },
    readChanged: async () => {
      reads.push('changed')
      return answers.changed ?? { kind: 'read', value: [] }
    },
    readReviews: async () => {
      reads.push('reviews')
      return answers.reviews ?? { kind: 'read', value: [] }
    },
    readComments: async () => {
      reads.push('comments')
      return answers.comments ?? { kind: 'read', value: [] }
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
      const { api, sent } = fakeApi({ pull: { kind: 'absent' } })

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

    it.each<[string, PostRead<PostedComment>]>([
      ['another thread', { kind: 'read', value: { thread: 8 } }],
      ['no thread', { kind: 'absent' }],
    ])(
      'should refuse a comment on %s as bad-input and send nothing',
      async (_name, comment) => {
        const { api, sent } = fakeApi({ comment })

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
        pull: { kind: 'failed', detail: 'HTTP 502' },
      })

      const record = await run(api, { kind: 'comment' })

      expect(record).toMatchObject({
        reason: 'post-failed',
        mayHaveLanded: false,
      })
      expect(sent).toEqual([])
    })
  })

  describe('links', () => {
    const line = (commit: string): string =>
      `${REPO}/blob/${commit}/src/a.ts#L4`
    const review = (commit: string, submittedAt: string) => ({
      body: `## Review\n\n- **minor** ([line 4](${line(commit)})): no.\n`,
      submittedAt,
    })
    const RESPONSE =
      '## Review response\n\n- `a.ts` line 4: fixed in `bbbbbbb`.\n'
    const COMMIT_LINK = `[\`bbbbbbb\`](${REPO}/commit/${OLD})`
    const CHANGED: Answers['changed'] = { kind: 'read', value: ['src/a.ts'] }
    const REVIEWS: Answers['reviews'] = {
      kind: 'read',
      value: [
        review('1'.repeat(40), '2026-12-27T10:00:00Z'),
        review('2'.repeat(40), '2026-12-27T12:00:00Z'),
      ],
    }

    it('should send a response linked and count its links', async () => {
      const { api, reads, sent } = fakeApi({
        reviews: REVIEWS,
        changed: CHANGED,
      })

      const record = await run(api, { kind: 'comment' }, RESPONSE)

      expect(record).toMatchObject({ reason: 'posted', linked: 2 })
      expect(sent.map(({ body }) => body)).toEqual([
        `## Review response\n\n- [\`a.ts\` line 4](${line('2'.repeat(40))}): fixed in ${COMMIT_LINK}.\n`,
      ])
      expect(reads).toEqual(['pull', 'commit', 'changed', 'reviews'])
    })

    it('should link an edited response to the review it answered', async () => {
      const { api, sent } = fakeApi({
        reviews: REVIEWS,
        changed: CHANGED,
        comment: {
          kind: 'read',
          value: { thread: 7, createdAt: '2026-12-27T11:00:00Z' },
        },
      })

      const record = await run(api, { kind: 'edit-comment', id: 11 }, RESPONSE)

      expect(record).toMatchObject({ reason: 'edited', linked: 2 })
      expect(sent[0].body).toContain(line('1'.repeat(40)))
    })

    it('should link the files and the response a close names', async () => {
      const { api, sent } = fakeApi({
        changed: { kind: 'read', value: ['src/a.ts'] },
        comments: {
          kind: 'read',
          value: [{ url: `${REPO}/pull/7#c`, body: '## Review response\n' }],
        },
      })

      await run(
        api,
        { kind: 'review' },
        '## Review closed\n\n1 prior finding addressed.\n\n- `src/a.ts`: holds\n',
      )

      expect(sent[0].body).toContain(
        `[prior finding addressed](${REPO}/pull/7#c)`,
      )
      expect(sent[0].body).toContain(
        `[\`src/a.ts\`](${REPO}/pull/7/files#diff-`,
      )
    })

    it.each<[string, Answers]>([
      ['the reviews', { reviews: { kind: 'failed', detail: 'HTTP 502' } }],
      [
        'one commit',
        { reviews: REVIEWS, commit: { kind: 'failed', detail: 'HTTP 502' } },
      ],
    ])(
      'should send the text as written when %s cannot be read',
      async (_name, answers) => {
        const { api, sent } = fakeApi(answers)

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(record).toMatchObject({
          reason: 'posted',
          linked: 0,
          linkFailure: 'HTTP 502',
        })
        expect(sent.map(({ body }) => body)).toEqual([RESPONSE])
      },
    )

    it('should leave a word that is no commit plain and link the rest', async () => {
      const { api, sent } = fakeApi({
        reviews: REVIEWS,
        changed: CHANGED,
        commit: { kind: 'absent' },
      })

      const record = await run(api, { kind: 'comment' }, RESPONSE)

      expect(record).toMatchObject({ linked: 1 })
      expect(sent[0].body).toContain('fixed in `bbbbbbb`.')
    })

    it('should send the text as written when its links pass the size limit', async () => {
      const { api, sent } = fakeApi({ reviews: REVIEWS, changed: CHANGED })
      const body = `${RESPONSE}\n${'word\n'.repeat(13_090)}`

      const record = await run(api, { kind: 'comment' }, body)

      expect(record).toMatchObject({ reason: 'posted', linked: 0 })
      expect(sent.map((write) => write.body)).toEqual([body])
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
