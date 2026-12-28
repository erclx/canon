import { describe, expect, it } from 'vitest'
import { checkCoverage, type CoverageRoot } from '@/records/coverage'
import { splitPlanSections } from '@/records/validate'

interface PlanParts {
  readonly files?: string
  readonly focus?: string
  readonly descriptions?: string
  readonly verbatim?: string
}

function plan(parts: PlanParts): string {
  return [
    '# Feature: A plan',
    '## Files to touch',
    parts.files ?? '- `src/a.ts`: changes it',
    ...(parts.descriptions ? ['## Descriptions', parts.descriptions] : []),
    ...(parts.verbatim ? ['## Verbatim', parts.verbatim] : []),
    '## Review focus',
    parts.focus ?? 'None identified.',
    '## Questions',
    'None identified.',
  ].join('\n\n')
}

function project(
  pages: Readonly<Record<string, string>> = {},
  shipsSkills = true,
): CoverageRoot {
  return {
    shipsSkills,
    pages: Object.keys(pages),
    read: (rel) => pages[rel],
  }
}

function report(parts: PlanParts, context = project()) {
  const text = plan(parts)
  return checkCoverage(text, splitPlanSections(text), context)
}

function kinds(parts: PlanParts, context = project()): string[] {
  return report(parts, context).map((found) => found.kind)
}

const WORDING = [
  '### The line',
  'Add in `src/a.ts`, replacing `the retired sentence`.',
  '```text\nWith no board, say so\nand go on.\n```',
].join('\n\n')

describe('checkCoverage on Review focus', () => {
  it.each([
    ['a listed file', '- An empty list: prints nothing, handled by `src/a.ts`'],
    ['none with a reason', '- An empty list: none, the reader skips it today'],
    ['nothing identified', 'None identified.'],
    ['nothing identified as a bullet', '- None identified.'],
    [
      'none with a reason after a colon of its own',
      '- "Feature:" in the middle of a heading: none, the reader skips it',
    ],
  ])('should pass a case naming %s', (_case, focus) => {
    expect(kinds({ focus })).toEqual([])
  })

  it.each([
    ['nothing that handles it', '- An empty list: prints nothing'],
    ['none with no reason', '- An empty list: none'],
    [
      'none with a reason inside a code span alone',
      '- A label `state: none, idle`: prints nothing',
    ],
    [
      'an outcome opening on the word none',
      '- A full list: none of the rows is lost',
    ],
    [
      'a file the plan does not list',
      '- An empty list: prints nothing, handled by `src/b.ts`',
    ],
    [
      'a listed file beside one that is not',
      '- An empty list: prints nothing, handled by `src/a.ts` and `src/b.ts`',
    ],
    [
      'a listed file outside the handled by words',
      '- An empty list in `src/a.ts`: prints nothing',
    ],
  ])('should report a case naming %s', (_case, focus) => {
    expect(kinds({ focus })).toEqual(['case-unhandled'])
  })

  it('should pass a listed file with no slash and no extension', () => {
    expect(
      kinds({
        files: '- `Dockerfile`: pins the base image',
        focus: '- An old base image: rebuilds, handled by `Dockerfile`',
      }),
    ).toEqual([])
  })

  it('should read the cases beside a group reading None identified', () => {
    expect(
      kinds({
        focus:
          '### Input\n\nNone identified.\n\n### Output\n\n- A long list: wraps',
      }),
    ).toEqual(['case-unhandled'])
  })

  it('should pass a file under a listed folder', () => {
    expect(
      kinds({
        files: '- `src/list/`: every reader in it',
        focus: '- An empty list: prints nothing, handled by `src/list/read.ts`',
      }),
    ).toEqual([])
  })

  it('should pass quoted words a Verbatim block holds across a line break', () => {
    expect(
      kinds({
        verbatim: WORDING,
        focus: '- No board: goes on, handled by "say so and go on"',
      }),
    ).toEqual([])
  })

  it.each([
    ['no Verbatim section', undefined, 'say so and go on'],
    ['a Verbatim section without them', WORDING, 'ask the operator'],
    ['only a lead sentence there', WORDING, 'the retired sentence'],
  ])('should report quoted words with %s', (_case, verbatim, words) => {
    expect(
      kinds({ verbatim, focus: `- No board: goes on, handled by "${words}"` }),
    ).toEqual(['case-unhandled'])
  })

  it('should read each case apart from the group heading below it', () => {
    const found = report({
      focus: [
        '### Input',
        'These cases share the reader.',
        '- An empty list: prints nothing',
        '### Output',
        'Each of these is handled by `src/a.ts`.',
        '- A long list: wraps, handled by `src/a.ts`',
      ].join('\n\n'),
    })

    expect(found.map((one) => one.subject)).toEqual([
      '- An empty list: prints nothing',
    ])
  })
})

