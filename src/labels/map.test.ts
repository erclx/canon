import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAP_REL, parseLabelMap, readLabelMap } from '@/labels/map'

describe('parseLabelMap', () => {
  it('should read the domain rows in the order the map declares them', () => {
    const map = parseLabelMap(`
[domains]
cli = ["src/", "scripts/lib/"]
docs = ["docs/"]
`)

    expect(map).toEqual({
      kind: 'map',
      domains: [
        { label: 'cli', prefixes: ['src/', 'scripts/lib/'] },
        { label: 'docs', prefixes: ['docs/'] },
      ],
      declined: [],
    })
  })

  it('should read the declined rows keyed by the reason they carry', () => {
    const map = parseLabelMap(`
[domains]
cli = ["src/"]

[declined]
release-managed = ["CHANGELOG.md"]
`)

    expect(map.kind === 'map' && map.declined).toEqual([
      { reason: 'release-managed', prefixes: ['CHANGELOG.md'] },
    ])
  })

  it('should refuse a map carrying no domains table', () => {
    expect(parseLabelMap('[declined]\ngenerated = ["a"]\n')).toEqual({
      kind: 'refused',
      reason: 'no-domains',
    })
  })

  it('should refuse a map whose domains table has no usable row', () => {
    expect(parseLabelMap('[domains]\ncli = []\n')).toEqual({
      kind: 'refused',
      reason: 'no-domains',
    })
  })

  it('should refuse text TOML cannot parse', () => {
    expect(parseLabelMap('[domains\ncli = ')).toEqual({
      kind: 'refused',
      reason: 'unreadable-map',
    })
  })

  it('should skip a row whose value is not a list of prefixes', () => {
    const map = parseLabelMap(`
[domains]
cli = ["src/"]
broken = "docs/"
`)

    expect(map.kind === 'map' && map.domains).toEqual([
      { label: 'cli', prefixes: ['src/'] },
    ])
  })

  it('should read a row in table form with the color it declares', () => {
    const map = parseLabelMap(`
[domains]
cli = { paths = ["src/"], color = "1F6FEB" }
docs = ["docs/"]
`)

    expect(map.kind === 'map' && map.domains).toEqual([
      { label: 'cli', prefixes: ['src/'], color: '1f6feb' },
      { label: 'docs', prefixes: ['docs/'] },
    ])
  })

  it('should read a table row with no color as a row with no declared color', () => {
    const map = parseLabelMap('[domains]\ncli = { paths = ["src/"] }\n')

    expect(map.kind === 'map' && map.domains[0]).toEqual({
      label: 'cli',
      prefixes: ['src/'],
    })
  })

  it('should refuse a table row carrying no paths rather than read it as no prefixes', () => {
    const map = parseLabelMap(
      '[domains]\ncli = ["src/"]\nbad = { color = "1f6feb" }\n',
    )

    expect(map).toEqual({ kind: 'refused', reason: 'unreadable-map' })
  })

  it('should refuse a table row whose color is not six hex digits', () => {
    const map = parseLabelMap(
      '[domains]\ncli = { paths = ["src/"], color = "blue" }\n',
    )

    expect(map).toEqual({ kind: 'refused', reason: 'unreadable-map' })
  })
})

describe('parseLabelMap graded tables', () => {
  const withTable = (table: string) =>
    parseLabelMap(`[domains]\ncli = ["src/"]\n${table}`)

  it('should leave both gradings off when neither table is declared', () => {
    const map = withTable('')

    expect(map).not.toHaveProperty('size')
    expect(map).not.toHaveProperty('risk')
  })

  it('should turn sizes on at 100 and 500 lines for a bare table', () => {
    expect(withTable('[size]\n')).toMatchObject({
      size: { small: 100, medium: 500 },
    })
  })

  it('should read the limits a table declares', () => {
    expect(withTable('[size]\nsmall = 50\nmedium = 200\n')).toMatchObject({
      size: { small: 50, medium: 200 },
    })
  })

  it('should turn risks on with no forced path for a bare table', () => {
    expect(withTable('[risk]\n')).toMatchObject({ risk: { high: [] } })
  })

  it('should read the paths that force a high risk', () => {
    expect(withTable('[risk]\nhigh = [".github/"]\n')).toMatchObject({
      risk: { high: ['.github/'] },
    })
  })

  it.each([
    ['a limit that is not a number', '[size]\nsmall = "100"\n'],
    ['a limit of zero', '[size]\nsmall = 0\n'],
    ['a fractional limit', '[size]\nmedium = 200.5\n'],
    ['limits that cross', '[size]\nsmall = 500\nmedium = 100\n'],
    ['a risk path list that is a string', '[risk]\nhigh = ".github/"\n'],
    ['a risk path that is not a string', '[risk]\nhigh = [".github/", 1]\n'],
    ['an empty risk path', '[risk]\nhigh = [""]\n'],
  ])('should refuse %s', (_name, table) => {
    expect(withTable(table)).toEqual({
      kind: 'refused',
      reason: 'unreadable-map',
    })
  })
})

describe('readLabelMap', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-labels-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should read the map a project declares', () => {
    const path = join(root, MAP_REL)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '[domains]\ncli = ["src/"]\n')

    expect(readLabelMap(root).kind).toBe('map')
  })

  it('should answer a project with no map as an absence rather than a fault', () => {
    expect(readLabelMap(root)).toEqual({ kind: 'refused', reason: 'no-map' })
  })

  it('should fall back to .claude/canon/pr-labels.toml for a project that has not moved', () => {
    const path = join(root, '.claude', 'canon', 'pr-labels.toml')
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '[domains]\ncli = ["src/"]\n')

    expect(readLabelMap(root).kind).toBe('map')
  })

  it('should prefer canon/config/pr-labels.toml over the legacy path when both exist', () => {
    const legacyPath = join(root, '.claude', 'canon', 'pr-labels.toml')
    mkdirSync(dirname(legacyPath), { recursive: true })
    writeFileSync(legacyPath, '[domains]\nold = ["legacy/"]\n')

    const path = join(root, MAP_REL)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '[domains]\ncli = ["src/"]\n')

    const result = readLabelMap(root)
    expect(result.kind === 'map' ? result.domains[0]?.label : undefined).toBe(
      'cli',
    )
  })
})
