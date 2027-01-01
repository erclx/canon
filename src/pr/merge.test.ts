import { describe, expect, it } from 'vitest'
import type { MainPull } from '@/git/worktree'
import type { FullRunReading } from '@/pr/full-run'
import type { BaseReading, ChecksGate } from '@/pr/lift'
import {
  botKind,
  coAuthorLines,
  composeBotDescription,
  composeDescription,
  merge,
  type GhAnswer,
  type GhFailed,
  type MergeApi,
  type MergeOutcome,
  type MergePull,
  type MergeRecord,
  hasOutsideCommit,
  mergeTitle,
  pageMarkup,
} from '@/pr/merge'
import type { RestCommit } from '@/pr/rest'
import type { TaskSettlement } from '@/tasks/settle'

const HEAD = '9b1f2c3d4e5f60718293a4b5c6d7e8f901234567'
const MERGED_SHA = 'c0ffee0000000000000000000000000000000000'

const BODY = [
  '## Summary',
  '',
  '- `canon pr merge` squash-merges one ready pull request',
  '- It refuses a draft',
  '',
  '## Key changes',
  '',
  '- Add `src/pr/merge.ts`',
  '- Register `pr merge`',
  '',
  '## Technical context',
  '',
  '- The merge goes through REST, since the proxy refuses GraphQL',
  '',
  '## Testing',
  '',
  '- [x] `bun run check`',
  '- [x] UI pass, 3 of 3 boxes passed at `9b1f2c3` <!-- pr-ui-pass -->',
  '',
  '## For the reviewer',
  '',
  '- Look at the head pin',
  '',
].join('\n')

const SUMMARY_BLOCK =
  '## Summary\n\n- `canon pr merge` squash-merges one ready pull request\n- It refuses a draft'
const KEY_CHANGES_BLOCK =
  '## Key changes\n\n- Add `src/pr/merge.ts`\n- Register `pr merge`'
const CONTEXT_BLOCK =
  '## Technical context\n\n- The merge goes through REST, since the proxy refuses GraphQL'

