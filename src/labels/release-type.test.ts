import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkReleaseType, readReleaseExcludes } from '@/labels/release-type'

describe('checkReleaseType', () => {
  it('should warn on a feat touching only e2e and scripts', () => {
    const reading = checkReleaseType(
      'feat(capture): film the reel',
      ['e2e/capture.spec.ts', 'scripts/film.sh'],
      [],
    )

    expect(reading).toEqual({
      type: 'feat',
      bumping: true,
      warned: true,
      excluded: [],
      dev: ['e2e/capture.spec.ts', 'scripts/film.sh'],
      counted: true,
    })
  })

  it('should not warn on a fix touching only .github', () => {
    const reading = checkReleaseType(
      'fix(ci): sign the desktop build',
      ['.github/workflows/release.yml'],
      [],
    )

    expect(reading.warned).toBe(false)
  })

  it('should not warn on a feat touching src beside e2e', () => {
    const reading = checkReleaseType(
      'feat(x): add y',
      ['src/x.ts', 'e2e/x.spec.ts'],
      [],
    )

    expect(reading.warned).toBe(false)
  })

  it('should not warn on a docs title touching only dev folders', () => {
    const reading = checkReleaseType(
      'docs(x): explain the scripts',
      ['scripts/readme.md'],
      [],
    )

    expect(reading).toMatchObject({
      type: 'docs',
      bumping: false,
      warned: false,
      counted: false,
    })
  })

  it('should count a file under exclude-paths as excluded', () => {
    const reading = checkReleaseType(
      'fix(site): fix the hero',
      ['web/src/hero.astro'],
      ['web'],
    )

    expect(reading.warned).toBe(true)
  })

  it('should read a test file outside a dev folder as dev', () => {
    const reading = checkReleaseType(
      'fix(x): cover the edge',
      ['src/x.test.ts'],
      [],
    )

    expect(reading.warned).toBe(true)
  })

  it('should warn on a breaking marker the same way', () => {
    const reading = checkReleaseType(
      'feat(x)!: rename the flag',
      ['tests/flag.test.ts'],
      [],
    )

    expect(reading.warned).toBe(true)
  })

  it('should not read a nested scripts folder as dev', () => {
    const reading = checkReleaseType(
      'feat(x): add a script runner',
      ['src/scripts/run.ts'],
      [],
    )

    expect(reading.warned).toBe(false)
  })

  it('should not warn on an empty changed set', () => {
    expect(checkReleaseType('feat(x): add y', [], []).warned).toBe(false)
  })

  it('should read no type off a title with no conventional shape', () => {
    const reading = checkReleaseType('add y', ['e2e/x.ts'], [])

    expect(reading).toMatchObject({
      type: null,
      bumping: false,
      warned: false,
      counted: false,
    })
  })

  it('should count a warned set mixing excluded and dev files', () => {
    const reading = checkReleaseType(
      'feat(sandbox): run a scenario in the cloud',
      ['sandbox/x.ts', 'scripts/run.sh', 'tests/x.ts'],
      ['sandbox'],
    )

    expect(reading).toEqual({
      type: 'feat',
      bumping: true,
      warned: true,
      excluded: ['sandbox/x.ts'],
      dev: ['scripts/run.sh', 'tests/x.ts'],
      counted: true,
    })
  })

  it('should not count a set wholly under exclude-paths', () => {
    const reading = checkReleaseType(
      'feat(site): add a hero',
      ['web/src/hero.astro', 'web/hero.test.ts'],
      ['web'],
    )

    expect(reading).toMatchObject({
      warned: true,
      excluded: ['web/src/hero.astro', 'web/hero.test.ts'],
      dev: [],
      counted: false,
    })
  })

  it('should count a file an exclude entry names outright, since the release tool matches folders alone', () => {
    const reading = checkReleaseType(
      'fix(x): pin the runner',
      ['runner.json'],
      ['runner.json'],
    )

    expect(reading).toMatchObject({
      warned: true,
      excluded: [],
      dev: ['runner.json'],
      counted: true,
    })
  })

  it('should list neither group for a file users receive', () => {
    const reading = checkReleaseType(
      'feat(x): add y',
      ['src/x.ts', 'web/x.ts'],
      ['web'],
    )

    expect(reading).toMatchObject({
      warned: false,
      excluded: ['web/x.ts'],
      dev: [],
      counted: true,
    })
  })
})

describe('readReleaseExcludes', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-release-type-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should read every package exclude from the repository root', async () => {
    await writeFile(
      join(root, 'release-please-config.json'),
      JSON.stringify({
        packages: {
          '.': { 'exclude-paths': ['web/', '.claude'] },
          'packages/app': { 'exclude-paths': ['packages/app/fixtures/'] },
        },
      }),
    )

    expect(readReleaseExcludes(root)).toEqual([
      'web',
      '.claude',
      'packages/app/fixtures',
    ])
  })

  it('should read no excludes when the config is absent', () => {
    expect(readReleaseExcludes(root)).toEqual([])
  })

  it('should read no excludes when the config is not valid JSON', async () => {
    await writeFile(join(root, 'release-please-config.json'), '{')

    expect(readReleaseExcludes(root)).toEqual([])
  })
})
