import { describe, expect, it } from 'vitest'
import { scanBody } from '@/labels/body-scan'

const scan = (body: string, title = '') =>
  scanBody({ title, body, headRefName: '' })

describe('scanBody', () => {
  it('should call text with no hit publishable', () => {
    const result = scan('## Review\n\nNothing owed.\n')

    expect(result.isPublishable).toBe(true)
  })

  it.each([
    ['a phase label', 'Ships the v228.6 track.'],
    ['a board identifier', 'See `.canon/plans/feature-x.md` for more.'],
    ['a session link', 'See https://claude.ai/code/session_01abc for more.'],
    ['a banned character', 'It landed \u2014 twice.'],
  ])('should call text carrying %s unpublishable', (_name, line) => {
    const result = scan(`${line}\n`)

    expect(result.isPublishable).toBe(false)
  })

  it('should call text naming only a tagged release publishable', () => {
    const result = scanBody(
      { title: '', body: 'Broken since v5.178.0.\n', headRefName: '' },
      new Set(['v5.178.0']),
    )

    expect(result.isPublishable).toBe(true)
  })

  it('should place each banned character and name it once', () => {
    const result = scan('one\u2014two\n\nthree\u2014four\n', 'a\u2014b')

    expect(result.bans.map(({ where, line }) => [where, line])).toEqual([
      ['title', 1],
      ['body', 1],
      ['body', 3],
    ])
    expect(result.bannedCharacters).toHaveLength(1)
  })

  it('should report post density and stay publishable on it alone', () => {
    const result = scan(`## Review\n\n- ${'word '.repeat(60)}\n`)

    expect(result.postDensity.map(({ kind }) => kind)).toEqual([
      'bullet-length',
    ])
    expect(result.isPublishable).toBe(true)
  })
})