describe('composeDescription', () => {
  it('should keep Summary, Key changes, and Technical context in that order and nothing else', () => {
    expect(composeDescription(BODY)).toEqual({
      kind: 'composed',
      description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}`,
    })
  })

  it('should keep the sections in that order when the body writes them in another', () => {
    const body = `${CONTEXT_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${SUMMARY_BLOCK}\n`

    expect(composeDescription(body)).toEqual({
      kind: 'composed',
      description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}`,
    })
  })

  it('should drop a marker line that sits inside a kept section and keep its neighbours', () => {
    const body = BODY.replace(
      '- It refuses a draft',
      '- It refuses a draft\n- [ ] UI pass, not run at `9b1f2c3` <!-- pr-ui-pass -->\n- It refuses a closed pull request',
    )

    const composed = composeDescription(body)

    expect(composed).toMatchObject({ kind: 'composed' })
    const description = composed.kind === 'composed' ? composed.description : ''
    expect(description).not.toContain('pr-ui-pass')
    expect(description).toContain(
      '- It refuses a draft\n- It refuses a closed pull request',
    )
  })

  it('should compose two sections when the body has no Technical context', () => {
    const body = `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n## Testing\n\n- [x] check\n`

    expect(composeDescription(body)).toEqual({
      kind: 'composed',
      description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}`,
    })
  })

  it('should leave no bare heading when Technical context is empty', () => {
    const body = `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n## Technical context\n\n## Testing\n`

    expect(composeDescription(body)).toEqual({
      kind: 'composed',
      description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}`,
    })
  })

  it('should compose a lowercase heading and a CRLF body', () => {
    const body = `## summary\r\n\r\n- one\r\n\r\n## KEY CHANGES\r\n\r\n- two\r\n`

    expect(composeDescription(body)).toEqual({
      kind: 'composed',
      description: '## Summary\n\n- one\n\n## Key changes\n\n- two',
    })
  })

  it('should keep a fenced heading in the text and end nothing at it', () => {
    const body = [
      '## Summary',
      '',
      '```md',
      '## Not a heading',
      '```',
      '',
      '- after the fence',
      '',
      KEY_CHANGES_BLOCK,
    ].join('\n')

    const composed = composeDescription(body)

    expect(composed).toMatchObject({ kind: 'composed' })
    const description = composed.kind === 'composed' ? composed.description : ''
    expect(description).toContain('```md\n## Not a heading\n```')
    expect(description).toContain('- after the fence')
  })

  it('should refuse missing-summary when the heading is absent', () => {
    expect(composeDescription(KEY_CHANGES_BLOCK)).toEqual({
      kind: 'refused',
      reason: 'missing-summary',
    })
  })

  it('should refuse missing-summary when the heading sits over a blank line', () => {
    const body = `## Summary\n\n\n${KEY_CHANGES_BLOCK}`

    expect(composeDescription(body)).toEqual({
      kind: 'refused',
      reason: 'missing-summary',
    })
  })

  it('should refuse missing-summary when only a pass line fills it', () => {
    const body = `## Summary\n\n- [ ] UI pass <!-- pr-ui-pass -->\n\n${KEY_CHANGES_BLOCK}`

    expect(composeDescription(body)).toEqual({
      kind: 'refused',
      reason: 'missing-summary',
    })
  })

  it('should refuse missing-key-changes when the heading is absent', () => {
    expect(composeDescription(SUMMARY_BLOCK)).toEqual({
      kind: 'refused',
      reason: 'missing-key-changes',
    })
  })
})

const DIFF_URL = `https://github.com/acme/widgets/pull/7/files#diff-${'a'.repeat(64)}`

/** The Key changes text a body composes to, without its heading. */
function composedKeyChanges(...lines: string[]): string {
  const composed = composeDescription(
    [SUMMARY_BLOCK, '', '## Key changes', '', ...lines].join('\n'),
  )
  const description = composed.kind === 'composed' ? composed.description : ''
  return description.slice(`${SUMMARY_BLOCK}\n\n## Key changes\n\n`.length)
}

describe('composeDescription over a folded file list', () => {
  it('should drop the fold tags and the summary line and keep every group', () => {
    const text = composedKeyChanges(
      '<details>',
      '<summary>Files by area, 2 groups</summary>',
      '',
      '**Commands**',
      '',
      '- Add `src/a.ts`.',
      '',
      '**Tests**',
      '',
      '- Cover `src/a.test.ts`.',
      '',
      '</details>',
    )

    expect(text).toBe(
      '**Commands**\n\n- Add `src/a.ts`.\n\n**Tests**\n\n- Cover `src/a.test.ts`.',
    )
  })

  it('should leave one blank line where two folds met', () => {
    const text = composedKeyChanges(
      '<details>',
      '<summary>One</summary>',
      '',
      '- Add `src/a.ts`.',
      '',
      '</details>',
      '',
      '<details>',
      '<summary>Two</summary>',
      '',
      '- Add `src/b.ts`.',
      '',
      '</details>',
    )

    expect(text).toBe('- Add `src/a.ts`.\n\n- Add `src/b.ts`.')
  })

  it('should keep the tags a fenced example quotes, with its blank lines', () => {
    const example = [
      '```html',
      '<details>',
      '<summary>Base</summary>',
      '',
      '',
      '</details>',
      '```',
    ].join('\n')

    expect(composedKeyChanges('- Print a fold.', '', example)).toBe(
      `- Print a fold.\n\n${example}`,
    )
  })

  it('should keep a bullet that names a tag in its own words', () => {
    const bullet = '- Drop `<details>` and </details> from the commit.'

    expect(composedKeyChanges(bullet)).toBe(bullet)
  })

  it('should turn a path linked to its diff back into a code span', () => {
    expect(
      composedKeyChanges(
        `- Move [\`src/a.ts\`](${DIFF_URL}) into [\`src/b.ts:12\`](${DIFF_URL}).`,
      ),
    ).toBe('- Move `src/a.ts` into `src/b.ts:12`.')
  })

  it('should keep a link that points anywhere but a diff', () => {
    const bullet = '- Follow [`git trailers`](https://git-scm.com/docs).'

    expect(composedKeyChanges(bullet)).toBe(bullet)
  })

  it.each([
    ['a tag with its summary on one line', '<details><summary>Files</summary>'],
    ['an open tag', '<details open>'],
    ['a tag carrying attributes', '<details class="files" open>'],
  ])('should drop %s', (_, opening) => {
    expect(
      composedKeyChanges(opening, '', '- Add `src/a.ts`.', '', '</details>'),
    ).toBe('- Add `src/a.ts`.')
  })

  it('should leave out an attribution line that ends the description', () => {
    expect(
      composedKeyChanges(
        '- Add `src/a.ts`.',
        '',
        '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
        '',
      ),
    ).toBe('- Add `src/a.ts`.')
  })

  it('should keep a bullet that names the attribution line', () => {
    const bullet = '- Drop the `🤖 Generated with` line.'

    expect(composedKeyChanges(bullet)).toBe(bullet)
  })

  it('should refuse missing-key-changes when the fold holds nothing', () => {
    const body = `${SUMMARY_BLOCK}\n\n## Key changes\n\n<details>\n<summary>Files</summary>\n\n</details>\n`

    expect(composeDescription(body)).toEqual({
      kind: 'refused',
      reason: 'missing-key-changes',
    })
  })
})

/** The commit's Technical context, from a body whose section holds the lines. */
function composedContext(...lines: string[]): string {
  const composed = composeDescription(
    [
      SUMMARY_BLOCK,
      '',
      '## Technical context',
      '',
      ...lines,
      '',
      KEY_CHANGES_BLOCK,
    ].join('\n'),
  )
  const description = composed.kind === 'composed' ? composed.description : ''
  return description.split('\n\n## Technical context\n\n')[1] ?? ''
}

describe('composeDescription over a folded Technical context', () => {
  const REASONS =
    '**One verb.** It holds the order.\n\n**No flag.** Nothing asks for one.'

  it('should keep every reason and drop the fold around them', () => {
    expect(
      composedContext(
        '<details>',
        '<summary>Decisions and their reasons</summary>',
        '',
        REASONS,
        '',
        '</details>',
      ),
    ).toBe(REASONS)
  })

  it('should keep reasons nobody folded as written', () => {
    expect(composedContext(REASONS)).toBe(REASONS)
  })

  it('should keep the tags a fenced example quotes inside the fold', () => {
    const example = [
      '```html',
      '<details>',
      '<summary>Base</summary>',
      '',
      '',
      '</details>',
      '```',
    ].join('\n')

    expect(
      composedContext(
        '<details>',
        '<summary>Decisions and their reasons</summary>',
        '',
        REASONS,
        '',
        example,
        '',
        '</details>',
      ),
    ).toBe(`${REASONS}\n\n${example}`)
  })

  it('should leave a link to a diff as the reason wrote it', () => {
    const reason = `**One home.** It sits in [\`src/a.ts\`](${DIFF_URL}).`

    expect(composedContext(reason)).toBe(reason)
  })
})

const CLAUDE_CREDIT = 'Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>'

describe('coAuthorLines', () => {
  it('should credit one address once across commits, by its first spelling', () => {
    expect(
      coAuthorLines([
        `feat: one\n\nWhy.\n\n${CLAUDE_CREDIT}`,
        'fix: two\n\nco-authored-by: Claude <NoReply@anthropic.com>',
      ]),
    ).toEqual([CLAUDE_CREDIT])
  })

  it('should keep each address in commit order beside another trailer', () => {
    expect(
      coAuthorLines([
        `feat: one\n\nSigned-off-by: Sam <sam@example.com>\n${CLAUDE_CREDIT}`,
        'fix: two\r\n\r\nCo-authored-by: Ada <ada@example.com>\r\n',
      ]),
    ).toEqual([CLAUDE_CREDIT, 'Co-Authored-By: Ada <ada@example.com>'])
  })

  it('should credit nobody for a line quoted above the last paragraph', () => {
    expect(
      coAuthorLines([
        `docs: explain credit\n\n${CLAUDE_CREDIT}\n\nThat line is an example.`,
      ]),
    ).toEqual([])
  })

  it('should credit nobody when no commit carries the line', () => {
    expect(coAuthorLines(['feat: one', 'fix: two\n\nWhy.'])).toEqual([])
  })
})

describe('merge crediting co-authors', () => {
  it('should end the squash message on the credit the commits carry', async () => {
    const { api, puts } = harness({
      commits: [`feat: one\n\n${CLAUDE_CREDIT}`],
    })

    await merge(api, { number: 2544, isDryRun: false })

    expect(puts[0]?.description).toBe(
      `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}\n\n${CLAUDE_CREDIT}`,
    )
  })

  it('should show the credit on a dry run', async () => {
    const { api } = harness({ commits: [`feat: one\n\n${CLAUDE_CREDIT}`] })

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record.description?.endsWith(`\n\n${CLAUDE_CREDIT}`)).toBe(true)
  })

  it('should merge with no credit when the commits could not be read', async () => {
    const { api, puts } = harness({ commits: null })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'merged', isOk: true })
    expect(puts[0]?.description).toBe(
      `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}`,
    )
  })
})

