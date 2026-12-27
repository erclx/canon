import { describe, expect, it } from 'vitest'
import {
  type ChangedFile,
  gradeRisk,
  gradeSize,
  parseRiskLevel,
} from '@/labels/grade'

const file = (path: string, lines: number): ChangedFile => ({ path, lines })

describe('gradeSize', () => {
  const size = (
    files: readonly ChangedFile[],
    options: { declined?: string[]; isPartial?: boolean } = {},
  ) =>
    gradeSize(files, {
      limits: { small: 100, medium: 500 },
      declined: options.declined ?? [],
      isPartial: options.isPartial ?? false,
    })

  it.each([
    [0, 'S'],
    [100, 'S'],
    [101, 'M'],
    [500, 'M'],
    [501, 'L'],
  ])('should grade %i changed lines as %s', (lines, expected) => {
    expect(size([file('src/a.ts', lines)])).toBe(expected)
  })

  it('should sum the lines across files', () => {
    expect(size([file('src/a.ts', 60), file('src/b.ts', 60)])).toBe('M')
  })

  it.each([
    'src/a.test.ts',
    'web/a.spec.tsx',
    'src/__tests__/a.ts',
    'src/fixtures/page.html',
    'src/__snapshots__/a.snap',
    'pkg/testdata/a.json',
    'tests/unit/helpers.py',
    'e2e/checkout.ts',
    'pkg/server_test.go',
    'app/test_views.py',
  ])('should leave the test file %s out', (path) => {
    expect(size([file('src/a.ts', 10), file(path, 900)])).toBe('S')
  })

  it.each(['src/latest.ts', 'src/contest/a.ts', 'src/attest.py'])(
    'should count %s, which only looks like a test',
    (path) => {
      expect(size([file(path, 900)])).toBe('L')
    },
  )

  it('should leave a declined path out', () => {
    expect(
      size([file('src/a.ts', 10), file('CHANGELOG.md', 900)], {
        declined: ['CHANGELOG.md'],
      }),
    ).toBe('S')
  })

  it('should count the test lines when a change is tests alone', () => {
    expect(size([file('src/a.test.ts', 300)])).toBe('M')
  })

  it('should count the test lines when only declined paths ride with them', () => {
    expect(
      size([file('src/a.test.ts', 300), file('CHANGELOG.md', 900)], {
        declined: ['CHANGELOG.md'],
      }),
    ).toBe('M')
  })

  it('should grade a listing that stops short of the whole change as L', () => {
    expect(size([file('src/a.ts', 1)], { isPartial: true })).toBe('L')
  })
})

describe('gradeRisk', () => {
  const risk = (input: Partial<Parameters<typeof gradeRisk>[0]>) =>
    gradeRisk({ present: [], paths: [], highPrefixes: [], ...input })

  it('should take the level it is handed', () => {
    expect(risk({ named: 'medium' })).toBe('medium')
  })

  it('should grade nothing when nobody has said', () => {
    expect(risk({ paths: ['src/a.ts'] })).toBeUndefined()
  })

  it('should raise a level to high for a listed path', () => {
    expect(
      risk({
        named: 'low',
        paths: ['docs/a.md', '.github/ci.yml'],
        highPrefixes: ['.github/'],
      }),
    ).toBe('high')
  })

  it('should grade high for a listed path when nobody has said', () => {
    expect(
      risk({ paths: ['.github/ci.yml'], highPrefixes: ['.github/'] }),
    ).toBe('high')
  })

  it('should keep a raised level over a lower one it is handed', () => {
    expect(risk({ named: 'low', present: ['cli', 'risk: high'] })).toBe('high')
  })

  it('should keep the level already present when none is handed', () => {
    expect(risk({ present: ['Risk: Medium'] })).toBe('medium')
  })

  it('should take the highest when two are present', () => {
    expect(risk({ present: ['risk: high', 'risk: low'] })).toBe('high')
  })
})

describe('parseRiskLevel', () => {
  it('should read each level', () => {
    expect(['low', 'medium', 'high'].map(parseRiskLevel)).toEqual([
      'low',
      'medium',
      'high',
    ])
  })

  it('should read anything else as no level', () => {
    expect(parseRiskLevel('severe')).toBeUndefined()
  })
})