describe('checkCoverage on Descriptions', () => {
  const SEARCH = '- Searched: "leaves the rest alone"'
  const TELLING = 'A refresh leaves\nthe rest alone.\n'

  it.each([
    ['a command', 'src/commands/records.ts'],
    ['a shipped skill', 'claude/skills/plan-change/SKILL.md'],
    ['an internal skill', '.claude/skills/internal-docs/SKILL.md'],
  ])('should report a missing section on %s change', (_case, path) => {
    expect(kinds({ files: `- \`${path}\`: changes it` })).toEqual([
      'descriptions-missing',
    ])
  })

  it.each([
    ['a plan changing neither', 'src/a.ts', true],
    ['a command test alone', 'src/commands/records.test.ts', true],
    ['a project shipping no skills', 'src/commands/records.ts', false],
  ])('should owe no section to %s', (_case, path, shipsSkills) => {
    expect(
      kinds({ files: `- \`${path}\`: changes it` }, project({}, shipsSkills)),
    ).toEqual([])
  })

  it('should pass a section reading None identified', () => {
    expect(
      kinds({
        files: '- `src/commands/records.ts`: changes it',
        descriptions: 'None identified.',
      }),
    ).toEqual([])
  })

  it('should name a page holding a searched phrase that no bullet covers', () => {
    const [found, ...rest] = report(
      { descriptions: SEARCH },
      project({ 'docs/a.md': TELLING, 'docs/b.md': 'Unrelated.\n' }, false),
    )

    expect(rest).toEqual([])
    expect(found.kind).toBe('description-unlisted')
    expect(found.subject).toBe('leaves the rest alone')
    expect(found.message).toContain('docs/a.md')
    expect(found.message).not.toContain('docs/b.md')
  })

  it.each([
    ['its own bullet', '- `docs/a.md`: here, the sentence goes'],
    ['a folder bullet with a reason', '- `docs`: none, about another command'],
  ])('should stay silent on a page under %s', (_case, bullet) => {
    expect(
      kinds(
        { descriptions: `${SEARCH}\n${bullet}` },
        project({ 'docs/a.md': TELLING }),
      ),
    ).toEqual([])
  })

  it('should not let a folder bullet with no reason cover the pages under it', () => {
    expect(
      kinds(
        { descriptions: `${SEARCH}\n- \`docs\`: here` },
        project({ 'docs/a.md': TELLING }),
      ),
    ).toEqual(['description-malformed', 'description-unlisted'])
  })

  it('should stay silent on a page the plan already lists', () => {
    expect(
      kinds(
        { files: '- `docs/a.md`: rewrites it', descriptions: SEARCH },
        project({ 'docs/a.md': TELLING }),
      ),
    ).toEqual([])
  })

  it.each([
    ['the changelog', 'CHANGELOG.md'],
    ['a nested changelog', 'packages/cli/CHANGELOG.md'],
    ['an archived record', '.canon/plans/archive/feature-old.md'],
    ['an archived record at the old root', '.claude/plans/archive/old.md'],
    ['a source file', 'src/a.ts'],
  ])('should never count %s', (_case, path) => {
    expect(
      kinds({ descriptions: SEARCH }, project({ [path]: TELLING })),
    ).toEqual([])
  })

  it('should list ten pages and count the rest', () => {
    const pages = Object.fromEntries(
      Array.from({ length: 12 }, (_, at) => [`docs/${at + 10}.md`, TELLING]),
    )

    const [found] = report({ descriptions: SEARCH }, project(pages))

    expect(found.message.match(/docs\/\d+\.md/g)).toHaveLength(10)
    expect(found.message).toContain('and 2 more')
  })

  it('should report a section naming no searched phrase', () => {
    expect(kinds({ descriptions: '- `docs/a.md`: none, still true' })).toEqual([
      'description-unsearched',
    ])
  })

  it('should report an unquoted search beside one that ran', () => {
    const found = report(
      {
        descriptions:
          '- Searched: "zzz qqq"\n- Searched: leaves the rest alone',
      },
      project({ 'docs/a.md': TELLING }),
    )

    expect(found.map((one) => [one.kind, one.subject])).toEqual([
      ['description-unsearched', '- Searched: leaves the rest alone'],
    ])
  })

  it('should still search when None identified sits beside a search', () => {
    expect(
      kinds(
        { descriptions: `${SEARCH}\n\nNone identified.` },
        project({ 'docs/a.md': TELLING }),
      ),
    ).toEqual(['description-unlisted'])
  })

  it('should say the search did not run when the pages cannot be listed', () => {
    expect(
      kinds(
        { descriptions: SEARCH },
        { shipsSkills: true, pages: undefined, read: () => undefined },
      ),
    ).toEqual(['description-unsearched'])
  })

  it('should report a page bullet stating no verdict', () => {
    expect(
      kinds({ descriptions: `${SEARCH}\n- \`docs/a.md\`: maybe` }),
    ).toEqual(['description-malformed'])
  })
})
