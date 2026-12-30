import { describe, expect, it } from 'vitest'
import {
  type DiffFile,
  findingsIn,
  inHunk,
  type ReviewThread,
  severityOf,
  splitResponse,
  splitReview,
  splitReviewEdit,
  splitStandingResponse,
} from '@/pr/threads'

const COMMIT = 'a'.repeat(40)
const REPO = 'https://github.com/o/r'
const MARKER = `<!-- review-pr: commit=${COMMIT} read-at=2026-12-27T10:00:00Z -->`

const address = (path: string, lines: string, commit = COMMIT): string =>
  `[line](${REPO}/blob/${commit}/${path}#${lines})`

/** Lines 10 to 16 of the new side: context, an added pair, and context. */
const PATCH =
  '@@ -10,6 +10,7 @@ export\n a\n b\n-old\n+new\n+more\n c\n d\n e\n@@ -40,2 +41,3 @@\n x\n+y\n z'
const FILES: readonly DiffFile[] = [
  { path: 'src/a.ts', patch: PATCH },
  { path: 'src/b.ts', patch: PATCH },
  { path: 'logo.png' },
]

const split = (body: string, commit = COMMIT) =>
  splitReview(body, findingsIn(body, REPO), { commit, files: FILES })

const review = (...lines: string[]): string =>
  ['## Review', '', '0 critical, 1 should-fix, 0 minor.', '', ...lines].join(
    '\n',
  )

