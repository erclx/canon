import { describe, expect, it } from 'vitest'
import { diffAnchor } from '@/pr/links'
import { linkPost, namesIn, type PostFacts } from '@/pr/post-links'

const REPO = 'https://github.com/acme/widgets'
const READ_AT = 'c'.repeat(40)
const FULL = `798646c04${'0'.repeat(31)}`
const COPY = 'claude/skills/review-ui/references/drive-copy.md'
const LOCAL = 'src/commands/pr/local.ts'
const RESPONSE_URL = `${REPO}/pull/7#issuecomment-5`

const blob = (path: string, lines: string, commit = READ_AT): string =>
  `${REPO}/blob/${commit}/${path}#${lines}`

const finding = (path: string, lines: string, commit?: string): string =>
  `- **should-fix** ([line](${blob(path, lines, commit)})): it breaks.`

const review = (...lines: string[]): string =>
  ['## Review', '', ...lines, ''].join('\n')

function facts(over: Partial<PostFacts> = {}): PostFacts {
  return {
    repoUrl: REPO,
    number: 7,
    commits: new Map([['798646c04', FULL]]),
    changed: [COPY, LOCAL],
    reviews: [
      { body: review(finding(COPY, 'L123'), finding(LOCAL, 'L366-L371')) },
    ],
    comments: [{ url: RESPONSE_URL, body: '## Review response\n\nFixed.' }],
    ...over,
  }
}

/** The one line under a heading, as the post would carry it. */
function linkLine(heading: string, line: string, over?: Partial<PostFacts>) {
  const { body } = linkPost(`${heading}\n\n${line}\n`, facts(over))
  return body.slice(heading.length + 2, -1)
}

const COMMIT_LINK = `[\`798646c04\`](${REPO}/commit/${FULL})`

