import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RISK_LABELS, SIZE_LABELS } from '@/labels/grade'
import { readLabelMap } from '@/labels/map'
import {
  colorFor,
  driftedLabels,
  gradedLabels,
  missingLabels,
  PALETTE,
} from '@/labels/sync'

const REPO = join(import.meta.dirname, '..', '..')
const STARTER = join(REPO, 'tooling', 'base', 'seeds')

/** The color each topic label takes from a shipped map, failing on a map that does not load. */
function shippedColors(root: string): string[] {
  const map = readLabelMap(root)
  if (map.kind !== 'map') throw new Error(`${root} holds no readable label map`)
  return map.domains.map(colorFor)
}

describe('missingLabels', () => {
  it('should list each map label the remote lacks, in map order', () => {
    expect(missingLabels(['tooling', 'claude', 'docs'], ['claude'])).toEqual([
      'tooling',
      'docs',
    ])
  })

  it('should list nothing when the remote carries every map label', () => {
    expect(missingLabels(['cli'], ['cli', 'by-hand'])).toEqual([])
  })

  it('should read a remote label differing only in case as present', () => {
    expect(missingLabels(['docs', 'cli'], ['Docs'])).toEqual(['cli'])
  })

  it('should never list a remote label the map does not name', () => {
    expect(missingLabels([], ['by-hand'])).toEqual([])
  })
})

describe('colorFor', () => {
  it('should give the label at map index 0 the first palette color', () => {
    expect(colorFor({ label: 'cli', prefixes: ['src/'] }, 0)).toBe('1f6feb')
  })

  it('should wrap the 13th label back to the first color', () => {
    expect(colorFor({ label: 'x', prefixes: ['x/'] }, 11)).toBe('ffa657')
    expect(colorFor({ label: 'x', prefixes: ['x/'] }, 12)).toBe('1f6feb')
  })

  it('should prefer the color a row declares over the palette', () => {
    expect(
      colorFor({ label: 'cli', prefixes: ['src/'], color: 'abcdef' }, 3),
    ).toBe('abcdef')
  })
})

describe('a topic color beside the size and risk colors', () => {
  const graded = [
    ...Object.values(SIZE_LABELS),
    ...Object.values(RISK_LABELS),
  ].map(({ color }) => color)

  it.each([
    ['the palette', () => PALETTE],
    ["this repository's map", () => shippedColors(REPO)],
    ["the starter's map", () => shippedColors(STARTER)],
  ])('should never match one in %s', (_, colors) => {
    expect(colors().filter((color) => graded.includes(color))).toEqual([])
  })
})

describe('driftedLabels', () => {
  const rows = [
    { label: 'cli', prefixes: ['src/'], color: '1f6feb' },
    { label: 'docs', prefixes: ['docs/'] },
  ]

  it('should report a declared color the remote holds differently', () => {
    expect(driftedLabels(rows, [{ name: 'cli', color: 'ededed' }])).toEqual([
      { label: 'cli', declared: '1f6feb', remote: 'ededed' },
    ])
  })

  it('should read a remote color differing only in case as matching', () => {
    expect(driftedLabels(rows, [{ name: 'CLI', color: '1F6FEB' }])).toEqual([])
  })

  it('should report nothing for a recolored label that declares no color', () => {
    expect(driftedLabels(rows, [{ name: 'docs', color: 'ff0000' }])).toEqual([])
  })

  it('should report nothing for a declared label the remote lacks', () => {
    expect(driftedLabels(rows, [])).toEqual([])
  })
})

describe('gradedLabels', () => {
  const base = { kind: 'map', domains: [], declined: [] } as const
  const names = (map: Parameters<typeof gradedLabels>[0]) =>
    gradedLabels(map).map(({ label }) => label)

  it('should name nothing for a map declaring neither table', () => {
    expect(names(base)).toEqual([])
  })

  it('should name the three sizes alone when only sizes are on', () => {
    expect(names({ ...base, size: { small: 100, medium: 500 } })).toEqual([
      'size: S',
      'size: M',
      'size: L',
    ])
  })

  it('should name the three risks alone when only risks are on', () => {
    expect(names({ ...base, risk: { high: [] } })).toEqual([
      'risk: low',
      'risk: medium',
      'risk: high',
    ])
  })
})
