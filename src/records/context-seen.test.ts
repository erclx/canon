import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  importedPages,
  readPagesSeen,
  typedShare,
} from '@/records/context-seen'

const PAGE = 'canon/context/tooling.md'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-records-seen-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const longLine = (n: number): string =>
  `- Point ${n} states a fact about the tooling domain that a planner would rely on when it writes`

const page = (count: number): string =>
  [
    '---',
    'title: Tooling',
    'description: A description long enough to pass for a body line if frontmatter were counted',
    '---',
    '',
    '# Tooling',
    '',
    ...Array.from({ length: count }, (_, at) => longLine(at + 1)),
    '',
  ].join('\n')

/** One tool result as the client logs it, its content a string or text blocks. */
const toolResult = (content: unknown): string =>
  JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content }],
    },
  })

const transcript = (...lines: readonly string[]): string => {
  const path = join(root, 'session.jsonl')
  writeFileSync(path, `${lines.join('\n')}\n`)
  return path
}

const seenIn = (text: string, ...lines: readonly string[]) =>
  readPagesSeen([{ path: PAGE, text }], transcript(...lines))

describe('readPagesSeen', () => {
  it('should count no line of a page the session never opened', () => {
    expect(seenIn(page(20), toolResult('something else'))).toEqual([
      { path: PAGE, shown: 0, total: 20 },
    ])
  })

  it('should count only the matched line of a page that was searched', () => {
    expect(seenIn(page(20), toolResult(`12:${longLine(7)}`))).toEqual([
      { path: PAGE, shown: 1, total: 20 },
    ])
  })

  it('should count every line of a page printed whole', () => {
    expect(seenIn(page(20), toolResult(page(20)))).toEqual([
      { path: PAGE, shown: 20, total: 20 },
    ])
  })

  it('should count every line of a page the Read tool numbered', () => {
    const numbered = page(20)
      .split('\n')
      .map((line, at) => `${String(at + 1).padStart(6)}\t${line}`)
      .join('\n')

    expect(
      seenIn(page(20), toolResult([{ type: 'text', text: numbered }])),
    ).toEqual([{ path: PAGE, shown: 20, total: 20 }])
  })

  it('should add up lines shown across several results', () => {
    expect(
      seenIn(
        page(20),
        toolResult(longLine(1)),
        toolResult(longLine(2)),
        toolResult(longLine(2)),
      ),
    ).toEqual([{ path: PAGE, shown: 2, total: 20 }])
  })

  it('should count a line cut short past its first 70 characters', () => {
    expect(seenIn(page(1), toolResult(longLine(1).slice(0, 70)))).toEqual([
      { path: PAGE, shown: 1, total: 1 },
    ])
  })

  it('should count the lines a head of the page showed', () => {
    const head = page(20).split('\n').slice(0, 12).join('\n')

    expect(seenIn(page(20), toolResult(head))).toEqual([
      { path: PAGE, shown: 5, total: 20 },
    ])
  })

  it('should not count a line the session wrote rather than was shown', () => {
    const written = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: `${page(20)} tool_result` },
          { type: 'tool_use', name: 'Write', input: { content: page(20) } },
        ],
      },
    })

    expect(seenIn(page(20), written)).toEqual([
      { path: PAGE, shown: 0, total: 20 },
    ])
  })

  it('should compare a page of short lines on its longest ones', () => {
    const short = '# Notes\n\n- tiny\n- the longest line this page has\n'

    expect(
      seenIn(short, toolResult('- the longest line this page has')),
    ).toEqual([{ path: PAGE, shown: 1, total: 1 }])
  })

  it('should leave out a page with no body to compare', () => {
    expect(
      seenIn('---\ntitle: Empty\n---\n\n', toolResult('anything')),
    ).toEqual([])
  })

  it('should skip a transcript line cut mid-write', () => {
    expect(
      seenIn(page(20), toolResult(page(20)), toolResult(page(20)).slice(0, 80)),
    ).toEqual([{ path: PAGE, shown: 20, total: 20 }])
  })

  it('should answer nothing for a transcript that does not open', () => {
    expect(
      readPagesSeen(
        [{ path: PAGE, text: page(20) }],
        join(root, 'absent.jsonl'),
      ),
    ).toBeUndefined()
  })
})

/** One tool call as the client logs it, its input as the tool takes it. */
const toolCall = (name: string, input: Record<string, unknown>): string =>
  JSON.stringify({
    type: 'assistant',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 'toolu_1', name, input }],
    },
  })

const typedIn = (text: string, ...lines: readonly string[]) =>
  typedShare(text, transcript(...lines))

describe('typedShare', () => {
  it('should count every line typed into a heredoc', () => {
    const command = `cat > /tmp/plan.md <<'EOF'\n${page(20)}\nEOF\ncp /tmp/plan.md plans/`

    expect(typedIn(page(20), toolCall('Bash', { command }))).toBe(1)
  })

  it('should count every line of a Write', () => {
    expect(typedIn(page(20), toolCall('Write', { content: page(20) }))).toBe(1)
  })

  it('should count an amended text as it stands now', () => {
    const amended = `${page(4)}${longLine(30)}\n${longLine(31)}\n`

    expect(
      typedIn(
        amended,
        toolCall('Write', { content: page(20) }),
        toolCall('Edit', {
          old_string: longLine(31),
          new_string: longLine(30),
        }),
      ),
    ).toBe(5 / 6)
  })

  it('should count no line a tool only printed', () => {
    expect(
      typedIn(
        page(20),
        toolCall('Bash', { command: 'cat plan.md' }),
        toolResult(page(20)),
      ),
    ).toBe(0)
  })

  it('should count no line said or handed to another tool', () => {
    const said = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: page(20) },
          {
            type: 'tool_use',
            name: 'SendMessage',
            input: { message: page(20), content: page(20) },
          },
        ],
      },
    })

    expect(typedIn(page(20), said)).toBe(0)
  })

  it('should compare a text of short lines on its longest ones', () => {
    const short = '# Notes\n\n- tiny\n- the longest line this page has\n'

    expect(typedIn(short, toolCall('Write', { content: short }))).toBe(1)
  })

  it('should share nothing of a text with no body', () => {
    const empty = '---\ntitle: Empty\n---\n\n'

    expect(typedIn(empty, toolCall('Write', { content: empty }))).toBe(0)
  })

  it('should answer nothing for a transcript that does not open', () => {
    expect(typedShare(page(20), join(root, 'absent.jsonl'))).toBeUndefined()
  })
})

describe('importedPages', () => {
  it.each([
    ['a bullet', '- @canon/context/index.md'],
    ['a sentence', 'See @canon/context/index.md for the map'],
  ])('should name a file imported inside %s', (_, line) => {
    expect(importedPages(line)).toEqual(['canon/context/index.md'])
  })

  it('should name every file one line imports', () => {
    expect(importedPages('See @README.md and @docs/index.md')).toEqual([
      'README.md',
      'docs/index.md',
    ])
  })

  it('should leave out a path a code span only mentions', () => {
    expect(importedPages('Write ` @README.md ` or `@docs/index.md`')).toEqual(
      [],
    )
  })

  it('should name each file CLAUDE.md imports on a line of its own', () => {
    const claude = [
      '# Project',
      '',
      '@canon/REQUIREMENTS.md',
      '@./canon/context/index.md',
      '',
      'Write to dev@example.com about it.',
      '',
      '```',
      '@canon/context/fenced.md',
      '```',
    ].join('\n')

    expect(importedPages(claude)).toEqual([
      'canon/REQUIREMENTS.md',
      'canon/context/index.md',
    ])
  })
})