describe('linkPost', () => {
  describe('commits', () => {
    it.each([
      '## Review',
      '## Review response',
      '## Review closed',
      '## Rebase',
      '## UI review',
      '## UI review closed',
    ])('should link a known commit under %s', (heading) => {
      expect(linkLine(heading, 'Fixed in `798646c04`.')).toBe(
        `Fixed in ${COMMIT_LINK}.`,
      )
    })

    it('should leave a hex word GitHub knows no commit for plain', () => {
      const line = 'The color `deadbeef` stays.'

      expect(linkLine('## Review response', line)).toBe(line)
    })

    it.each(['## Post-review findings', '## Notes', 'A summary.'])(
      'should leave a post opening on %s as written',
      (opening) => {
        const body = `${opening}\n\nFixed in \`798646c04\`.\n`

        expect(linkPost(body, facts())).toEqual({ body, linked: 0 })
      },
    )
  })

  describe('findings in a response', () => {
    it('should copy the reviewed address for a short name and its line', () => {
      expect(
        linkLine('## Review response', '- `drive-copy.md` line 123: fixed.'),
      ).toBe(`- [\`drive-copy.md\` line 123](${blob(COPY, 'L123')}): fixed.`)
    })

    it.each(['lines 366-371', 'line 366'])(
      'should match a span named as %s by its first line',
      (lines) => {
        expect(linkLine('## Review response', `\`local.ts\` ${lines}`)).toBe(
          `[\`local.ts\` ${lines}](${blob(LOCAL, 'L366-L371')})`,
        )
      },
    )

    it('should match a span by a line inside it', () => {
      expect(linkLine('## Review response', '`local.ts` line 371')).toBe(
        `[\`local.ts\` line 371](${blob(LOCAL, 'L366-L371')})`,
      )
    })

    it('should leave a line two reviewed spans hold plain', () => {
      const line = '`local.ts` line 368: fixed.'
      const reviews = [
        {
          body: review(
            finding(LOCAL, 'L366-L371'),
            finding(LOCAL, 'L360-L368'),
          ),
        },
      ]

      expect(linkLine('## Review response', line, { reviews })).toBe(line)
    })

    it.each([
      ['another line', '`drive-copy.md` line 124'],
      ['a name that only ends alike', '`copy.md` line 123'],
      ['a file with no line', '`drive-copy.md`'],
    ])('should leave %s plain', (_name, line) => {
      expect(linkLine('## Review response', line)).toBe(line)
    })

    it('should leave a name two reviewed files share on one line plain', () => {
      const line = '`index.md` line 4: fixed.'
      const reviews = [
        {
          body: review(
            finding('a/index.md', 'L4'),
            finding('b/index.md', 'L4'),
          ),
        },
      ]

      expect(
        linkLine('## Review response', line, {
          reviews,
          changed: ['a/index.md', 'b/index.md'],
        }),
      ).toBe(line)
    })

    it('should escape a path holding parentheses', () => {
      const path = 'app/(site)/page.tsx'
      const reviews = [{ body: review(finding(path, 'L9')) }]
      const escaped = 'app/%28site%29/page.tsx'

      expect(
        linkLine('## Review response', '`page.tsx` line 9', {
          reviews,
          changed: [path],
        }),
      ).toBe(`[\`page.tsx\` line 9](${blob(escaped, 'L9')})`)
    })

    it.each([
      [
        'an address in another repository',
        `https://evil.example/blob/${READ_AT}/${COPY}#L4`,
      ],
      [
        'an address that carries a second link',
        `${REPO}/blob/${READ_AT}/${COPY}#L4)[here](https://evil.example/${COPY}#L4`,
      ],
      [
        'an address that climbs out of the repository',
        `${REPO}/blob/../../../../evil/repo/blob/main/${COPY}#L4`,
      ],
      ['a branch for a commit', `${REPO}/blob/main/${COPY}#L4`],
      [
        'a file the pull request did not change',
        blob('other/drive-copy.md', 'L4'),
      ],
    ])('should leave a line plain when its review holds %s', (_name, url) => {
      const line = '`drive-copy.md` line 4'
      const reviews = [{ body: review(`- **minor** ([line 4](${url})): no.`) }]

      expect(linkLine('## Review response', line, { reviews })).toBe(line)
    })

    it('should read the newest open review past a later close', () => {
      const newer = 'd'.repeat(40)
      const reviews = [
        { body: review(finding(COPY, 'L123')) },
        { body: review(finding(COPY, 'L123', newer)) },
        { body: '## Review closed\n\nDone.\n' },
        { body: '## UI review\n\nOwed.\n' },
      ]

      expect(
        linkLine('## Review response', '`drive-copy.md` line 123', { reviews }),
      ).toBe(`[\`drive-copy.md\` line 123](${blob(COPY, 'L123', newer)})`)
    })

    it('should keep an edited response on the review it answered', () => {
      const reviews = [
        {
          body: review(finding(COPY, 'L123')),
          submittedAt: '2026-12-27T18:00:03Z',
        },
        {
          body: review(finding(COPY, 'L123', 'd'.repeat(40))),
          submittedAt: '2026-12-27T18:05:12Z',
        },
      ]

      expect(
        linkLine('## Review response', '`drive-copy.md` line 123', {
          reviews,
          answeredBy: '2026-12-27T18:04:11Z',
        }),
      ).toBe(`[\`drive-copy.md\` line 123](${blob(COPY, 'L123')})`)
    })
  })

  describe('a close', () => {
    it('should link a changed file to its diff', () => {
      expect(linkLine('## Review closed', `- \`${LOCAL}\`: holds`)).toBe(
        `- [\`${LOCAL}\`](${REPO}/pull/7/files#${diffAnchor(LOCAL)}): holds`,
      )
    })

    it('should leave a file the pull request did not change plain', () => {
      const line = '- `src/other.ts`: holds'

      expect(linkLine('## Review closed', line)).toBe(line)
    })

    it('should leave a changed file named under another heading plain', () => {
      const line = `**\`${LOCAL}\`**`

      expect(linkLine('## Review', line)).toBe(line)
    })

    it.each(['1 prior finding addressed', '5 prior findings addressed'])(
      'should link the words in "%s" to the newest response',
      (words) => {
        const comments = [
          { url: `${REPO}/old`, body: '## Review response\n\nOne.' },
          { url: RESPONSE_URL, body: '## Review response\r\n\r\nTwo.' },
          { url: `${REPO}/other`, body: '## Rebase\n\nThree.' },
        ]
        const [count, ...rest] = words.split(' ')

        expect(linkLine('## Review closed', words, { comments })).toBe(
          `${count} [${rest.join(' ')}](${RESPONSE_URL})`,
        )
      },
    )

    it('should leave the words plain when nobody responded', () => {
      const line = '5 prior findings addressed'

      expect(linkLine('## Review closed', line, { comments: [] })).toBe(line)
    })
  })

  describe('text kept as written', () => {
    it.each([
      [
        'a capture waiver',
        `- **Waived capture:** \`${LOCAL}\`: seen at \`798646c04\``,
      ],
      ['a reel waiver', '- **Waived reel:** shown at `798646c04`'],
      ['an undriven waiver', '- **Waived undriven:** 2: held by `798646c04`'],
      ['a marker', '<!-- review-pr: commit=`798646c04` read-at=x -->'],
      ['a fenced line', '```text\n`798646c04`\n```'],
      ['a quoted fence', '> ```text\n> `798646c04`\n> ```'],
      ['a linked commit', '[`798646c04`](https://example.com/a)'],
      ['a commit inside a longer label', '[at `798646c04` now](https://x.io)'],
    ])('should not touch %s', (_name, line) => {
      expect(linkLine('## Review closed', line)).toBe(line)
    })

    it('should add nothing to its own output', () => {
      const once = linkPost(
        `## Review closed\n\n5 prior findings addressed at \`798646c04\`.\n\n- \`${LOCAL}\`: holds\n`,
        facts(),
      )

      expect(once.linked).toBe(3)
      expect(linkPost(once.body, facts())).toEqual({
        body: once.body,
        linked: 0,
      })
    })

    it('should keep line endings and trailing newlines', () => {
      const { body } = linkPost(
        '## Rebase\r\n\r\nOnto `798646c04`.\r\n\r\n',
        facts(),
      )

      expect(body).toBe(`## Rebase\r\n\r\nOnto ${COMMIT_LINK}.\r\n\r\n`)
    })
  })
})

describe('namesIn', () => {
  it('should name each commit once and no other read for a rebase', () => {
    expect(
      namesIn('## Rebase\n\n`798646c04`, `798646c04`, and `a.md` line 3\n'),
    ).toEqual({
      commits: ['798646c04'],
      hasFindings: false,
      hasFiles: false,
      hasResponse: false,
    })
  })

  it('should ask for the review when a response names a line', () => {
    expect(
      namesIn('## Review response\n\n`a.md` line 3: fixed.\n'),
    ).toMatchObject({ commits: [], hasFindings: true })
  })

  it('should ask for the files and the thread when a close names both', () => {
    expect(
      namesIn('## Review closed\n\n1 prior finding addressed.\n\n- `a.md`\n'),
    ).toMatchObject({ hasFiles: true, hasResponse: true })
  })
})
