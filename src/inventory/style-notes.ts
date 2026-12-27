import { SAMPLE_LIMIT } from '@/inventory/group'

/**
 * Points at text styles close enough to be one style drawn twice. A note asks a
 * question and judges nothing, since a scale can hold two near sizes on purpose.
 */

/** How one element draws its own text. */
export interface TextStyle {
  readonly role: string
  /** In px, as computed. */
  readonly size: number
  /** Size, weight, and underline as one phrase, so two alike read as one. */
  readonly look: string
}

/** A text style where it was read. `location` names the frame or route, one name for both themes. */
export interface StyledText extends TextStyle {
  readonly location: string
  readonly width: number
  readonly selector: string
}

export interface StyleNote {
  readonly kind:
    | 'near-sizes'
    | 'fractional-size'
    | 'heading-mismatch'
    | 'link-styles'
  readonly location: string
  readonly width: number
  readonly role?: string
  readonly values: readonly string[]
  readonly samples: readonly string[]
}

/** The step between two sizes a reader sees as one. */
const NEAR_PX = 1

/** One style in running text and one for a link standing alone. */
const LINK_STYLES = 2

/** Reads each page at each width apart, since two arms of a round never ship together. */
export function styleNotes(texts: readonly StyledText[]): StyleNote[] {
  const pages = Map.groupBy(texts, (text) => `${text.location} ${text.width}`)
  return [...pages.values()].flatMap((drawn) => {
    const [first] = drawn
    if (!first) return []
    const { location, width } = first
    return [
      ...nearSizes(drawn),
      ...fractionalSizes(drawn),
      ...headingMismatches(drawn),
      ...linkStyles(drawn),
    ].map((note) => ({ ...note, location, width }))
  })
}

type Note = Omit<StyleNote, 'location' | 'width'>

function nearSizes(texts: readonly StyledText[]): Note[] {
  const sizes = [...new Set(texts.map((text) => text.size))].sort(
    (left, right) => left - right,
  )
  return sizes.slice(1).flatMap((size, index): Note[] => {
    const below = sizes[index]
    if (below === undefined || size - below > NEAR_PX) return []
    return [
      {
        kind: 'near-sizes',
        values: [`${below}px`, `${size}px`],
        samples: [below, size].flatMap((near) =>
          selectors(texts.filter((text) => text.size === near)).slice(0, 1),
        ),
      },
    ]
  })
}

function fractionalSizes(texts: readonly StyledText[]): Note[] {
  const fractional = texts.filter((text) => !Number.isInteger(text.size))
  return [...new Set(fractional.map((text) => text.size))].map((size) => ({
    kind: 'fractional-size',
    values: [`${size}px`],
    samples: selectors(fractional.filter((text) => text.size === size)).slice(
      0,
      SAMPLE_LIMIT,
    ),
  }))
}

function headingMismatches(texts: readonly StyledText[]): Note[] {
  return ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].flatMap((role): Note[] => {
    const looks = firstByLook(texts.filter((text) => text.role === role))
    if (looks.size < 2) return []
    return [{ kind: 'heading-mismatch', role, ...listed(looks) }]
  })
}

function linkStyles(texts: readonly StyledText[]): Note[] {
  const looks = firstByLook(texts.filter((text) => text.role === 'link'))
  if (looks.size <= LINK_STYLES) return []
  return [{ kind: 'link-styles', ...listed(looks) }]
}

/** The first element carrying each look, in page order. */
function firstByLook(texts: readonly StyledText[]): Map<string, string> {
  const looks = new Map<string, string>()
  for (const { look, selector } of texts) {
    if (!looks.has(look)) looks.set(look, selector)
  }
  return looks
}

function listed(looks: ReadonlyMap<string, string>): {
  values: string[]
  samples: string[]
} {
  return { values: [...looks.keys()], samples: [...looks.values()] }
}

function selectors(texts: readonly StyledText[]): string[] {
  return [...new Set(texts.map((text) => text.selector))]
}
