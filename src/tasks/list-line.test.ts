import { describe, expect, it } from 'vitest'
import { lineWarning, listLine } from '@/tasks/list-line'

/** One sentence of exactly `length` characters, its period included. */
const sentence = (length: number): string => `${'a'.repeat(length - 1)}.`

describe('listLine', () => {
  it('should take the first sentence of the text', () => {
    expect(listLine('Rows sit in file order. Nobody sorts them.', 'T')).toEqual(
      { line: 'Rows sit in file order.' },
    )
  })

  it('should fall back to the title without a text', () => {
    expect(listLine('', 'Sort the rows')).toEqual({ line: 'Sort the rows' })
  })

  it('should read past the dot inside a file name', () => {
    expect(listLine('The index.md lists rows twice. More.', 'T')).toEqual({
      line: 'The index.md lists rows twice.',
    })
  })

  it('should accept a line of exactly 200 characters', () => {
    expect(listLine(sentence(200), 'T').lineFaults).toBeUndefined()
  })

  it('should fault a line one character over as long', () => {
    expect(listLine(sentence(201), 'T').lineFaults).toEqual(['long'])
  })

  it.each([
    ['two paths', 'src/a.ts and canon/b.md disagree.'],
    ['names in code spans', '`a.toml` and `b.test.ts` disagree.'],
    ['capitalized paths', 'src/App.js and src/Nav.js disagree.'],
    ['a name ending the sentence', 'The a.sh script skips b.yml.'],
    ['a name holding a placeholder', 'feature-<slug>.md repeats tasks.md.'],
  ])('should fault %s as file names', (_, text) => {
    expect(listLine(text, 'T').lineFaults).toEqual(['file-names'])
  })

  it.each([
    ['one file', 'The src/a.ts check fails.'],
    ['the same file named twice', 'The a.ts check reads `a.ts` twice.'],
    ['a slash between words', 'The clc/clr and add/remove pairs differ.'],
    ['a bare extension', 'Every .md and .ts file is read.'],
    ['two libraries', 'The Node.js and Next.js guides disagree.'],
    ['a version and a domain', 'Canon v5.1 reads claude.ai and next.config.'],
  ])('should accept %s', (_, text) => {
    expect(listLine(text, 'T').lineFaults).toBeUndefined()
  })

  it('should report both faults on one line', () => {
    const text = `a.ts and b.ts ${sentence(200)}`

    expect(listLine(text, 'T').lineFaults).toEqual(['long', 'file-names'])
  })
})

describe('lineWarning', () => {
  it('should name the field to edit and the call that refreshes its own list', () => {
    const warning = lineWarning('/my board', '/my board/backlog/v1.0-a.md', [
      'long',
    ])

    expect(warning).toContain('over 200 characters')
    expect(warning).not.toContain('files')
    expect(warning).toContain('description: in /my board/backlog/v1.0-a.md')
    expect(warning).toContain(
      "canon indexes regen --no-stage --root '/my board' '/my board/backlog/index.md'",
    )
  })

  it('should name both faults', () => {
    expect(lineWarning('/r', '/r/v1.0-a.md', ['long', 'file-names'])).toContain(
      'is over 200 characters and names two or more files',
    )
  })
})
