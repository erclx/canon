import { describe, expect, it } from 'vitest'
import { scanBody } from '@/labels/body-scan'
import {
  post,
  type PostApi,
  type PostedComment,
  type PostedInline,
  type PostPull,
  type PostRead,
  type PostTarget,
  type WriteOutcome,
} from '@/pr/post'
import type { PostFacts } from '@/pr/post-links'
import type { ReviewRow } from '@/pr/review-scope'
import { type DiffFile, markReply, type ReviewThread } from '@/pr/threads'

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
  /** Numbered from 1 in the order given, below the id every write answers with. */
  readonly reviews?: PostRead<readonly ReviewRow[]>
  /** What the reviews read as once a write went out, the same as before when left out. */
  readonly reviewsAfter?: PostRead<readonly ReviewRow[]>
  readonly comments?: PostRead<PostFacts['comments']>
  readonly diff?: PostRead<readonly DiffFile[]>
  readonly threads?: PostRead<readonly ReviewThread[]>
  readonly inline?: PostRead<PostedInline>
  /** One answer for every write, or one per write in order. */
  readonly write?: WriteOutcome | readonly WriteOutcome[]
}

/** Keeps what was sent, so a test reads the thread rather than a call count. */
function fakeApi(answers: Answers = {}) {
  const reads: string[] = []
  const sent: { target: PostTarget; body: string }[] = []
  const api: PostApi = {
    readPull: async () => {
      reads.push('pull')
      return (
        answers.pull ?? {
          kind: 'read',
          value: { head: HEAD, base: 'main', repoUrl: REPO },
        }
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
      const before = answers.reviews ?? { kind: 'read', value: [] }
      const reviews =
        sent.length > 0 ? (answers.reviewsAfter ?? before) : before
      return reviews.kind === 'read'
        ? {
            kind: 'read',
            value: reviews.value.map((row, at) => ({ id: at + 1, ...row })),
          }
        : reviews
    },
    readComments: async () => {
      reads.push('comments')
      return answers.comments ?? { kind: 'read', value: [] }
    },
    readDiff: async (base, commit) => {
      reads.push(`diff ${base} ${commit}`)
      return answers.diff ?? { kind: 'read', value: [] }
    },
    readThreads: async () => {
      reads.push('threads')
      return answers.threads ?? { kind: 'read', value: [] }
    },
    readInline: async () => {
      reads.push('inline')
      return answers.inline ?? { kind: 'read', value: { pull: 7, root: 30 } }
    },
    write: async (target, body) => {
      sent.push({ target, body })
      const answer = [answers.write ?? SENT].flat()
      return answer[sent.length - 1] ?? answer[answer.length - 1] ?? SENT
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

    it('should send a review naming a tagged release', async () => {
      const { api, sent } = fakeApi()
      const body = '## Review\n\nBroken since v5.178.0.\n'

      const record = await post(api, {
        number: 7,
        body,
        target: { kind: 'review' },
        releaseTags: new Set(['v5.178.0']),
      })

      expect(record.reason).toBe('posted')
      expect(sent.map((write) => write.body)).toEqual([body])
    })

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

  describe('a close', () => {
    const row = (heading: string, id: number, state = 'COMMENTED') => ({
      id,
      body: `${heading}\n\nCounts.\n`,
      state,
    })
    const CODE = '## Review closed'
    const UI = '## UI review closed'
    const close = (heading = CODE) => `${heading}\n\nAll fixed.\n`
    const REVIEW: PostTarget = { kind: 'review' }

    it.each([
      ['a code close on a code close', CODE, [row(CODE, 21)], 21],
      ['a UI close on a UI close', UI, [row(UI, 22)], 22],
      [
        'a close standing under the other kind of review',
        CODE,
        [row(CODE, 21), row('## UI review', 22)],
        21,
      ],
      [
        'a close newer than a reopened one',
        CODE,
        [row(CODE, 21), row('## Review', 22), row(CODE, 23)],
        23,
      ],
      ['a close under Windows line endings', CODE, [row(`${CODE}\r`, 21)], 21],
    ])(
      'should be refused as already-closed over %s, naming it',
      async (_name, heading, rows, standing) => {
        const { api, sent } = fakeApi({
          reviews: { kind: 'read', value: rows },
        })

        const record = await run(api, REVIEW, close(heading))

        expect(record).toMatchObject({
          isOk: false,
          reason: 'already-closed',
          standing,
          mayHaveLanded: false,
        })
        expect(sent).toEqual([])
      },
    )

    it.each([
      ['no review at all', []],
      ['a reopened review', [row(CODE, 21), row('## Review', 22)]],
      ['a close of the other kind', [row(UI, 21)]],
      ['a close the operator dismissed', [row(CODE, 21, 'DISMISSED')]],
      [
        'a dismissed reopen of a standing close',
        [row(CODE, 21), row('## Review', 22, 'DISMISSED')],
      ],
      ['a review under no pass heading', [row('## Notes', 21)]],
    ])('should post over %s', async (_name, rows) => {
      const { api } = fakeApi({ reviews: { kind: 'read', value: rows } })

      const record = await run(api, REVIEW, close())

      expect(record.reason).toBe('posted')
    })

    it('should not hold back a review that reopens it', async () => {
      const { api } = fakeApi({
        reviews: { kind: 'read', value: [row(CODE, 21)] },
      })

      expect((await run(api, REVIEW)).reason).toBe('posted')
    })

    it('should be refused with nothing sent when the reviews cannot be read', async () => {
      const { api, sent } = fakeApi({
        reviews: { kind: 'failed', detail: 'HTTP 502' },
      })

      const record = await run(api, REVIEW, close())

      expect(record).toMatchObject({
        reason: 'post-failed',
        detail: expect.stringContaining('HTTP 502'),
        mayHaveLanded: false,
      })
      expect(sent).toEqual([])
    })
  })

  describe('an edit of a review', () => {
    const listed = (heading: string) => ({
      kind: 'read' as const,
      value: [{ id: 21, body: `${heading}\n\nCounts.\n` }],
    })
    const EDIT: PostTarget = { kind: 'edit-review', id: 21 }
    const text = (heading: string) => `${heading}\n\nReworded.\n`

    it.each([
      ['an open review into a close', '## Review', '## Review closed'],
      ['a close into an open review', '## Review closed', '## Review'],
      ['a UI review into a close', '## UI review', '## UI review closed'],
      ['one kind into the other', '## Review closed', '## UI review closed'],
      ['a review into plain text', '## Review', '## Notes'],
      ['plain text into a close', '## Notes', '## Review closed'],
    ])(
      'should be refused as heading-changed when it turns %s',
      async (_name, before, after) => {
        const { api, sent } = fakeApi({ reviews: listed(before) })

        const record = await run(api, EDIT, text(after))

        expect(record).toMatchObject({
          isOk: false,
          reason: 'heading-changed',
          detail: expect.stringContaining(`\`${before}\``),
          mayHaveLanded: false,
        })
        expect(sent).toEqual([])
      },
    )

    it.each([
      ['an open review', '## Review', '## Review'],
      ['the standing close', '## Review closed', '## Review closed'],
      ['a review saved on Windows', '## Review\r', '## Review'],
      ['a review under no pass heading', '## Notes', '## Remarks'],
    ])('should land on %s', async (_name, before, after) => {
      const { api } = fakeApi({ reviews: listed(before) })

      const record = await run(api, EDIT, text(after))

      expect(record.reason).toBe('edited')
    })

    it('should be refused with nothing sent when the reviews cannot be read', async () => {
      const { api, sent } = fakeApi({
        reviews: { kind: 'failed', detail: 'HTTP 502' },
      })

      const record = await run(api, EDIT, text('## Review'))

      expect(record).toMatchObject({
        reason: 'post-failed',
        detail: expect.stringContaining('HTTP 502'),
        mayHaveLanded: false,
      })
      expect(sent).toEqual([])
    })
  })

  describe('the box on an earlier open review', () => {
    const CODE_MARK = `<!-- review-pr: commit=${OLD} read-at=2026-12-28T10:00:00Z -->`
    const UI_MARK = `<!-- review-ui: head=${OLD} -->`
    const CLOSE = '## Review closed\n\nAll fixed.\n'
    const BOX = '> [!WARNING]\n> **2 findings to fix**\n\n'
    const LINK = '[closing review](https://github.com/o/r/pull/7#x)'
    const BLUE = `> [!NOTE]\n> **Settled: 2 findings, see the ${LINK}**\n\n`
    const REST =
      '0 critical, 2 should-fix, 0 minor.\n\n> quoted \u2014 text\n\n'
    const open = (box = BOX, mark = CODE_MARK, heading = '## Review') => ({
      body: `${heading}\n\n${box}${REST}${mark}`,
    })
    const listing = (...value: ReviewRow[]) => ({
      kind: 'read' as const,
      value,
    })
    const REVIEW: PostTarget = { kind: 'review' }

    it('should turn blue on a close, with the rest of the review as it was', async () => {
      const { api, sent } = fakeApi({ reviews: listing(open(), open()) })

      const record = await run(api, REVIEW, CLOSE)

      const settled = open(BLUE).body
      expect(sent.slice(1)).toEqual([
        { target: { kind: 'edit-review', id: 1 }, body: settled },
        { target: { kind: 'edit-review', id: 2 }, body: settled },
      ])
      expect(record).toMatchObject({
        isOk: true,
        id: 11,
        callouts: { cleared: [1, 2], left: [] },
      })
    })

    it.each([
      ['CAUTION', '1 critical finding to fix', '1 critical finding'],
      ['WARNING', '2 questions to answer', '2 questions'],
      ['WARNING', '3 checks need your eyes', '3 checks for your eyes'],
      ['WARNING', '1 check needs your eyes', '1 check for your eyes'],
      ['CAUTION', '2 checks failed', '2 checks failed'],
      ['WARNING', 'Reel to film again', 'Reel to film again'],
    ])('should turn a %s reading "%s" into "%s"', async (type, was, now) => {
      const box = `> [!${type}]\n> **${was}**\n\n`
      const { api, sent } = fakeApi({ reviews: listing(open(box)) })

      await run(api, REVIEW, CLOSE)

      expect(sent[1]?.body.split('\n').slice(2, 4)).toEqual([
        '> [!NOTE]',
        `> **Settled: ${now}, see the ${LINK}**`,
      ])
    })

    it('should pass the scan the gate runs over an edited review', async () => {
      const body = `## Review\n\n${BOX}0 critical, 2 should-fix, 0 minor.\n\n${CODE_MARK}`
      const { api, sent } = fakeApi({ reviews: listing({ body }) })

      await run(api, REVIEW, CLOSE)

      const text = sent[1]?.body ?? ''
      expect(text).toContain('[!NOTE]')
      expect(
        scanBody({ title: '', body: text, headRefName: '' }),
      ).toMatchObject({ isPublishable: true, postDensity: [] })
    })

    it('should turn blue when a standing close is rewritten', async () => {
      const { api, sent } = fakeApi({ reviews: listing(open()) })

      const record = await run(api, { kind: 'edit-review', id: 11 }, CLOSE)

      expect(sent[1]?.body).toBe(open(BLUE).body)
      expect(record).toMatchObject({ callouts: { cleared: [1] } })
    })

    it('should keep the Windows line endings of a body', async () => {
      const body = open().body.replaceAll('\n', '\r\n')
      const { api, sent } = fakeApi({ reviews: listing({ body }) })

      await run(api, REVIEW, CLOSE)

      expect(sent[1]?.body).toBe(open(BLUE).body.replaceAll('\n', '\r\n'))
    })

    it.each([
      ['code', CLOSE, { cleared: [1], left: [] }],
      [
        'UI',
        `## UI review closed\n\nAll passed.\n\n${UI_MARK}\n`,
        { cleared: [2], left: [] },
      ],
    ])(
      'should be settled by a %s close on its own kind alone',
      async (_name, close, callouts) => {
        const { api } = fakeApi({
          reviews: listing(open(), open(BOX, UI_MARK, '## UI review')),
        })

        const record = await run(api, REVIEW, close)

        expect(record).toMatchObject({ callouts })
      },
    )

    it.each([
      ['carries no marker', [open(BOX, 'A person wrote this.')]],
      ['opens on no box', [open('')]],
      ['opens on a blue box already', [open(BLUE)]],
      ['opens on a green box', [open('> [!TIP]\n> **No checks to run**\n\n')]],
      [
        'is a close itself',
        [open(BOX, CODE_MARK, '## Review closed'), open('')],
      ],
      ['went up after the close', [{ id: 12, ...open() }]],
    ])('should be left alone on a review that %s', async (_name, rows) => {
      const { api, sent } = fakeApi({ reviews: listing(...rows) })

      const record = await run(api, REVIEW, CLOSE)

      expect(sent).toHaveLength(1)
      expect(record).toMatchObject({ callouts: { cleared: [], left: [] } })
    })

    it('should be left and named when it is not the two lines a review writes', async () => {
      const long = '> [!WARNING]\n> **2 findings**\n> and a third line\n\n'
      const { api, sent } = fakeApi({ reviews: listing(open(long)) })

      const record = await run(api, REVIEW, CLOSE)

      expect(sent).toHaveLength(1)
      expect(record).toMatchObject({ callouts: { left: [{ id: 1 }] } })
    })

    it('should be named as left when GitHub refuses, with the close still posted', async () => {
      const { api } = fakeApi({
        reviews: listing(open(), open()),
        write: [SENT, { kind: 'refused', detail: 'HTTP 403' }, SENT],
      })

      const record = await run(api, REVIEW, CLOSE)

      expect(record).toMatchObject({
        isOk: true,
        reason: 'posted',
        callouts: { cleared: [2], left: [{ id: 1, detail: 'HTTP 403' }] },
      })
    })

    it('should be reported unread when the reviews cannot be listed', async () => {
      const { api } = fakeApi({
        reviewsAfter: { kind: 'failed', detail: 'HTTP 502' },
      })

      const record = await run(api, REVIEW, CLOSE)

      expect(record).toMatchObject({
        isOk: true,
        callouts: { cleared: [], left: [], failure: 'HTTP 502' },
      })
    })

    it('should be kept when the close never landed', async () => {
      const { api, sent } = fakeApi({
        reviews: listing(open()),
        write: { kind: 'unconfirmed', detail: 'timeout' },
      })

      await run(api, REVIEW, CLOSE)

      expect(sent.map(({ target }) => target)).toEqual([REVIEW])
    })

    it.each([
      ['an open review', REVIEW, CLEAN],
      ['a comment', { kind: 'comment' } as const, CLOSE],
    ])('should be kept by %s', async (_name, target, body) => {
      const { api } = fakeApi({ reviews: listing(open()) })

      expect(await run(api, target, body)).not.toHaveProperty('callouts')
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
      expect(reads).toEqual(['pull', 'threads', 'commit', 'changed', 'reviews'])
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

      expect(record).toMatchObject({
        reason: 'posted',
        linked: 0,
        linkFailure: expect.any(String),
      })
      expect(sent.map((write) => write.body)).toEqual([body])
    })
  })

  describe('threads', () => {
    const DIFF: Answers['diff'] = {
      kind: 'read',
      value: [{ path: 'src/a.ts', patch: '@@ -1,3 +1,6 @@\n a' }],
    }
    const at = (line: number, commit = HEAD): string =>
      `[line ${line}](${REPO}/blob/${commit}/src/a.ts#L${line})`
    const REVIEW = [
      '## Review',
      '',
      '0 critical, 1 should-fix, 1 minor.',
      '',
      '**`src/a.ts`**',
      '',
      `- **should-fix** (${at(4)}): it breaks since \`bbbbbbb\`.`,
      `- **minor** (${at(90)}): far off.`,
      '',
    ].join('\n')
    const COMMIT_LINK = `[\`bbbbbbb\`](${REPO}/commit/${OLD})`
    const MOVED = { severity: 'should-fix', file: 'src/a.ts', line: 4 }
    const STAYS = { severity: 'minor', file: 'src/a.ts', line: 90 }
    const refused = (detail: string): WriteOutcome => ({
      kind: 'refused',
      status: 422,
      detail,
    })

    describe('a review', () => {
      it('should open its threads in the one call that posts the comment', async () => {
        const { api, reads, sent } = fakeApi({ diff: DIFF })

        const record = await run(api, { kind: 'review', commit: HEAD }, REVIEW)

        expect(sent).toEqual([
          {
            target: {
              kind: 'review',
              commit: HEAD,
              threads: [
                {
                  path: 'src/a.ts',
                  first: 4,
                  last: 4,
                  body: `**should-fix**: it breaks since ${COMMIT_LINK}.`,
                },
              ],
            },
            body: REVIEW.split('\n')
              .filter((line) => !line.includes('it breaks'))
              .join('\n'),
          },
        ])
        expect(reads).toContain(`diff main ${HEAD}`)
        expect(record).toMatchObject({
          reason: 'posted',
          linked: 1,
          threads: { opened: [MOVED], replied: [], edited: [], kept: [STAYS] },
        })
      })

      it('should read the diff at the pinned commit and pin the threads to it', async () => {
        const { api, reads, sent } = fakeApi({ diff: DIFF })

        await run(
          api,
          { kind: 'review', commit: OLD },
          REVIEW.replaceAll(HEAD, OLD),
        )

        expect(reads).toContain(`diff main ${OLD}`)
        expect(sent[0].target).toMatchObject({
          commit: OLD,
          threads: [expect.objectContaining({ first: 4 })],
        })
      })

      it('should send the whole text once more when GitHub refuses a line at the head', async () => {
        const { api, sent } = fakeApi({
          diff: DIFF,
          write: [refused('line must be part of the diff'), SENT],
        })

        const record = await run(api, { kind: 'review', commit: HEAD }, REVIEW)

        expect(sent).toHaveLength(2)
        expect(sent[1]).toEqual({
          target: { kind: 'review', commit: HEAD },
          body: REVIEW.replace('`bbbbbbb`', COMMIT_LINK),
        })
        expect(record).toMatchObject({
          reason: 'posted',
          linked: 1,
          threads: { opened: [], kept: [MOVED, STAYS] },
          threadFailure: 'line must be part of the diff',
        })
      })

      it.each<[string, string, WriteOutcome, object]>([
        [
          'a refusal on an older pin',
          OLD,
          refused('gone'),
          { reason: 'pin-refused' },
        ],
        [
          'no answer',
          HEAD,
          { kind: 'unconfirmed', detail: 'timed out' },
          { reason: 'post-failed', mayHaveLanded: true },
        ],
        [
          'another refusal',
          HEAD,
          { kind: 'refused', status: 403, detail: 'Forbidden' },
          { reason: 'post-failed', mayHaveLanded: false },
        ],
      ])('should send once on %s', async (_name, commit, write, expected) => {
        const { api, sent } = fakeApi({ diff: DIFF, write })

        const record = await run(
          api,
          { kind: 'review', commit },
          REVIEW.replaceAll(HEAD, commit),
        )

        expect(sent).toHaveLength(1)
        expect(record).toMatchObject(expected)
      })

      it('should post whole and say why when the diff cannot be read', async () => {
        const { api, sent } = fakeApi({
          diff: { kind: 'failed', detail: 'HTTP 502' },
        })

        const record = await run(api, { kind: 'review', commit: HEAD }, REVIEW)

        expect(sent[0].target).toEqual({ kind: 'review', commit: HEAD })
        expect(sent[0].body).toContain('it breaks')
        expect(record).toMatchObject({
          threads: { opened: [], kept: [MOVED, STAYS] },
          threadFailure: 'HTTP 502',
        })
      })
    })

    const thread = (over: Partial<ReviewThread> = {}): ReviewThread => ({
      id: 30,
      review: 11,
      path: 'src/a.ts',
      first: 4,
      last: 4,
      body: '**should-fix**: it breaks.',
      createdAt: '2026-12-27T10:00:00Z',
      replies: [],
      ...over,
    })
    const threads = (...value: ReviewThread[]): Answers['threads'] => ({
      kind: 'read',
      value,
    })

    it('should edit the threads of a review and leave them out of its comment', async () => {
      const { api, sent } = fakeApi({
        threads: threads(thread(), thread({ id: 31, review: 12 })),
      })

      const record = await run(api, { kind: 'edit-review', id: 11 }, REVIEW)

      expect(sent.map(({ target }) => target)).toEqual([
        { kind: 'edit-thread', id: 30 },
        { kind: 'edit-review', id: 11 },
      ])
      expect(sent[1].body).not.toContain('it breaks')
      expect(record).toMatchObject({
        reason: 'edited',
        threads: { opened: [], edited: [MOVED], kept: [STAYS] },
      })
    })

    it('should touch no thread when an edited review lists none of its findings', async () => {
      const { api, sent } = fakeApi({ threads: threads(thread()) })

      await run(api, { kind: 'edit-review', id: 11 }, CLEAN)

      expect(sent.map(({ target }) => target.kind)).toEqual(['edit-review'])
    })

    describe('a response', () => {
      const RESPONSE = [
        '## Review response',
        '',
        'To the code review: both fixed.',
        '',
        '- **should-fix**, `a.ts` line 4: fixed in `bbbbbbb`.',
        '- **minor**, `b.ts` line 9: declined. It is asked for.',
        '',
      ].join('\n')
      const REPLY = `Fixed in ${COMMIT_LINK}.`
      const both = [
        thread(),
        thread({
          id: 31,
          path: 'src/b.ts',
          first: 9,
          body: '**minor**: no.',
        }),
      ]

      it('should send each reply first and the comment last', async () => {
        const { api, sent } = fakeApi({ threads: threads(...both) })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(sent).toEqual([
          { target: { kind: 'reply', to: 30 }, body: markReply(REPLY) },
          {
            target: { kind: 'reply', to: 31 },
            body: markReply('Declined. It is asked for.'),
          },
          {
            target: { kind: 'comment' },
            body: '## Review response\n\nTo the code review: both fixed.\n',
          },
        ])
        expect(record).toMatchObject({
          reason: 'posted',
          threads: {
            replied: [
              { severity: 'should-fix', file: 'a.ts', line: 4 },
              { severity: 'minor', file: 'b.ts', line: 9 },
            ],
            kept: [],
          },
        })
      })

      it('should keep an answer whose reply GitHub refuses and send the comment', async () => {
        const { api, sent } = fakeApi({
          threads: threads(...both),
          write: [refused('gone'), SENT, SENT],
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(sent.map(({ target }) => target)).toEqual([
          { kind: 'reply', to: 30 },
          { kind: 'reply', to: 31 },
          { kind: 'comment' },
        ])
        expect(sent[2].body).toBe(
          `## Review response\n\nTo the code review: both fixed.\n\n- **should-fix**, \`a.ts\` line 4: fixed in ${COMMIT_LINK}.\n`,
        )
        expect(record).toMatchObject({
          reason: 'posted',
          threads: { replied: [{ file: 'b.ts' }], kept: [{ file: 'a.ts' }] },
          threadFailure: 'gone',
        })
      })

      it.each<[string, WriteOutcome, object]>([
        [
          'say what landed when the comment is refused',
          { kind: 'refused', status: 403, detail: 'Forbidden' },
          {
            mayHaveLanded: false,
            halted: { replied: [{ file: 'a.ts' }, { file: 'b.ts' }] },
          },
        ],
        [
          'not call for a rerun when the comment got no answer',
          { kind: 'unconfirmed', detail: 'timed out' },
          { mayHaveLanded: true, halted: undefined },
        ],
      ])('should %s', async (_name, write, expected) => {
        const { api } = fakeApi({
          threads: threads(...both),
          write: [SENT, SENT, write],
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect({ halted: undefined, ...record }).toMatchObject({
          reason: 'post-failed',
          ...expected,
        })
      })

      it('should keep an answer to a finding the newest review kept in its comment', async () => {
        const { api, sent } = fakeApi({
          threads: threads(thread()),
          reviews: {
            kind: 'read',
            value: [{ body: REVIEW, submittedAt: '2026-12-27T12:00:00Z' }],
          },
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(sent.map(({ target }) => target.kind)).toEqual(['comment'])
        expect(record).toMatchObject({ threads: { replied: [] } })
      })

      it('should send nothing when a thread matches and the reviews cannot be read', async () => {
        const { api, sent } = fakeApi({
          threads: threads(thread()),
          reviews: { kind: 'failed', detail: 'HTTP 502' },
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(record).toMatchObject({
          reason: 'post-failed',
          mayHaveLanded: false,
        })
        expect(sent).toEqual([])
      })

      it('should stop at a reply that gets no answer and say what landed', async () => {
        const { api, sent } = fakeApi({
          threads: threads(...both),
          write: [SENT, { kind: 'unconfirmed', detail: 'timed out' }],
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(sent).toHaveLength(2)
        expect(record).toMatchObject({
          reason: 'post-failed',
          mayHaveLanded: true,
          halted: { replied: [{ file: 'a.ts' }] },
        })
      })

      it.each([
        ['as sent', markReply(REPLY)],
        ['with no link', markReply('Fixed in `bbbbbbb`.')],
      ])(
        'should skip a thread already holding the reply %s',
        async (_name, body) => {
          const held = {
            id: 40,
            body,
            createdAt: '2026-12-27T10:30:00Z',
            isResponse: true,
          }
          const { api, sent } = fakeApi({
            threads: threads(thread({ replies: [held] }), both[1]),
          })

          const record = await run(api, { kind: 'comment' }, RESPONSE)

          expect(sent.map(({ target }) => target)).toEqual([
            { kind: 'reply', to: 31 },
            { kind: 'comment' },
          ])
          expect(record).toMatchObject({
            threads: { replied: [{ file: 'a.ts' }, { file: 'b.ts' }] },
          })
        },
      )

      it('should reply again once the reviewer has answered', async () => {
        const reply = (id: number, body: string, isResponse: boolean) => ({
          id,
          body,
          createdAt: '2026-12-27T10:30:00Z',
          isResponse,
        })
        const { api, sent } = fakeApi({
          threads: threads(
            thread({
              replies: [
                reply(40, markReply(REPLY), true),
                reply(41, 'It still breaks.', false),
              ],
            }),
          ),
        })

        await run(api, { kind: 'comment' }, RESPONSE)

        expect(sent[0].target).toEqual({ kind: 'reply', to: 30 })
      })

      it('should update its earlier reply on an edit and post no second one', async () => {
        const { api, sent } = fakeApi({
          threads: threads(
            thread({
              replies: [
                {
                  id: 40,
                  body: markReply('Fixed.'),
                  createdAt: '2026-12-27T10:30:00Z',
                  isResponse: true,
                },
              ],
            }),
          ),
          comment: {
            kind: 'read',
            value: { thread: 7, createdAt: '2026-12-27T10:30:01Z' },
          },
        })

        const record = await run(
          api,
          { kind: 'edit-comment', id: 11 },
          RESPONSE,
        )

        expect(sent.map(({ target }) => target)).toEqual([
          { kind: 'edit-thread', id: 40 },
          { kind: 'edit-comment', id: 11 },
        ])
        expect(sent[0].body).toBe(markReply(REPLY))
        expect(record).toMatchObject({
          threads: { edited: [{ file: 'a.ts' }], kept: [{ file: 'b.ts' }] },
        })
      })

      it('should send nothing when the threads cannot be read', async () => {
        const { api, sent } = fakeApi({
          threads: { kind: 'failed', detail: 'HTTP 502' },
        })

        const record = await run(api, { kind: 'comment' }, RESPONSE)

        expect(record).toMatchObject({
          reason: 'post-failed',
          mayHaveLanded: false,
          detail: expect.stringContaining('HTTP 502'),
        })
        expect(sent).toEqual([])
      })
    })

    describe('one reply', () => {
      it('should go to the comment that opened the thread, as written', async () => {
        const { api, sent } = fakeApi()

        const record = await run(
          api,
          { kind: 'reply', to: 44 },
          'It still breaks.\n',
        )

        expect(sent).toEqual([
          { target: { kind: 'reply', to: 30 }, body: 'It still breaks.\n' },
        ])
        expect(record.reason).toBe('posted')
      })

      it.each<[string, PostRead<PostedInline>]>([
        [
          'another pull request',
          { kind: 'read', value: { pull: 8, root: 30 } },
        ],
        ['no thread', { kind: 'absent' }],
      ])(
        'should refuse a comment on %s as bad-input',
        async (_name, inline) => {
          const { api, sent } = fakeApi({ inline })

          const record = await run(api, { kind: 'reply', to: 44 }, 'No.\n')

          expect(record.reason).toBe('bad-input')
          expect(sent).toEqual([])
        },
      )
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
