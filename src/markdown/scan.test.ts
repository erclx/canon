import { describe, expect, it } from 'vitest'
import {
  type BanSets,
  bodyLines,
  linesOutsideFences,
  maskDisplayed,
  scanBans,
  visibleText,
  wordCount,
} from '@/markdown/scan'

const BANS: BanSets = {
  characters: ['—', ';'],
}

function scan(source: string) {
  return scanBans(bodyLines(source), BANS)
}

function terms(source: string): string[] {
  return scan(source).map((found) => found.term)
}

describe('bodyLines', () => {
  it('should keep the original line number after dropping frontmatter', () => {
    const [line] = bodyLines('---\ntitle: X\n---\n\n# Heading\n').filter(
      (each) => each.text !== '',
    )

    expect(line.number).toBe(5)
  })

  it('should read a frontmatter block inside a fenced template as body', () => {
    const source = '# Heading\n\n```markdown\n---\ntitle: X\n---\n```\n'

    const lines = bodyLines(source)

    expect(lines[0].text).toBe('# Heading')
    expect(lines.filter((line) => line.fenced)).toHaveLength(5)
  })

  it('should close a four-backtick block only on a run of its own length', () => {
    const source = '````markdown\n```\ninner\n```\n````\n\nOutside.\n'

    const lines = bodyLines(source)

    expect(lines.filter((line) => line.fenced)).toHaveLength(5)
    expect(lines.at(-1)?.fenced).toBe(false)
  })

  it('should leave an unterminated fence swallowing the rest of the file', () => {
    const source = '# Heading\n\n```ts\nconst x = 1\n\nMore prose.\n'

    // Under-reporting a malformed file beats reporting its unclosed remainder as content.
    expect(bodyLines(source).filter((line) => line.fenced)).toHaveLength(4)
  })
})

describe('linesOutsideFences', () => {
  it('should keep frontmatter, which is content to a record validator', () => {
    const kept = linesOutsideFences('---\ntitle: X\n---\n\nBody.\n')

    expect(kept).toContain('title: X')
  })

  it('should drop a fenced block and both of its delimiters', () => {
    const kept = linesOutsideFences(
      'Before.\n```ts\nconst x = 1\n```\nAfter.\n',
    )

    expect(kept.filter((line) => line !== '')).toEqual(['Before.', 'After.'])
  })

  it('should drop both of two adjacent blocks, which it cannot tell apart', () => {
    // A caller asks only whether a line is fenced, so the block index must change nothing.
    const kept = linesOutsideFences(
      'Before.\n```ts\nconst x = 1\n```\n```sh\ncanon\n```\nAfter.\n',
    )

    expect(kept.filter((line) => line !== '')).toEqual(['Before.', 'After.'])
  })
})

describe('maskDisplayed', () => {
  it('should blank an inline code span while holding its width', () => {
    const masked = maskDisplayed('Use `a; b` here.')

    expect(masked).toHaveLength('Use `a; b` here.'.length)
    expect(masked).not.toContain(';')
  })

  it('should blank a double-backtick span holding a single backtick', () => {
    expect(maskDisplayed('Write ``a`b;`` now.')).not.toContain(';')
  })

  it('should blank a link destination and leave its anchor text', () => {
    const masked = maskDisplayed('See [the docs](https://x.test/a;b=1) now.')

    expect(masked).toContain('the docs')
    expect(masked).not.toContain(';')
  })

  it('should blank a whole destination carrying one level of balanced parentheses', () => {
    const masked = maskDisplayed('See [the docs](https://x.test/a(1);b) now.')

    expect(masked).toContain('the docs')
    expect(masked).not.toContain(';')
  })
})

