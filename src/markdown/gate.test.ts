import { describe, expect, it } from 'vitest'
import {
  type GateInput,
  type GatedDensityFinding,
  type GatedReferenceShapeFinding,
  failingChecks,
  isGating,
  referenceShapeGates,
} from '@/markdown/gate'
import type { LinkFinding } from '@/markdown/links'
import type { BanFinding } from '@/markdown/scan'
import type { StructureReport } from '@/markdown/structure'

function makeBan(overrides: Partial<BanFinding> = {}): BanFinding {
  return { line: 12, column: 4, kind: 'character', term: '—', ...overrides }
}

function makeLink(overrides: Partial<LinkFinding> = {}): LinkFinding {
  return {
    line: 12,
    column: 15,
    destination: 'docs/agents/commands.md',
    ...overrides,
  }
}

function makeStructure(
  overrides: Partial<StructureReport> = {},
): StructureReport {
  return {
    rel: 'docs/agents/commands.md',
    longestRun: 0,
    longestRunLine: 0,
    heavyBullets: [],
    heavyParagraphs: [],
    cadence: {
      measured: 0,
      flat: 0,
      repeating: 0,
      flattest: undefined,
      mostRepeated: undefined,
    },
    ...overrides,
  }
}

function makeDensity(
  overrides: Partial<GatedDensityFinding> = {},
): GatedDensityFinding {
  return {
    kind: 'paragraph-length',
    line: 3,
    value: 400,
    limit: 350,
    gating: false,
    ...overrides,
  }
}

function makeReferenceShape(
  overrides: Partial<GatedReferenceShapeFinding> = {},
): GatedReferenceShapeFinding {
  return {
    kind: 'subsection',
    line: 9,
    text: 'Flags',
    gating: false,
    ...overrides,
  }
}

function makeInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    bans: [],
    links: [],
    structure: [],
    colons: [],
    headingCase: [],
    density: [],
    referenceShape: [],
    ...overrides,
  }
}

describe('isGating', () => {
  it('should pass a corpus carrying no finding at all', () => {
    expect(isGating(makeInput())).toBe(false)
  })

  it('should pass a corpus measured clean against every structural checkpoint', () => {
    const input = makeInput({ structure: [makeStructure()] })

    expect(isGating(input)).toBe(false)
  })

  it('should fail a banned character', () => {
    const input = makeInput({ bans: [makeBan()] })

    expect(isGating(input)).toBe(true)
  })

  it('should leave a heavy bullet advisory', () => {
    const input = makeInput({
      structure: [
        makeStructure({ heavyBullets: [{ line: 8, characters: 512 }] }),
      ],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should leave a heavy paragraph advisory', () => {
    const input = makeInput({
      structure: [
        makeStructure({
          heavyParagraphs: [{ line: 30, sentences: 3, characters: 780 }],
        }),
      ],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should leave a flat cadence advisory', () => {
    const input = makeInput({
      structure: [
        makeStructure({
          cadence: {
            measured: 4,
            flat: 3,
            repeating: 1,
            flattest: {
              line: 12,
              sentences: 4,
              spread: 1,
              repeats: 3,
              opener: 'the',
            },
            mostRepeated: {
              line: 12,
              sentences: 4,
              spread: 1,
              repeats: 3,
              opener: 'the',
            },
          },
        }),
      ],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should leave a run past the depth checkpoint advisory', () => {
    const input = makeInput({
      structure: [makeStructure({ longestRun: 61, longestRunLine: 44 })],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should leave a mid-sentence colon and a heading case finding advisory', () => {
    const input = makeInput({
      colons: [
        {
          line: 3,
          column: 14,
          text: 'Prose sentence: another clause.',
          lead: 'sentence',
        },
      ],
      headingCase: [{ line: 1, text: 'Key Changes', words: ['Changes'] }],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should fail a density finding marked gating', () => {
    const input = makeInput({ density: [makeDensity({ gating: true })] })

    expect(isGating(input)).toBe(true)
  })

  it('should pass a density finding marked not gating', () => {
    const input = makeInput({ density: [makeDensity({ gating: false })] })

    expect(isGating(input)).toBe(false)
  })

  it('should fail a reference shape finding marked gating', () => {
    const input = makeInput({
      referenceShape: [makeReferenceShape({ gating: true })],
    })

    expect(isGating(input)).toBe(true)
  })

  it('should pass a reference shape finding marked not gating', () => {
    const input = makeInput({
      referenceShape: [makeReferenceShape({ gating: false })],
    })

    expect(isGating(input)).toBe(false)
  })

  it('should fail a ban hit sitting beside a structural finding', () => {
    const input = makeInput({
      bans: [makeBan()],
      structure: [
        makeStructure({ heavyBullets: [{ line: 8, characters: 512 }] }),
      ],
    })

    expect(isGating(input)).toBe(true)
  })

  it('should fail a dead link', () => {
    const input = makeInput({ links: [makeLink()] })

    expect(isGating(input)).toBe(true)
  })

  it('should fail a ban hit sitting beside a dead link', () => {
    const input = makeInput({ bans: [makeBan()], links: [makeLink()] })

    expect(isGating(input)).toBe(true)
  })
})

describe('failingChecks', () => {
  it('should name no check on a corpus carrying no finding', () => {
    expect(failingChecks(makeInput())).toEqual([])
  })

  it('should count each gating check in the order the frame prints it', () => {
    const input = makeInput({
      referenceShape: [makeReferenceShape({ gating: true })],
      links: [makeLink()],
      bans: [makeBan(), makeBan({ line: 20 })],
      density: [makeDensity({ gating: true })],
    })

    expect(failingChecks(input)).toEqual([
      { check: 'bans', count: 2 },
      { check: 'links', count: 1 },
      { check: 'density', count: 1 },
      { check: 'referenceShape', count: 1 },
    ])
  })

  it('should count only the gated density findings beside an ungated one', () => {
    const input = makeInput({
      density: [
        makeDensity({ gating: true }),
        makeDensity({ gating: false, line: 9 }),
      ],
    })

    expect(failingChecks(input)).toEqual([{ check: 'density', count: 1 }])
  })

  it('should count a density finding off a gated path nowhere', () => {
    const input = makeInput({ density: [makeDensity({ gating: false })] })

    expect(failingChecks(input)).toEqual([])
  })

  it('should count only the gated reference shape findings', () => {
    const input = makeInput({
      referenceShape: [
        makeReferenceShape({ gating: false }),
        makeReferenceShape({ gating: true, line: 14 }),
      ],
    })

    expect(failingChecks(input)).toEqual([
      { check: 'referenceShape', count: 1 },
    ])
  })

  it('should name no check for an advisory structural or colon finding', () => {
    const input = makeInput({
      structure: [makeStructure({ longestRun: 61, longestRunLine: 44 })],
      headingCase: [{ line: 1, text: 'Key Changes', words: ['Changes'] }],
    })

    expect(failingChecks(input)).toEqual([])
  })
})

describe('referenceShapeGates', () => {
  it('should gate a page under a gated prefix', () => {
    expect(referenceShapeGates('docs/agents/tick.md', ['docs/agents/'])).toBe(
      true,
    )
  })

  it('should leave a page under no gated prefix reporting', () => {
    expect(referenceShapeGates('docs/workflow/ship.md', ['docs/agents/'])).toBe(
      false,
    )
  })
})
