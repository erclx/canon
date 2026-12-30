import { describe, expect, it } from 'vitest'
import { checkOutsideTools } from '@/records/outside'

const MANIFEST = JSON.stringify({
  name: '@acme/shop',
  bin: { shop: 'src/cli.ts' },
  dependencies: { next: '1.0.0', 'playwright-core': '1.0.0' },
  devDependencies: { '@types/node': '1.0.0', vitest: '1.0.0' },
})

function plan(sections: Readonly<Record<string, string>>): string {
  return [
    '# Feature: A plan',
    ...Object.entries(sections).flatMap(([name, body]) => [`## ${name}`, body]),
  ].join('\n\n')
}

function tools(
  sections: Readonly<Record<string, string>>,
  manifest: string | undefined = MANIFEST,
): string[] {
  const read = (rel: string) => (rel === 'package.json' ? manifest : undefined)
  return checkOutsideTools(plan(sections), read).map((found) => found.subject)
}

describe('checkOutsideTools', () => {
  describe('finding a tool the plan relies on', () => {
    it.each([
      [
        'a listed command',
        { Risks: 'Claim it with `frameboard editing` first.' },
        ['frameboard'],
      ],
      [
        'a command of a dependency',
        { Constraints: '- `vitest related` picks the tests' },
        ['vitest'],
      ],
      [
        'a dependency by its name in prose',
        { Risks: 'The wait counts against the Playwright timeout.' },
        ['playwright'],
      ],
      [
        'a link',
        { Risks: 'It stops ([limits](https://docs.example.com/limits)).' },
        ['docs.example.com'],
      ],
      [
        'a link inside settled wording',
        {
          Verbatim:
            '### The line\n\n```text\nSee [it](https://docs.example.com/a)\n```',
        },
        ['docs.example.com'],
      ],
      [
        'a dependency by its name inside settled wording',
        { Verbatim: '### The line\n\n```text\nThe Vitest pool restarts.\n```' },
        ['vitest'],
      ],
      [
        'a listed command behind a package runner',
        { Constraints: '- `npx wrangler deploy` uploads it' },
        ['wrangler'],
      ],
      [
        'a dependency behind a package runner with flags',
        { Constraints: '- `bunx --bun vitest run` picks the tests' },
        ['vitest'],
      ],
      [
        'a pinned command behind a two-word package runner',
        { Constraints: '- `pnpm dlx wrangler@4 deploy` uploads it' },
        ['wrangler'],
      ],
    ])('should name %s', (_case, sections, expected) => {
      expect(tools(sections)).toEqual(expected)
    })

    it('should name a tool once however often the plan does', () => {
      const text = 'Run `gh pr list`, then `gh pr view`.'

      expect(tools({ Constraints: text, Risks: text })).toEqual(['gh'])
    })

    it.each([
      ['no package.json', undefined],
      ['an unreadable package.json', '{'],
    ])('should still name a listed command with %s', (_case, manifest) => {
      const text = plan({ Risks: 'Run `gh pr list`.' })

      const found = checkOutsideTools(text, () => manifest)

      expect(found.map((one) => one.subject)).toEqual(['gh'])
    })
  })

  describe('leaving alone what the plan does not rely on', () => {
    it.each([
      ['no outside tool', { Risks: 'The parser drops a blank line.' }],
      [
        'a command that was only run',
        {
          'Current behavior': '- `gh pr list`: printed two',
          Verification: '- It holds: `vitest run src/a.test.ts`',
        },
      ],
      ['its own command', { Risks: 'Run `shop sync` first.' }],
      ['a phrase in a code span', { Risks: 'Read `close call` as settled.' }],
      [
        'a word that opens a sentence and shares a dependency name',
        { Risks: 'Next the reader opens it. Next it closes.' },
      ],
      [
        'a word that opens a sentence after a colon',
        { 'Files to touch': '- `src/a.ts`: Next the reader opens it' },
      ],
      [
        'a word that opens settled wording under a line of prose',
        { Verbatim: 'Add this line\n```text\nNext the reader opens it.\n```' },
      ],
      [
        'a local address',
        { Risks: 'It serves on http://localhost:3000/ alone.' },
      ],
    ])('should pass %s', (_case, sections) => {
      expect(tools(sections)).toEqual([])
    })

    it.each([
      ['a workspace version', { '@widgets/ui': 'workspace:*' }],
      ["the project's own scope", { '@acme/ui': '1.0.0' }],
    ])('should pass a package declared under %s', (_case, dependencies) => {
      const manifest = JSON.stringify({ name: '@acme/shop', dependencies })
      const Risks = 'The Widgets page and the Acme store read it.'

      expect(tools({ Risks }, manifest)).toEqual([])
    })
  })

  describe('settling a tool under Sources', () => {
    const Risks = 'Claim it with `gh pr view` first.'

    it.each([
      [
        'a quoted link naming the tool',
        '- [gh pr view](https://cli.example.com/view), backing the read: "words"',
      ],
      [
        'its quoted help page',
        '- `gh pr view --help`, backing the read: "words"',
      ],
      ['none with a reason', '- `gh`: none, the plan only names it'],
    ])('should accept %s', (_case, Sources) => {
      expect(tools({ Risks, Sources })).toEqual([])
    })

    it('should not take a longer word holding the name for the tool', () => {
      const Sources = '- [GitHub](https://docs.github.com/x): "though"'

      expect(tools({ Risks, Sources })).toEqual(['gh'])
    })

    it('should still name a second tool the sources leave out', () => {
      const Sources = '- `gh pr view --help`: "words"'

      expect(
        tools({ Risks: `${Risks} Then \`vitest related\`.`, Sources }),
      ).toEqual(['vitest'])
    })
  })
})