describe('mergeTitle', () => {
  it('should append the pull request number the way the web merge does', () => {
    expect(mergeTitle('feat(pr): add a merge verb', 2544)).toBe(
      'feat(pr): add a merge verb (#2544)',
    )
  })
})

const RELEASE_BODY = [
  ':robot: I have created a release *beep* *boop*',
  '---',
  '',
  '',
  '## [5.58.0](https://github.com/erclx/canon/compare/v5.57.0...v5.58.0) (2026-10-24)',
  '',
  '',
  '### Features',
  '',
  '* **skills:** offer a restructure before document-repair rewrites ([#2648](https://github.com/erclx/canon/issues/2648)) ([7c2776a](https://github.com/erclx/canon/commit/7c2776a))',
  '',
  '### Bug Fixes',
  '',
  '* **context:** count table rows toward no folder paragraph ([#2646](https://github.com/erclx/canon/issues/2646)) ([a99b020](https://github.com/erclx/canon/commit/a99b020))',
  '',
  '---',
  'This PR was generated with [Release Please](https://github.com/googleapis/release-please). See [documentation](https://github.com/googleapis/release-please#release-please).',
].join('\n')

const RELEASE_CHANGELOG = RELEASE_BODY.split('\n')
  .slice(4, 14)
  .join('\n')
  .trim()

const DEPENDABOT_LEAD = [
  'Bumps the bun group with 3 updates:',
  '',
  '| Package | From | To |',
  '| --- | --- | --- |',
  '| [vitest](https://github.com/vitest-dev/vitest) | `4.0.1` | `4.0.2` |',
  '| [typescript](https://github.com/microsoft/TypeScript) | `5.9.2` | `5.9.3` |',
  '| [zod](https://github.com/colinhacks/zod) | `4.1.1` | `4.1.2` |',
].join('\n')

const DEPENDABOT_BODY = [
  DEPENDABOT_LEAD,
  '',
  'Updates `vitest` from 4.0.1 to 4.0.2',
  '<details>',
  '<summary>Release notes</summary>',
  '<p><em>Sourced from <a href="https://github.com/vitest-dev/vitest/releases">vitest releases</a>.</em></p>',
  '</details>',
  '',
  'Updates `typescript` from 5.9.2 to 5.9.3',
  '<details>',
  '<summary>Commits</summary>',
  '</details>',
  '',
  '_Description has been truncated_',
].join('\n')

describe('botKind', () => {
  it('should read a release-please branch whose body opens on the robot line as release-please', () => {
    expect(
      botKind({
        branch: 'release-please--branches--main--components--canon',
        body: RELEASE_BODY,
        isBotAuthor: false,
      }),
    ).toBe('release-please')
  })

  it('should read a dependabot branch authored by a bot as dependabot', () => {
    expect(
      botKind({
        branch: 'dependabot/bun/bun-0523db4276',
        body: DEPENDABOT_BODY,
        isBotAuthor: true,
      }),
    ).toBe('dependabot')
  })

  it('should leave a human pull request on a dependabot branch on the human path', () => {
    expect(
      botKind({
        branch: 'dependabot/bun/bun-0523db4276',
        body: DEPENDABOT_BODY,
        isBotAuthor: false,
      }),
    ).toBeUndefined()
  })

  it('should leave a human pull request on a release-please branch on the human path', () => {
    expect(
      botKind({
        branch: 'release-please--branches--main--components--canon',
        body: BODY,
        isBotAuthor: false,
      }),
    ).toBeUndefined()
  })

  it('should leave an ordinary branch on the human path', () => {
    expect(
      botKind({ branch: 'feat/x', body: RELEASE_BODY, isBotAuthor: true }),
    ).toBeUndefined()
  })
})

describe('hasOutsideCommit', () => {
  const by = (
    login: string | undefined,
    parents = 1,
    committer: string | undefined = 'web-flow',
  ): RestCommit => ({
    author: login === undefined ? null : { login },
    committer: committer === undefined ? null : { login: committer },
    parents: Array.from({ length: parents }, () => ({})),
  })

  it.each<[string, RestCommit[], boolean]>([
    ['only the bot committed', [by('dependabot[bot]')], false],
    [
      'a person merged the base in',
      [by('dependabot[bot]'), by('erclx', 2)],
      false,
    ],
    [
      'a person committed after a merge of the base',
      [by('dependabot[bot]'), by('erclx', 2), by('erclx')],
      true,
    ],
    [
      'another bot committed',
      [by('dependabot[bot]'), by('github-actions[bot]')],
      true,
    ],
    [
      'GitHub links a commit to no account',
      [by('dependabot[bot]'), by(undefined)],
      true,
    ],
    [
      'a person amended the commit the bot wrote',
      [by('dependabot[bot]', 1, 'erclx')],
      true,
    ],
    [
      'the bot is its own committer',
      [by('dependabot[bot]', 1, 'dependabot[bot]')],
      false,
    ],
    [
      'GitHub links the committer to no account',
      [{ ...by('dependabot[bot]'), committer: null }],
      true,
    ],
    ['a commit lists no parents', [{ author: { login: 'erclx' } }], true],
  ])('should read a branch where %s', (_name, commits, expected) => {
    expect(hasOutsideCommit(commits)).toBe(expected)
  })
})

describe('composeBotDescription for release-please', () => {
  it('should keep the changelog and drop the robot line, both dividers, and the footer', () => {
    expect(composeBotDescription('release-please', RELEASE_BODY)).toEqual({
      kind: 'composed',
      description: RELEASE_CHANGELOG,
    })
  })

  it('should compose the same changelog from Windows line endings', () => {
    const composed = composeBotDescription(
      'release-please',
      RELEASE_BODY.replaceAll('\n', '\r\n'),
    )

    expect(composed).toEqual({
      kind: 'composed',
      description: RELEASE_CHANGELOG,
    })
  })

  it('should keep the changelog when the footer is missing', () => {
    const body = RELEASE_BODY.split('\n').slice(0, -2).join('\n')

    expect(composeBotDescription('release-please', body)).toEqual({
      kind: 'composed',
      description: RELEASE_CHANGELOG,
    })
  })

  it('should refuse missing-summary when nothing is left after the drops', () => {
    const body = ':robot: I have created a release *beep* *boop*\n---\n---\n'

    expect(composeBotDescription('release-please', body)).toEqual({
      kind: 'refused',
      reason: 'missing-summary',
    })
  })
})