describe('threads', () => {
  describe('inHunk', () => {
    it.each([
      ['an added line', 12, 12, true],
      ['a context line', 10, 10, true],
      ['the last line of a hunk', 16, 16, true],
      ['a span inside one hunk', 11, 13, true],
      ['a span running past the hunk', 15, 18, false],
      ['a span opening before the hunk', 9, 11, false],
      ['a span reaching across two hunks', 16, 41, false],
      ['a line between hunks', 20, 20, false],
      ['a span written backwards', 13, 11, false],
    ])('should answer for %s', (_name, first, last, expected) => {
      expect(inHunk(PATCH, first, last)).toBe(expected)
    })

    it('should read a hunk header giving no count as one line', () => {
      expect(inHunk('@@ -0,0 +1 @@\n+only', 1, 1)).toBe(true)
      expect(inHunk('@@ -0,0 +1 @@\n+only', 2, 2)).toBe(false)
    })

    it('should hold no line of a hunk that only deletes', () => {
      expect(inHunk('@@ -4,2 +3,0 @@\n-a\n-b', 3, 3)).toBe(false)
    })
  })

  describe('splitReview', () => {
    it('should move a finding in the diff with its bullets and drop its heading', () => {
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **should-fix** (${address('src/a.ts', 'L12')}): it breaks.`,
        '  - Read at the caller.',
        '  - Fix: change it',
        '',
        MARKER,
      )

      const result = split(body)

      expect(result.threads).toEqual([
        {
          path: 'src/a.ts',
          first: 12,
          last: 12,
          body: '**should-fix**: it breaks.\n\n- Read at the caller.\n- Fix: change it',
        },
      ])
      expect(result.body).toBe(review(MARKER))
      expect(result.opened).toEqual([
        { severity: 'should-fix', file: 'src/a.ts', line: 12 },
      ])
      expect(result.kept).toEqual([])
    })

    it('should open a span on its first line', () => {
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **minor** (${address('src/a.ts', 'L11-L13')}): no.`,
      )

      expect(split(body).threads).toEqual([
        { path: 'src/a.ts', first: 11, last: 13, body: '**minor**: no.' },
      ])
    })

    it('should open two threads for two findings on one line', () => {
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **minor** (${address('src/a.ts', 'L12')}): one.`,
        `- **minor** (${address('src/a.ts', 'L12')}): two.`,
      )

      expect(split(body).threads.map((thread) => thread.body)).toEqual([
        '**minor**: one.',
        '**minor**: two.',
      ])
    })

    it.each([
      ['a line outside every hunk', address('src/a.ts', 'L20')],
      ['a span partly outside a hunk', address('src/a.ts', 'L15-L18')],
      ['a file with no patch', address('logo.png', 'L1')],
      ['a path the diff does not list', address('src/old.ts', 'L12')],
      ['another commit', address('src/a.ts', 'L12', 'b'.repeat(40))],
      ['another repository', '[line](https://evil.example/a.ts#L12)'],
    ])('should keep a finding on %s as written', (_name, link) => {
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **minor** (${link}): no.`,
        '  - Fix: change it',
      )

      const result = split(body)

      expect(result.body).toBe(body)
      expect(result.threads).toEqual([])
      expect(result.kept).toEqual([
        expect.objectContaining({ severity: 'minor' }),
      ])
    })

    it('should keep the PR body, Testing, reviewer, focus, waiver, and marker lines', () => {
      const kept = [
        '**PR body**',
        '',
        '- **should-fix**: a ticked box names a missing file.',
        '',
      ]
      const rest = [
        '- **Waived capture:** `src/a.ts`: focus order only',
        '',
        '**Testing**',
        '',
        '- `- [ ] box` names no capability.',
        '',
        '**For the reviewer**',
        '',
        '- The split: nothing settles it.',
        '',
        '<details>',
        '<summary>Review focus, 1 checked</summary>',
        '',
        '- the case: the test',
        '',
        '</details>',
        '',
        MARKER,
        '',
      ]
      const body = review(
        ...kept,
        '**`src/a.ts`**',
        '',
        `- **minor** (${address('src/a.ts', 'L12')}): no.`,
        ...rest,
      )

      const result = split(body)

      expect(result.body).toBe(review(...kept, ...rest))
      expect(result.kept).toEqual([{ severity: 'should-fix', file: 'PR body' }])
    })

    it('should keep the callout above the counts', () => {
      const lead =
        '## Review\n\n> [!WARNING]\n> **1 finding owed**\n\n0 critical, 0 should-fix, 1 minor.\n\n'

      const { body } = split(
        `${lead}**\`src/a.ts\`**\n\n- **minor** (${address('src/a.ts', 'L12')}): no.\n\n${MARKER}\n`,
      )

      expect(body).toBe(`${lead}${MARKER}\n`)
    })

    it('should keep the heading of a file with a finding left under it', () => {
      const left = `- **minor** (${address('src/a.ts', 'L20')}): stays.`
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **minor** (${address('src/a.ts', 'L12')}): moves.`,
        left,
        '',
        '**`src/b.ts`**',
        '',
        `- **minor** (${address('src/b.ts', 'L12')}): moves.`,
        '',
        MARKER,
      )

      expect(split(body).body).toBe(
        review('**`src/a.ts`**', '', left, '', MARKER),
      )
    })

    it('should account for every finding as opened or kept', () => {
      const body = review(
        '**PR body**',
        '',
        '- **minor**: stale box.',
        '',
        '**`src/a.ts`**',
        '',
        `- **critical** (${address('src/a.ts', 'L12')}): moves.`,
        `- **minor** (${address('src/a.ts', 'L20')}): stays.`,
        '- **minor**: the whole file.',
      )

      const { opened, kept } = split(body)

      expect(opened).toHaveLength(1)
      expect(kept).toEqual([
        { severity: 'minor', file: 'PR body' },
        { severity: 'minor', file: 'src/a.ts', line: 20 },
        { severity: 'minor', file: 'src/a.ts' },
      ])
    })

    it.each([
      ['wraps to the margin', ['and the rest of the sentence.', '  - Fix: it']],
      ['has a fence at the margin', ['```ts', 'const a = 1', '```']],
      [
        'has a fence at the margin after a blank line',
        ['', '```ts', 'const a = 1', '```'],
      ],
    ])('should keep a finding whole when it %s', (_name, rest) => {
      const body = review(
        '**`src/a.ts`**',
        '',
        `- **minor** (${address('src/a.ts', 'L12')}): it breaks`,
        ...rest,
      )

      const result = split(body)

      expect(result).toMatchObject({ body, threads: [] })
      expect(result.kept).toEqual([
        { severity: 'minor', file: 'src/a.ts', line: 12 },
      ])
    })

    it('should read no finding inside a fence', () => {
      const body = review(
        '```markdown',
        `- **minor** (${address('src/a.ts', 'L12')}): a sample.`,
        '```',
      )

      expect(split(body)).toMatchObject({ body, threads: [], kept: [] })
    })

    it.each(['## Review closed', '## UI review', '## Review response'])(
      'should read no finding under %s',
      (heading) => {
        const body = `${heading}\n\n**\`src/a.ts\`**\n\n- **minor** (${address('src/a.ts', 'L12')}): no.\n`

        expect(findingsIn(body, REPO)).toEqual([])
      },
    )
  })

  const thread = (over: Partial<ReviewThread> = {}): ReviewThread => ({
    id: 1,
    review: 50,
    path: 'src/a.ts',
    first: 12,
    last: 12,
    body: '**minor**: no.',
    createdAt: '2026-12-27T10:00:00Z',
    replies: [],
    ...over,
  })

  describe('splitReviewEdit', () => {
    const finding = `- **minor** (${address('src/a.ts', 'L12')}): reworded.`

    it('should send a finding to the thread it opened and leave it out of the comment', () => {
      const body = review('**`src/a.ts`**', '', finding, '', MARKER)

      const result = splitReviewEdit(body, findingsIn(body, REPO), [thread()])

      expect(result.edits).toEqual([
        expect.objectContaining({
          id: 1,
          body: '**minor**: reworded.',
          finding: { severity: 'minor', file: 'src/a.ts', line: 12 },
        }),
      ])
      expect(result.body).toBe(review(MARKER))
    })

    it('should pair two findings on one line with their threads in order', () => {
      const body = review('**`src/a.ts`**', '', finding, finding)

      const { edits } = splitReviewEdit(body, findingsIn(body, REPO), [
        thread(),
        thread({ id: 2 }),
      ])

      expect(edits.map(({ id }) => id)).toEqual([1, 2])
    })

    it('should keep a finding that opened no thread', () => {
      const body = review('**`src/a.ts`**', '', finding)

      const result = splitReviewEdit(body, findingsIn(body, REPO), [
        thread({ first: 40, last: 40 }),
      ])

      expect(result).toMatchObject({ body, edits: [] })
      expect(result.kept).toHaveLength(1)
    })
  })

  const response = (...lines: string[]): string =>
    ['## Review response', '', 'To the code review: all fixed.', '', ...lines]
      .join('\n')
      .concat('\n')

  describe('splitResponse', () => {
    const line = '- **minor**, `a.ts` line 12: fixed in `abc1234`. It holds.'

    it('should send a line to the thread its file ending and line name', () => {
      const result = splitResponse(response(line, '', 'Docs: none.'), [
        thread(),
        thread({ id: 2, path: 'src/b.ts' }),
      ])

      expect(result.replies).toEqual([
        expect.objectContaining({
          thread: expect.objectContaining({ id: 1 }),
          text: 'Fixed in `abc1234`. It holds.',
          finding: { severity: 'minor', file: 'a.ts', line: 12 },
        }),
      ])
      expect(result.body).toBe(response('Docs: none.'))
    })

    it('should match a span on its first line', () => {
      const { replies } = splitResponse(
        response(
          '- **minor**, `src/a.ts` lines 12-14: declined. It is asked for.',
        ),
        [thread({ last: 14 })],
      )

      expect(replies.map(({ text }) => text)).toEqual([
        'Declined. It is asked for.',
      ])
    })

    it.each([
      ['first line', 'line 12'],
      ['middle line', 'line 13'],
      ['last line', 'line 14'],
      ['whole span', 'lines 12-14'],
    ])('should match a span an answer names by its %s', (_name, named) => {
      const { replies } = splitResponse(
        response(`- **minor**, \`src/a.ts\` ${named}: fixed.`),
        [thread({ last: 14 }), thread({ id: 2, first: 20, last: 22 })],
      )

      expect(replies.map((reply) => reply.thread.id)).toEqual([1])
    })

    it('should take the thread starting on the line over a span holding it', () => {
      const { replies } = splitResponse(response(line), [
        thread({ id: 2, first: 10, last: 14 }),
        thread(),
      ])

      expect(replies.map((reply) => reply.thread.id)).toEqual([1])
    })

    it.each([
      [
        'two spans hold',
        [
          thread({ first: 10, last: 14 }),
          thread({ id: 2, first: 11, last: 12 }),
        ],
      ],
      [
        'no span reaches',
        [
          thread({ first: 9, last: 11 }),
          thread({ id: 2, first: 13, last: 15 }),
        ],
      ],
    ])('should keep an answer naming a line %s', (_name, threads) => {
      const body = response(line)

      expect(splitResponse(body, threads)).toMatchObject({ body, replies: [] })
    })

    it.each([
      ['whole', ''],
      ['torn at the margin', '\ntext that runs on'],
    ])(
      'should keep an answer to a listed span that is %s and holds the line',
      (_name, tail) => {
        const body = response(line)
        const listed = findingsIn(
          review(
            '**`src/a.ts`**',
            '',
            `- **minor** (${address('src/a.ts', 'L11-L13')}): kept.${tail}`,
          ),
          REPO,
        )

        expect(
          splitResponse(body, [thread({ first: 10, last: 14 })], listed),
        ).toMatchObject({ body, replies: [] })
      },
    )

    it.each([
      ['no thread', []],
      ['two threads', [thread(), thread({ id: 2 })]],
      [
        'two files ending alike',
        [thread(), thread({ id: 2, path: 'lib/a.ts' })],
      ],
    ])('should keep a line naming %s', (_name, threads) => {
      const body = response(line)

      const result = splitResponse(body, threads)

      expect(result).toEqual({
        body,
        replies: [],
        kept: [{ severity: 'minor', file: 'a.ts', line: 12 }],
      })
    })

    describe('two answers naming one line', () => {
      const first = '- **minor**, `src/a.ts` line 12: fixed the count.'
      const second = '- **minor**, `src/a.ts` line 12: fixed the wait.'

      it.each([
        ['start on it', [thread({ id: 1 }), thread({ id: 2 })]],
        [
          'end on it, one starting a line earlier',
          [thread({ id: 1, first: 11 }), thread({ id: 2 })],
        ],
        [
          'start on it inside a wider third',
          [
            thread({ id: 3, first: 10, last: 14 }),
            thread({ id: 1 }),
            thread({ id: 2 }),
          ],
        ],
      ])('should go in order to the two threads that %s', (_name, threads) => {
        const { replies, kept } = splitResponse(
          response(first, second),
          threads,
        )

        expect(replies.map((reply) => [reply.thread.id, reply.text])).toEqual([
          [1, 'Fixed the count.'],
          [2, 'Fixed the wait.'],
        ])
        expect(kept).toEqual([])
      })

      it.each([
        ['one thread', [thread()]],
        ['three threads', [thread(), thread({ id: 2 }), thread({ id: 3 })]],
        [
          'two files ending alike',
          [thread(), thread({ id: 2, path: 'lib/src/a.ts' })],
        ],
      ])('should both stay in the comment beside %s', (_name, threads) => {
        const body = response(first, second)

        expect(splitResponse(body, threads)).toMatchObject({
          body,
          replies: [],
        })
      })

      it('should both stay when the review still lists one of the findings', () => {
        const body = response(first, second)
        const listed = findingsIn(
          review(
            '**`src/a.ts`**',
            '',
            `- **minor** (${address('src/a.ts', 'L12')}): kept.`,
          ),
          REPO,
        )

        expect(splitResponse(body, [thread()], listed)).toMatchObject({
          body,
          replies: [],
        })
      })
    })

    it('should keep every answer on a line once another line reaches a thread of theirs', () => {
      const body = response(
        '- **minor**, `src/a.ts` line 10: fixed the name.',
        '- **minor**, `src/a.ts` line 12: fixed the count.',
        '- **minor**, `src/a.ts` line 12: fixed the wait.',
      )

      expect(
        splitResponse(body, [
          thread({ first: 10, last: 14 }),
          thread({ id: 2 }),
        ]),
      ).toMatchObject({ body, replies: [] })
    })

    it('should keep two answers whose lines sit in one thread', () => {
      const body = response(
        '- **minor**, `src/a.ts` line 12: fixed the count.',
        '- **minor**, `src/a.ts` line 13: fixed the wait.',
      )

      expect(splitResponse(body, [thread({ last: 14 })])).toMatchObject({
        body,
        replies: [],
      })
    })

    it('should keep an answer to a UI box on a line a thread sits on', () => {
      const body = response(
        '- **UI box 3**, `a.ts` line 12: fixed in `abc1234`.',
      )

      const result = splitResponse(body, [thread()])

      expect(result).toMatchObject({ body, replies: [] })
      expect(result.kept).toEqual([
        { severity: 'UI box 3', file: 'a.ts', line: 12 },
      ])
    })

    it('should keep an answer whose severity is not the thread one', () => {
      const body = response('- **should-fix**, `a.ts` line 12: fixed.')

      expect(splitResponse(body, [thread()])).toMatchObject({
        body,
        replies: [],
      })
    })

    it('should tell two threads on one line apart by severity', () => {
      const { replies } = splitResponse(response(line), [
        thread({ id: 2, body: '**critical**: no.' }),
        thread(),
      ])

      expect(replies.map((reply) => reply.thread.id)).toEqual([1])
    })

    it('should keep an answer to a finding the answered review still lists', () => {
      const body = response(line)
      const listed = findingsIn(
        review(
          '**`src/a.ts`**',
          '',
          `- **minor** (${address('src/a.ts', 'L12')}): kept.`,
        ),
        REPO,
      )

      expect(splitResponse(body, [thread()], listed)).toMatchObject({
        body,
        replies: [],
      })
    })

    it('should keep a finding that names no line', () => {
      const body = response('- **minor**, `PR body`: the box is unticked.')

      const result = splitResponse(body, [thread()])

      expect(result.body).toBe(body)
      expect(result.kept).toEqual([{ severity: 'minor', file: 'PR body' }])
    })

    it('should read no answer in a bullet that names no finding', () => {
      const body = response('- `bun run check` passes.')

      expect(splitResponse(body, [thread()])).toMatchObject({ body, kept: [] })
    })

    it('should split nothing under another heading', () => {
      const body = `## Post-review findings\n\n${line}\n`

      expect(splitResponse(body, [thread()])).toEqual({
        body,
        replies: [],
        kept: [],
      })
    })
  })

  describe('splitStandingResponse', () => {
    const POSTED = '2026-12-27T11:00:00Z'
    const line = '- **minor**, `a.ts` line 12: fixed in `abc1234`. It holds.'
    const reply = (id: number, createdAt: string, isResponse = true) => ({
      id,
      createdAt,
      isResponse,
      body: 'Fixed.',
    })

    it('should send a line back to the reply this response posted', () => {
      const result = splitStandingResponse(
        response(line),
        [
          thread({
            replies: [
              reply(5, '2026-12-27T10:30:00Z'),
              reply(6, '2026-12-27T10:59:58Z'),
              reply(7, '2026-12-27T10:59:59Z', false),
              reply(8, '2026-12-27T12:00:00Z'),
            ],
          }),
        ],
        { postedAt: POSTED },
      )

      expect(result.edits.map(({ id, body }) => [id, body])).toEqual([
        [6, 'Fixed in `abc1234`. It holds.'],
      ])
      expect(result.body).toBe(response().trimEnd().concat('\n'))
    })

    it('should send two lines naming one line back to a reply each', () => {
      const { edits } = splitStandingResponse(
        response(
          '- **minor**, `src/a.ts` line 12: fixed the count.',
          '- **minor**, `src/a.ts` line 12: fixed the wait.',
        ),
        [
          thread({ first: 11, replies: [reply(5, '2026-12-27T10:59:58Z')] }),
          thread({ id: 2, replies: [reply(6, '2026-12-27T10:59:59Z')] }),
        ],
        { postedAt: POSTED },
      )

      expect(edits.map(({ id, body }) => [id, body])).toEqual([
        [5, 'Fixed the count.'],
        [6, 'Fixed the wait.'],
      ])
    })

    it('should ignore a thread opened after the response', () => {
      const { edits } = splitStandingResponse(
        response(line),
        [
          thread({ replies: [reply(6, POSTED)] }),
          thread({ id: 2, createdAt: '2026-12-27T11:30:00Z' }),
        ],
        { postedAt: POSTED },
      )

      expect(edits.map(({ id }) => id)).toEqual([6])
    })

    it('should leave a reply an earlier response sent as it is', () => {
      const body = response(line)

      const result = splitStandingResponse(
        body,
        [thread({ replies: [reply(5, '2026-12-27T10:30:00Z')] })],
        { postedAt: POSTED, reviewedAt: '2026-12-27T10:45:00Z' },
      )

      expect(result).toMatchObject({ body, edits: [] })
    })

    it('should keep a line whose thread holds no reply of this response', () => {
      const body = response(line)

      const result = splitStandingResponse(body, [thread()], {
        postedAt: POSTED,
      })

      expect(result).toMatchObject({ body, edits: [] })
      expect(result.kept).toHaveLength(1)
    })
  })

  describe('severityOf', () => {
    it.each([
      ['**critical**: no.', 'critical'],
      ['**should-fix**: no.', 'should-fix'],
      ['A remark a person left.', undefined],
      ['**Note**: a bot wrote this.', undefined],
    ])('should read %j', (body, expected) => {
      expect(severityOf(body)).toBe(expected)
    })
  })
})