describe('visibleText', () => {
  it('should reduce a link to the anchor text a reader is shown', () => {
    expect(visibleText('See [the docs](https://x.test/a/b/c) now.')).toBe(
      'See the docs now.',
    )
  })

  it('should drop a link destination whose opening bracket wrapped away', () => {
    expect(visibleText('](https://x.test/a) closes it.')).toBe(' closes it.')
  })

  it('should drop an autolink whole', () => {
    expect(visibleText('Read <https://x.test/a/b> today.')).toBe('Read  today.')
  })

  it('should keep a placeholder inside a code span, brackets and all', () => {
    // The autolink pattern reaches into a backticked path and takes the angle brackets out of it.
    const text = 'See `canon/context/<domain>.md` for it.'

    expect(visibleText(text)).toBe(text)
  })

  it('should keep link syntax a code span is quoting rather than rendering', () => {
    const text = 'Write `[label](target)` in the file.'

    expect(visibleText(text)).toBe(text)
  })

  it('should still drop a link that sits after a code span', () => {
    expect(visibleText('Run `canon` then [the entry](docs/a.md) next.')).toBe(
      'Run `canon` then the entry next.',
    )
  })

  it('should reduce a link labeled by a code span to the span alone', () => {
    expect(
      visibleText('- [`src/a.ts`](https://x.test/pull/1/files#diff-abc): it'),
    ).toBe('- `src/a.ts`: it')
  })

  it('should keep every span and the prose of a mixed link label', () => {
    expect(visibleText('See [`a` and `b`](https://x.test/c) now.')).toBe(
      'See `a` and `b` now.',
    )
  })

  it('should keep a code span holding link syntax with no opening bracket', () => {
    const text = 'Close `](x)` with a paren.'

    expect(visibleText(text)).toBe(text)
  })

  it('should keep the spans around an angle bracket pair rather than read an autolink', () => {
    const text = 'Wrap <`a`> in brackets.'

    expect(visibleText(text)).toBe(text)
  })

  it('should drop a whole link whose destination carries balanced parentheses', () => {
    expect(visibleText('See [the docs](https://x.test/a(1);b) now.')).toBe(
      'See the docs now.',
    )
  })

  it('should keep an inline code span, which a reader reads', () => {
    // A backticked path is still text on the page, so discounting it would under-report.
    expect(visibleText('Open `src/markdown/scan.ts` next.')).toBe(
      'Open `src/markdown/scan.ts` next.',
    )
  })
})

describe('scanBans', () => {
  it('should report a banned character', () => {
    expect(terms('A clause; another.\n')).toEqual([';'])
  })

  it('should report nothing inside frontmatter', () => {
    expect(terms('---\ntitle: A; title — here\n---\n\nBody.\n')).toEqual([])
  })

  it('should report nothing inside a fenced block', () => {
    expect(terms('# H\n\n```ts\nconst a = 1; // x — y\n```\n')).toEqual([])
  })

  it('should report nothing inside either of two adjacent blocks', () => {
    // The ban half fails a push, so the exclusion must hold for a block with no gap before the next.
    expect(
      terms('# H\n\n```ts\nconst a = 1;\n```\n```sh\ncanon a; canon b\n```\n'),
    ).toEqual([])
  })

  it('should report nothing inside an inline code span', () => {
    expect(terms('The `a; b` operator and `x — y` flag.\n')).toEqual([])
  })

  it('should report nothing for a named character reference', () => {
    expect(terms('Point at assets/&lt;project&gt; and &amp; here.\n')).toEqual(
      [],
    )
  })

  it.each(['&#59;', '&#x3B;', '&#X3b;'])(
    'should report nothing for the numeric character reference %s',
    (reference) => {
      expect(terms(`Write ${reference} for the mark.\n`)).toEqual([])
    },
  )

  it('should report nothing for a reference in a link text, heading, and table cell', () => {
    expect(
      terms(
        '# Use &lt;x&gt;\n\nSee [the &lt;x&gt; page](a.md).\n\n| &lt;x&gt; |\n',
      ),
    ).toEqual([])
  })

  it('should report a prose semicolon beside a character reference', () => {
    expect(terms('Use &lt;x&gt;; then stop.\n')).toEqual([';'])
  })

  it('should hold the column of a prose semicolon after a reference', () => {
    const [found] = scan('A &lt;b&gt; c; d.\n')

    expect(found).toMatchObject({ line: 1, column: 13, term: ';' })
  })

  it.each(['R&D; then', 'AT&T; and'])(
    'should report the semicolon of the one-letter name in %s',
    (text) => {
      expect(terms(`${text}\n`)).toEqual([';'])
    },
  )

  it.each(['&;', '&#;', '&#x;', '& lt;', '&1a;'])(
    'should report the semicolon of the non-reference %s',
    (text) => {
      expect(terms(`Say ${text} here.\n`)).toEqual([';'])
    },
  )

  it('should point at the column the term sits in', () => {
    const [found] = scan('Ab; cd.\n')

    expect(found).toMatchObject({ line: 1, column: 2, kind: 'character' })
  })

  it('should sort findings by line then column', () => {
    const found = scan('Go — now; then.\n\nWe stop; here.\n')

    expect(found.map((each) => [each.line, each.term])).toEqual([
      [1, '—'],
      [1, ';'],
      [3, ';'],
    ])
  })
})

describe('wordCount', () => {
  it('should count whitespace-delimited tokens across lines', () => {
    expect(wordCount('one two\n\n  three\tfour ')).toBe(4)
  })

  it('should count a code span as the tokens it holds', () => {
    expect(wordCount('see `src/a.ts` and `b c`')).toBe(5)
  })

  it('should count nothing in blank text', () => {
    expect(wordCount(' \n\t')).toBe(0)
  })
})