describe('composeBotDescription for dependabot', () => {
  it('should keep the lead and table and cut at the first Updates line', () => {
    expect(composeBotDescription('dependabot', DEPENDABOT_BODY)).toEqual({
      kind: 'composed',
      description: DEPENDABOT_LEAD,
    })
  })

  it('should keep the whole body when neither an Updates line nor a details block exists', () => {
    expect(composeBotDescription('dependabot', DEPENDABOT_LEAD)).toEqual({
      kind: 'composed',
      description: DEPENDABOT_LEAD,
    })
  })

  it('should cut a single-package body at its first details block', () => {
    const lead =
      'Bumps [actions/checkout](https://github.com/actions/checkout) from 4.2.1 to 4.2.2.'
    const body = [
      lead,
      '<details>',
      '<summary>Release notes</summary>',
      '<p><em>Sourced from <a href="https://github.com/actions/checkout/releases">actions/checkout\'s releases</a>.</em></p>',
      '</details>',
      '',
      'Dependabot will resolve any conflicts with this PR as long as you do not alter it yourself.',
    ].join('\n')

    expect(composeBotDescription('dependabot', body)).toEqual({
      kind: 'composed',
      description: lead,
    })
  })

  it('should refuse missing-summary when the body is empty', () => {
    expect(composeBotDescription('dependabot', '\n  \n')).toEqual({
      kind: 'refused',
      reason: 'missing-summary',
    })
  })
})

interface Fixture {
  pull?: Partial<MergePull> | null | { kind: 'failed'; answer?: GhAnswer }
  checks?: ChecksGate | null
  outcome?: MergeOutcome
  mainPull?: MainPull
  board?: TaskSettlement
  standing?: BaseReading
  /** No run is owed when absent, and null is a failed read. */
  fullRun?: FullRunReading | null
  /** What the read just before the write answers, defaulting to no hold. */
  heldLater?: boolean | GhFailed
  /** The branch's commit messages, or null for a read GitHub refused. */
  commits?: readonly string[] | null
}

interface Harness {
  readonly api: MergeApi
  readonly puts: { title: string; description: string; sha: string }[]
  readonly pulls: { count: number }
  /** The pull count each board read saw, so a test can tell which ran first. */
  readonly boards: number[]
  readonly standings: { head: string; base: string }[]
  /** Each message handed out, with the writes sent before it. */
  readonly shown: { title: string; description: string; putsBefore: number }[]
}

function harness(fixture: Fixture = {}): Harness {
  const puts: Harness['puts'] = []
  const pulls = { count: 0 }
  const boards: number[] = []
  const standings: Harness['standings'] = []
  const shown: Harness['shown'] = []
  const failedPull =
    fixture.pull != null && 'kind' in fixture.pull ? fixture.pull : undefined
  const pull: MergePull = {
    isOpen: true,
    isDraft: false,
    isHeld: false,
    title: 'feat(pr): add a merge verb',
    body: BODY,
    head: HEAD,
    branch: 'feat/add-merge-verb',
    base: 'main',
    isBotAuthor: false,
    number: 2544,
    ...(failedPull === undefined && fixture.pull !== null ? fixture.pull : {}),
  }
  const api: MergeApi = {
    readPull: async () =>
      fixture.pull === null ? { kind: 'failed' } : (failedPull ?? pull),
    readChecks: async () =>
      fixture.checks === null
        ? undefined
        : (fixture.checks ?? { state: 'passing', isConflicted: false }),
    readStanding: async (head, base) => {
      standings.push({ head, base })
      return fixture.standing ?? { standing: 'fresh' }
    },
    readFullRun: async () =>
      fixture.fullRun === null
        ? undefined
        : (fixture.fullRun ?? { state: 'not-owed' }),
    readCommitMessages: async () =>
      fixture.commits === null ? undefined : (fixture.commits ?? []),
    readHold: async () => fixture.heldLater ?? false,
    showMessage: (message) => {
      shown.push({ ...message, putsBefore: puts.length })
    },
    putMerge: async (request) => {
      puts.push(request)
      return fixture.outcome ?? { kind: 'merged', sha: MERGED_SHA }
    },
    pullMain: async () => {
      pulls.count += 1
      return fixture.mainPull ?? { outcome: 'pulled', reason: 'fast-forwarded' }
    },
    readBoard: async () => {
      boards.push(pulls.count)
      return fixture.board ?? { state: 'no-task' }
    },
  }
  return { api, puts, pulls, boards, standings, shown }
}

const RUN = 'https://github.com/erclx/frameboard/actions/runs/45560474777'
const PENDING_TABLE = [
  '## Outcome',
  '',
  '| what | Result | baseline | conditions |',
  '| --- | --- | --- | --- |',
  `| scan | pending | 4 ms | [run](${RUN}) |`,
].join('\n')

describe('merge over a pending measurement', () => {
  it('should refuse and send no write while a results row reads pending', async () => {
    const { api, puts } = harness({
      pull: { body: `${BODY}\n\n${PENDING_TABLE}\n` },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'measurement-pending',
      isOk: false,
      pending: [{ row: 'scan', run: RUN }],
    })
    expect(puts).toEqual([])
  })

  it('should refuse a dry run the same way', async () => {
    const { api } = harness({ pull: { body: `${BODY}\n\n${PENDING_TABLE}\n` } })

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record.reason).toBe('measurement-pending')
  })

  it('should merge a release body that quotes a pending row', async () => {
    const { api, puts } = harness({
      pull: {
        body: `${RELEASE_BODY}\n\n${PENDING_TABLE}\n`,
        branch: 'release-please--branches--main--components--canon',
      },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'merged', isOk: true })
    expect(puts).toHaveLength(1)
  })
})

describe('merge over a hold', () => {
  it('should refuse a held pull request and send no write', async () => {
    const { api, puts } = harness({ pull: { isHeld: true } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toEqual({ reason: 'held', isOk: false, number: 2544 })
    expect(puts).toEqual([])
  })

  it('should refuse a dry run over a held pull request the same way', async () => {
    const { api } = harness({ pull: { isHeld: true } })

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record.reason).toBe('held')
  })

  it('should refuse a hold that arrived while the checks were read', async () => {
    const { api, puts, shown } = harness({ heldLater: true })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'held', isOk: false })
    expect(puts).toEqual([])
    expect(shown).toEqual([])
  })

  it('should send no write when the last hold read fails', async () => {
    const { api, puts } = harness({
      heldLater: { kind: 'failed', answer: { status: 502 } },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'gh-failed',
      failure: { step: 'pull', status: 502 },
    })
    expect(puts).toEqual([])
  })

  it('should hold a bot pull request too', async () => {
    const { api, puts } = harness({
      pull: {
        body: RELEASE_BODY,
        branch: 'release-please--branches--main--components--canon',
        isHeld: true,
      },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.reason).toBe('held')
    expect(puts).toEqual([])
  })
})

