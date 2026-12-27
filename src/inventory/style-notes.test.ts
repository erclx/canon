import { describe, expect, it } from 'vitest'
import { type StyledText, styleNotes } from '@/inventory/style-notes'

interface Drawn extends Omit<StyledText, 'look'> {
  readonly weight: number
  readonly underline: boolean
}

const text = (over: Partial<Drawn>): StyledText => {
  const { weight, underline, ...rest }: Drawn = {
    location: 'arm-1.html',
    width: 1280,
    selector: 'p',
    role: 'text',
    size: 16,
    weight: 400,
    underline: false,
    ...over,
  }
  const look = `${rest.size}px ${weight}${underline ? ' underline' : ''}`
  return { ...rest, look }
}

const link = (over: Partial<Drawn>): StyledText =>
  text({ role: 'link', selector: 'a', ...over })

const kinds = (texts: readonly StyledText[]): string[] =>
  styleNotes(texts).map((note) => note.kind)

describe('styleNotes', () => {
  it('should note nothing on a page of clearly different styles', () => {
    expect(
      styleNotes([
        text({ size: 16 }),
        text({ size: 13 }),
        text({ role: 'h1', size: 72, weight: 600 }),
        link({ underline: true }),
      ]),
    ).toEqual([])
  })

  it('should note two sizes within one pixel, naming what carries each', () => {
    expect(
      styleNotes([
        text({ size: 15, selector: 'p.lede' }),
        text({ size: 16, selector: 'p.body' }),
      ]),
    ).toEqual([
      {
        kind: 'near-sizes',
        location: 'arm-1.html',
        width: 1280,
        values: ['15px', '16px'],
        samples: ['p.lede', 'p.body'],
      },
    ])
  })

  it('should leave two sizes more than one pixel apart alone', () => {
    expect(kinds([text({ size: 14 }), text({ size: 16 })])).toEqual([])
  })

  it('should note a fractional size once for each size', () => {
    expect(
      styleNotes([
        text({ size: 13.5, selector: 'small' }),
        text({ size: 13.5, selector: 'b' }),
      ]),
    ).toEqual([
      {
        kind: 'fractional-size',
        location: 'arm-1.html',
        width: 1280,
        values: ['13.5px'],
        samples: ['small', 'b'],
      },
    ])
  })

  it('should note one heading level drawn two ways at one width', () => {
    expect(
      styleNotes([
        text({ role: 'h2', size: 40, weight: 600, selector: 'h2#a' }),
        text({ role: 'h2', size: 40, weight: 700, selector: 'h2#b' }),
      ]),
    ).toEqual([
      {
        kind: 'heading-mismatch',
        location: 'arm-1.html',
        width: 1280,
        role: 'h2',
        values: ['40px 600', '40px 700'],
        samples: ['h2#a', 'h2#b'],
      },
    ])
  })

  it('should never compare text drawn at two widths', () => {
    expect(
      kinds([
        text({ role: 'h2', size: 40, width: 1280 }),
        text({ role: 'h2', size: 39, width: 390 }),
      ]),
    ).toEqual([])
  })

  it('should never compare text drawn in two frames', () => {
    const other = 'arm-2.html'

    expect(
      kinds([
        link({}),
        link({ underline: true }),
        link({ weight: 600, location: other }),
        text({ role: 'h2', size: 40 }),
        text({ role: 'h2', size: 41, location: other }),
      ]),
    ).toEqual([])
  })

  it('should note a third link style outside the header and footer', () => {
    expect(
      styleNotes([
        link({ selector: 'a.a' }),
        link({ underline: true, selector: 'a.b' }),
        link({ weight: 600, selector: 'a.c' }),
      ]),
    ).toEqual([
      {
        kind: 'link-styles',
        location: 'arm-1.html',
        width: 1280,
        values: ['16px 400', '16px 400 underline', '16px 600'],
        samples: ['a.a', 'a.b', 'a.c'],
      },
    ])
  })

  it('should leave header and footer links out of the count', () => {
    expect(
      kinds([
        link({}),
        link({ underline: true }),
        link({ role: 'header link', weight: 600 }),
        link({ role: 'footer link', weight: 500 }),
      ]),
    ).toEqual([])
  })
})