describe('merge reading the base standing', () => {
  it('should merge a fresh head after reading its standing against the base', async () => {
    const { api, puts, standings } = harness()

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'merged', isOk: true })
    expect(record.moved).toBeUndefined()
    expect(standings).toEqual([{ head: HEAD, base: 'main' }])
    expect(puts).toHaveLength(1)
  })

  it('should refuse standing-stale and name the files the base changed', async () => {
    const { api, puts } = harness({
      standing: { standing: 'stale', moved: ['src/pr/merge.ts'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'standing-stale',
      isOk: false,
      moved: ['src/pr/merge.ts'],
    })
    expect(puts).toEqual([])
  })

  it('should name the release-please bot kind on a stale release pull request', async () => {
    const { api } = harness({
      pull: {
        branch: 'release-please--branches--main--components--canon',
        body: RELEASE_BODY,
      },
      standing: { standing: 'stale', moved: ['package.json'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'standing-stale',
      bot: 'release-please',
    })
  })

  it('should name the dependabot bot kind on a stale Dependabot pull request', async () => {
    const { api } = harness({
      pull: {
        branch: 'dependabot/npm_and_yarn/vitest-4.0.0',
        body: 'Bumps vitest from 3.0.0 to 4.0.0.\n',
        isBotAuthor: true,
      },
      standing: { standing: 'stale', moved: ['package.json'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'standing-stale',
      bot: 'dependabot',
    })
  })

  it('should name no bot kind on a stale ordinary pull request', async () => {
    const { api } = harness({
      standing: { standing: 'stale', moved: ['src/a.ts'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.reason).toBe('standing-stale')
    expect(record.bot).toBeUndefined()
  })

  it.each<[string, BaseReading, string]>([
    ['a conflicted base', { standing: 'conflict' }, 'standing-conflict'],
    ['a base nobody could read', { standing: 'unknown' }, 'standing-unknown'],
  ])('should refuse %s and call no merge', async (_name, standing, reason) => {
    const { api, puts } = harness({ standing })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason, isOk: false })
    expect(record.moved).toBeUndefined()
    expect(puts).toEqual([])
  })

  it('should refuse a stale head on a dry-run the way it refuses a merge', async () => {
    const { api, puts } = harness({
      standing: { standing: 'stale', moved: ['src/a.ts'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record).toMatchObject({
      reason: 'standing-stale',
      isOk: false,
      moved: ['src/a.ts'],
    })
    expect(puts).toEqual([])
  })

  it('should report failing checks without reading the standing', async () => {
    const { api, standings } = harness({
      checks: { state: 'failing', isConflicted: false },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.reason).toBe('ci-failing')
    expect(standings).toEqual([])
  })

  it('should name each failing check on a ci-failing refusal', async () => {
    const failed = [
      {
        name: '🛡️ Static Checks',
        conclusion: 'cancelled',
        url: 'https://github.com/o/r/actions/runs/1/job/11',
      },
    ]
    const { api } = harness({
      checks: { state: 'failing', isConflicted: false, failed },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'ci-failing', failed })
  })

  it('should read a release pull request fresh against its base and merge it', async () => {
    const { api, standings } = harness({
      pull: {
        title: 'chore(main): release 5.58.0',
        body: RELEASE_BODY,
        branch: 'release-please--branches--main--components--canon',
        number: 2649,
      },
    })

    const record = await merge(api, { number: 2649, isDryRun: false })

    expect(record.reason).toBe('merged')
    expect(standings).toEqual([{ head: HEAD, base: 'main' }])
  })
})

describe('merge over a full run', () => {
  const RUN_URL = 'https://github.com/acme/widgets/actions/runs/1'
  const START = 'gh workflow run verify.yml --ref feat/add-merge-verb'

  it.each<[string, FullRunReading, Partial<MergeRecord>]>([
    [
      'a missing run',
      { state: 'missing', next: START },
      { reason: 'full-run-missing', next: START },
    ],
    [
      'a running run',
      { state: 'running', run: RUN_URL },
      { reason: 'full-run-pending', run: RUN_URL },
    ],
    [
      'a failed run',
      { state: 'failed', run: RUN_URL, next: START },
      { reason: 'full-run-failing', run: RUN_URL, next: START },
    ],
    [
      'a broken setting',
      { state: 'misconfigured', message: 'no such workflow' },
      { reason: 'full-run-misconfigured', message: 'no such workflow' },
    ],
  ])('should refuse %s and send no write', async (_name, fullRun, expected) => {
    const { api, puts } = harness({ fullRun })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ ...expected, isOk: false })
    expect(puts).toEqual([])
  })

  it('should merge past a run that took a rerun and link it', async () => {
    const { api } = harness({
      fullRun: { state: 'passed', run: RUN_URL, isRerun: true },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'merged', rerun: RUN_URL })
  })

  it('should refuse gh-failed on the full-run step when the runs could not be read', async () => {
    const { api, puts } = harness({ fullRun: null })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'gh-failed',
      failure: { step: 'full-run' },
    })
    expect(puts).toEqual([])
  })

  it('should name a stale base first, since a rebase owes another run', async () => {
    const { api } = harness({
      standing: { standing: 'stale', moved: ['src/a.ts'] },
      fullRun: { state: 'missing', next: START },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.reason).toBe('standing-stale')
    expect(record).not.toHaveProperty('next')
  })

  it('should merge a release with no run read for it', async () => {
    const { api } = harness({
      pull: {
        branch: 'release-please--branches--main--components--canon',
        body: `:robot: I have created a release *beep* *boop*\n---\n\n### Features\n\n* a change\n`,
      },
      fullRun: { state: 'missing', next: START },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.reason).toBe('merged')
  })
})

describe('merge pulling the main worktree', () => {
  it('should record the fast-forward after a merge', async () => {
    const { api, pulls } = harness()

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'merged',
      isOk: true,
      pull: { outcome: 'pulled', reason: 'fast-forwarded' },
    })
    expect(pulls.count).toBe(1)
  })

  it.each<[string, MainPull]>([
    ['a dirty main', { outcome: 'refused', reason: 'dirty-tree' }],
    ['a diverged main', { outcome: 'refused', reason: 'diverged' }],
    ['a failed fetch', { outcome: 'refused', reason: 'pull-failed' }],
    ['a linked worktree', { outcome: 'skipped', reason: 'linked-worktree' }],
    ['a main off the trunk', { outcome: 'skipped', reason: 'off-trunk' }],
  ])(
    'should keep the merge a success and record the pull on %s',
    async (_name, mainPull) => {
      const { api } = harness({ mainPull })

      const record = await merge(api, { number: 2544, isDryRun: false })

      expect(record).toMatchObject({
        reason: 'merged',
        isOk: true,
        sha: MERGED_SHA,
        pull: mainPull,
      })
    },
  )

  it('should skip the pull under no-pull and record why', async () => {
    const { api, pulls } = harness()

    const record = await merge(api, {
      number: 2544,
      isDryRun: false,
      isPull: false,
    })

    expect(record).toMatchObject({
      reason: 'merged',
      pull: { outcome: 'skipped', reason: 'no-pull' },
    })
    expect(pulls.count).toBe(0)
  })

  it('should pull nothing on a dry run', async () => {
    const { api, pulls } = harness()

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record.reason).toBe('dry-run')
    expect(record.pull).toBeUndefined()
    expect(pulls.count).toBe(0)
  })

  it.each<[string, Fixture]>([
    ['a draft', { pull: { isDraft: true } }],
    ['a head that moved', { outcome: { kind: 'head-moved' } }],
  ])(
    'should pull nothing when the merge refuses %s',
    async (_name, fixture) => {
      const { api, pulls } = harness(fixture)

      const record = await merge(api, { number: 2544, isDryRun: false })

      expect(record.isOk).toBe(false)
      expect(record.pull).toBeUndefined()
      expect(pulls.count).toBe(0)
    },
  )
})

describe('merge reading the board', () => {
  const ready: TaskSettlement = {
    state: 'ready',
    tasks: ['v28.1-trigger-escalation'],
    next: 'canon tasks archive --pull-request 2544',
  }

  it('should read the board once, after the pull whose hook archives', async () => {
    const { api, boards } = harness({
      board: { state: 'archived', tasks: ['v28.1-trigger-escalation'] },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.board).toEqual({
      state: 'archived',
      tasks: ['v28.1-trigger-escalation'],
    })
    expect(boards).toEqual([1])
  })

  it('should name the task when the pull was turned off', async () => {
    const { api } = harness({ board: ready })

    const record = await merge(api, {
      number: 2544,
      isDryRun: false,
      isPull: false,
    })

    expect(record.board).toEqual(ready)
  })

  it('should keep the merge a success when the board read failed', async () => {
    const board: TaskSettlement = { state: 'unread', message: 'EACCES' }
    const { api } = harness({ board })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'merged',
      isOk: true,
      sha: MERGED_SHA,
      board,
    })
  })

  it.each<[string, Fixture, boolean]>([
    ['a dry run', {}, true],
    ['a refused merge', { outcome: { kind: 'head-moved' } }, false],
  ])('should read no board on %s', async (_name, fixture, isDryRun) => {
    const { api, boards } = harness(fixture)

    const record = await merge(api, { number: 2544, isDryRun })

    expect(record.board).toBeUndefined()
    expect(boards).toEqual([])
  })
})

describe('merge', () => {
  it('should refuse gh-failed and write nothing when the read answers for another pull request', async () => {
    const { api, puts } = harness({ pull: { number: 33 } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'gh-failed', isOk: false })
    expect(record.title).toBeUndefined()
    expect(puts).toEqual([])
  })

  it('should end the squash subject on the number the pull object carries', async () => {
    const { api, puts } = harness()

    await merge(api, { number: 2544, isDryRun: false })

    expect(puts[0]?.title).toBe('feat(pr): add a merge verb (#2544)')
  })

  it('should squash-merge a ready pull request with the composed message pinned to the head', async () => {
    const { api, puts } = harness()

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'merged',
      isOk: true,
      number: 2544,
      title: 'feat(pr): add a merge verb (#2544)',
      sha: MERGED_SHA,
    })
    expect(puts).toEqual([
      {
        title: 'feat(pr): add a merge verb (#2544)',
        description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}`,
        sha: HEAD,
      },
    ])
  })

  it('should merge past a failing advisory check and name it in the record', async () => {
    const { api, puts } = harness({
      checks: {
        state: 'passing',
        isConflicted: false,
        advisory: ['🍎 macOS Unit Tests'],
      },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'merged',
      advisory: ['🍎 macOS Unit Tests'],
    })
    expect(puts).toHaveLength(1)
  })

  it('should report the title and description on a dry run and call no merge', async () => {
    const { api, puts } = harness()

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record).toMatchObject({
      reason: 'dry-run',
      isOk: true,
      title: 'feat(pr): add a merge verb (#2544)',
    })
    expect(record.description).toContain('## Summary')
    expect(record.sha).toBeUndefined()
    expect(puts).toEqual([])
  })

  it.each<[string, Fixture, string]>([
    ['a closed pull request', { pull: { isOpen: false } }, 'pull-closed'],
    ['a draft', { pull: { isDraft: true } }, 'pull-draft'],
    [
      'failing checks',
      { checks: { state: 'failing', isConflicted: false } },
      'ci-failing',
    ],
    [
      'pending checks',
      { checks: { state: 'pending', isConflicted: false } },
      'ci-pending',
    ],
    [
      'conflicted checks',
      { checks: { state: 'pending', isConflicted: true } },
      'ci-conflicted',
    ],
    [
      'a stalled run on the head',
      {
        checks: {
          state: 'pending',
          isConflicted: false,
          stalled: [
            { id: 43095326656, workflow: 'Verify', queuedSeconds: 900 },
          ],
        },
      },
      'ci-stalled',
    ],
    [
      'a missing summary',
      { pull: { body: KEY_CHANGES_BLOCK } },
      'missing-summary',
    ],
    [
      'a missing key changes',
      { pull: { body: SUMMARY_BLOCK } },
      'missing-key-changes',
    ],
    ['a pull read that failed', { pull: null }, 'gh-failed'],
    ['a checks read that failed', { checks: null }, 'gh-failed'],
  ])('should refuse %s and call no merge', async (_name, fixture, reason) => {
    const { api, puts } = harness(fixture)

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason, isOk: false })
    expect(record.sha).toBeUndefined()
    expect(puts).toEqual([])
  })

  it.each<[string, Fixture, string]>([
    ['a draft', { pull: { isDraft: true } }, 'pull-draft'],
    [
      'failing checks',
      { checks: { state: 'failing', isConflicted: false } },
      'ci-failing',
    ],
  ])(
    'should refuse a dry run over %s with the whole message it would send',
    async (_name, fixture, reason) => {
      const credit = 'Co-Authored-By: A <a@b.c>'
      const { api, puts } = harness({
        ...fixture,
        commits: [`feat: x\n\n${credit}`],
      })

      const record = await merge(api, { number: 2544, isDryRun: true })

      expect(record).toMatchObject({
        reason,
        isOk: false,
        title: 'feat(pr): add a merge verb (#2544)',
        description: `${SUMMARY_BLOCK}\n\n${KEY_CHANGES_BLOCK}\n\n${CONTEXT_BLOCK}\n\n${credit}`,
      })
      expect(puts).toEqual([])
    },
  )

  it('should refuse a draft as a draft when its body composes to no message', async () => {
    const { api } = harness({
      pull: { isDraft: true, body: KEY_CHANGES_BLOCK },
    })

    const record = await merge(api, { number: 2544, isDryRun: true })

    expect(record.reason).toBe('pull-draft')
    expect(record.description).toBeUndefined()
  })

  it('should refuse head-moved on a 409 rather than read it as a merge', async () => {
    const { api } = harness({ outcome: { kind: 'head-moved' } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'head-moved', isOk: false })
    expect(record.sha).toBeUndefined()
  })

  it('should refuse not-mergeable on a 405 rather than read it as a merge', async () => {
    const { api } = harness({ outcome: { kind: 'not-mergeable' } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'not-mergeable', isOk: false })
  })

  it('should refuse gh-failed when the merge call failed', async () => {
    const { api } = harness({ outcome: { kind: 'failed' } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'gh-failed', isOk: false })
  })

  it('should name the merge step, the status, and the message when the write was refused', async () => {
    const answer = { status: 502, message: 'Bad gateway' }
    const { api } = harness({ outcome: { kind: 'failed', answer } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'gh-failed',
      failure: { step: 'merge', status: 502, message: 'Bad gateway' },
    })
  })

  it('should name the merge step alone when the write got no answer', async () => {
    const { api } = harness({ outcome: { kind: 'failed' } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.failure).toEqual({ step: 'merge' })
  })

  it.each([
    ['head-moved', 409, 'Head branch was modified.'],
    ['not-mergeable', 405, 'Required status check "check" is expected.'],
  ] as const)(
    "should keep GitHub's message on %s",
    async (kind, status, message) => {
      const { api } = harness({
        outcome: { kind, answer: { status, message } },
      })

      const record = await merge(api, { number: 2544, isDryRun: false })

      expect(record).toMatchObject({
        reason: kind,
        failure: { step: 'merge', status, message },
      })
    },
  )

  it('should name the pull step and what GitHub answered when the pull read failed, and write nothing', async () => {
    const { api, puts } = harness({
      pull: {
        kind: 'failed',
        answer: { status: 500, message: 'Server Error' },
      },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'gh-failed',
      failure: { step: 'pull', status: 500, message: 'Server Error' },
    })
    expect(puts).toEqual([])
  })

  it('should name the pull step when the read answered for another pull request', async () => {
    const { api } = harness({ pull: { number: 9 } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.failure).toEqual({ step: 'pull' })
  })

  it('should name the checks step alone when the checks read failed, and write nothing', async () => {
    const { api, puts } = harness({ checks: null })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({ reason: 'gh-failed' })
    expect(record.failure).toEqual({ step: 'checks' })
    expect(puts).toEqual([])
  })

  it('should carry no failure on a refusal no GitHub call made', async () => {
    const { api } = harness({ pull: { isDraft: true } })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record.failure).toBeUndefined()
  })
})

describe('merge on a bot pull request', () => {
  const RELEASE = {
    title: 'chore(main): release 5.58.0',
    body: RELEASE_BODY,
    branch: 'release-please--branches--main--components--canon',
    number: 2649,
  }
  const DEPENDABOT = {
    title: 'chore(deps): bump the bun group with 3 updates',
    body: DEPENDABOT_BODY,
    branch: 'dependabot/bun/bun-0523db4276',
    number: 2483,
    isBotAuthor: true,
  }

  it('should merge a release pull request with the changelog as its description', async () => {
    const { api, puts } = harness({ pull: RELEASE })

    const record = await merge(api, { number: 2649, isDryRun: false })

    expect(record).toMatchObject({ reason: 'merged', isOk: true })
    expect(puts).toEqual([
      {
        title: 'chore(main): release 5.58.0 (#2649)',
        description: RELEASE_CHANGELOG,
        sha: HEAD,
      },
    ])
  })

  it('should merge a dependabot pull request with the lead and table as its description', async () => {
    const { api, puts } = harness({ pull: DEPENDABOT })

    await merge(api, { number: 2483, isDryRun: false })

    expect(puts[0]?.description).toBe(DEPENDABOT_LEAD)
  })

  it.each([
    ['pull-draft', { pull: { isDraft: true } }],
    ['ci-failing', { checks: { state: 'failing', isConflicted: false } }],
    ['ci-pending', { checks: { state: 'pending', isConflicted: false } }],
    ['head-moved', { outcome: { kind: 'head-moved' } }],
  ] as const)(
    'should refuse %s the way a human pull request does',
    async (reason, extra) => {
      const fixture: Fixture = {
        ...extra,
        pull: { ...DEPENDABOT, ...('pull' in extra ? extra.pull : {}) },
      }
      const { api, puts } = harness(fixture)

      const record = await merge(api, { number: 2483, isDryRun: false })

      expect(record).toMatchObject({ reason, isOk: false })
      expect(puts.length).toBe(reason === 'head-moved' ? 1 : 0)
    },
  )

  it('should refuse missing-summary on a bot body that composes to nothing', async () => {
    const { api, puts } = harness({ pull: { ...DEPENDABOT, body: '  ' } })

    const record = await merge(api, { number: 2483, isDryRun: false })

    expect(record).toMatchObject({ reason: 'missing-summary', isOk: false })
    expect(puts).toEqual([])
  })
})

describe('pageMarkup', () => {
  it.each([
    ['an opening fold tag', '- a\n<details>\n- b', '<details>'],
    ['a fold tag with attributes', '<details open>', '<details open>'],
    ['a closing fold tag', '- a </details>', '</details>'],
    ['a summary line', '<summary>Files</summary>', '<summary>'],
    ['an HTML image', '- <img src="a.png" width="4">', '<img src="a.png"'],
    ['a picture', '<picture>', '<picture>'],
    ['a markdown image', '- ![shot](https://e.co/a.png)', '![shot]('],
    ['a comment', '- a <!-- pr-ui-pass -->', '<!--'],
    ['a diff link', `- [\`a.ts\`](${DIFF_URL})`, '#diff-'],
  ])('should find %s in plain text', (_name, text, expected) => {
    expect(pageMarkup(text)[0]).toContain(expected)
  })

  it.each([
    ['a code span', '- Drop the `<details>` and `<!--` marks'],
    ['a code span holding a diff link', `- It writes \`[a](${DIFF_URL})\``],
    ['a fence', '```html\n<details>\n<!-- a -->\n```'],
    [
      'a fence inside a list item',
      '- as in\n\n  ```html\n  <img src="a">\n  ```',
    ],
    [
      'a code span wrapped over two lines',
      '- It writes `<details>\n  open` here',
    ],
    ['no markup', '- [docs](https://e.co/a#diff) and a < b'],
  ])('should find nothing in %s', (_name, text) => {
    expect(pageMarkup(text)).toEqual([])
  })

  it('should find a tag between two stray backticks in separate bullets', () => {
    expect(pageMarkup('- a ` b\n- <details>\n- c ` d')).toEqual(['<details>'])
  })
})

describe('merge over page markup', () => {
  it('should refuse page-markup, name what it found, and send no write', async () => {
    const { api, puts } = harness({
      pull: { body: `${BODY.replace('- It refuses a draft', '<details>')}` },
    })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'page-markup',
      isOk: false,
      markup: ['<details>'],
    })
    expect(puts).toEqual([])
  })

  it('should refuse a dry run the same way', async () => {
    const { api } = harness({
      pull: { body: BODY.replace('- It refuses a draft', '<!-- note -->') },
    })

    expect(await merge(api, { number: 2544, isDryRun: true })).toMatchObject({
      reason: 'page-markup',
    })
  })

  it('should refuse a release body carrying a tag', async () => {
    const { api, puts } = harness({
      pull: {
        branch: 'release-please--branches--main',
        body: RELEASE_BODY.replace('### ', '<details>\n\n### '),
      },
    })

    expect(await merge(api, { number: 2544, isDryRun: false })).toMatchObject({
      reason: 'page-markup',
    })
    expect(puts).toEqual([])
  })

  it('should merge a body quoting the same tag as code', async () => {
    const { api } = harness({
      pull: {
        body: BODY.replace('- It refuses a draft', '- It drops `<details>`'),
      },
    })

    expect(await merge(api, { number: 2544, isDryRun: false })).toMatchObject({
      reason: 'merged',
    })
  })
})

describe('merge over checks GitHub never started', () => {
  const failed = [
    {
      name: 'tests',
      conclusion: 'failure',
      message: 'The job was not started because payments have failed.',
    },
  ]
  const notStarted: ChecksGate = {
    state: 'failing',
    isConflicted: false,
    failed,
    isNotStarted: true,
  }
  const flagged = { number: 2544, isDryRun: false, allowsNotStarted: true }

  it('should refuse ci-not-started, name why, and send no write', async () => {
    const { api, puts } = harness({ checks: notStarted })

    const record = await merge(api, { number: 2544, isDryRun: false })

    expect(record).toMatchObject({
      reason: 'ci-not-started',
      isOk: false,
      failed,
    })
    expect(puts).toEqual([])
  })

  it('should merge under the flag, pinned to the head it read, and name what it went past', async () => {
    const { api, puts } = harness({ checks: notStarted })

    const record = await merge(api, flagged)

    expect(record).toMatchObject({ reason: 'merged', notStarted: failed })
    expect(puts).toMatchObject([{ sha: HEAD }])
  })

  it('should name what the flag goes past on a dry run', async () => {
    const { api, puts } = harness({ checks: notStarted })

    const record = await merge(api, { ...flagged, isDryRun: true })

    expect(record).toMatchObject({ reason: 'dry-run', notStarted: failed })
    expect(puts).toEqual([])
  })

  it.each<[string, Fixture, string]>([
    [
      'a check that ran and failed',
      { checks: { state: 'failing', isConflicted: false, failed } },
      'ci-failing',
    ],
    [
      'a check still running',
      { checks: { state: 'pending', isConflicted: false } },
      'ci-pending',
    ],
    ['a draft', { checks: notStarted, pull: { isDraft: true } }, 'pull-draft'],
    [
      'a stale base',
      { checks: notStarted, standing: { standing: 'stale' } },
      'standing-stale',
    ],
    ['a hold', { checks: notStarted, pull: { isHeld: true } }, 'held'],
  ])(
    'should still refuse %s under the flag and send no write',
    async (_name, fixture, reason) => {
      const { api, puts } = harness(fixture)

      const record = await merge(api, flagged)

      expect(record.reason).toBe(reason)
      expect(puts).toEqual([])
    },
  )

  it("should refuse not-mergeable with GitHub's words after one write when the base requires the check", async () => {
    const answer = {
      status: 405,
      message: 'Required status check "tests" is failing.',
    }
    const { api, puts } = harness({
      checks: notStarted,
      outcome: { kind: 'not-mergeable', answer },
    })

    const record = await merge(api, flagged)

    expect(record).toMatchObject({
      reason: 'not-mergeable',
      failure: { step: 'merge', ...answer },
    })
    expect(puts).toHaveLength(1)
  })
})

describe('merge handing out its message', () => {
  it('should hand out the message it sends, credit included, before the write', async () => {
    const { api, puts, shown } = harness({
      commits: ['feat: a\n\nCo-Authored-By: Ada <ada@e.co>'],
    })

    await merge(api, { number: 2544, isDryRun: false })

    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({
      title: puts[0]?.title,
      description: puts[0]?.description,
      putsBefore: 0,
    })
    expect(shown[0]?.description).toContain('Co-Authored-By: Ada <ada@e.co>')
  })

  it('should hand out nothing on a refusal', async () => {
    const { api, shown } = harness({ pull: { isDraft: true } })

    await merge(api, { number: 2544, isDryRun: false })

    expect(shown).toEqual([])
  })
})
