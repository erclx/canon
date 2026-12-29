import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tiedTests } from '@/gate/tied-tests'
import { gitEnv } from '@/git/env'

describe('tiedTests', () => {
  let root: string

  const git = (...args: string[]): void => {
    execaSync('git', ['-C', root, ...args], { env: gitEnv(), extendEnv: false })
  }

  const write = (...paths: string[]): void => {
    for (const path of paths) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), '')
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-tied-tests-'))
    git('init', '-q', '--initial-branch=main')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should tie every test in the folder sharing the name up to its first dot', () => {
    write('src/gate/stages.test.ts', 'src/gate/stages.scopes.test.ts')
    write('src/gate/measures.test.ts')
    git('add', '--all')

    expect(tiedTests(['src/gate/stages.ts'], root)).toEqual([
      'src/gate/stages.scopes.test.ts',
      'src/gate/stages.test.ts',
    ])
  })

  it('should leave out a test of the same name in another folder', () => {
    write('src/pr/scan.test.ts')
    git('add', '--all')

    expect(tiedTests(['src/secrets/scan.ts'], root)).toEqual([])
  })

  it('should leave out a test whose name only starts the same', () => {
    write('src/gate/stages-extra.test.ts')
    git('add', '--all')

    expect(tiedTests(['src/gate/stages.ts'], root)).toEqual([])
  })

  it('should tie a changed test to itself once beside its source', () => {
    write('src/a.ts', 'src/a.test.ts')
    git('add', '--all')

    expect(tiedTests(['src/a.test.ts', 'src/a.ts'], root)).toEqual([
      'src/a.test.ts',
    ])
  })

  it('should tie a changed file of any extension', () => {
    write('commitlint.config.test.ts')
    git('add', '--all')

    expect(tiedTests(['commitlint.config.js'], root)).toEqual([
      'commitlint.config.test.ts',
    ])
  })

  it('should tie a test nobody staged yet', () => {
    write('src/a.test.ts')

    expect(tiedTests(['src/a.ts'], root)).toEqual(['src/a.test.ts'])
  })

  it('should leave out a test the change deleted', () => {
    write('src/a.test.ts')
    git('add', '--all')
    rmSync(join(root, 'src/a.test.ts'))

    expect(tiedTests(['src/a.test.ts'], root)).toEqual([])
  })

  it('should leave out an end-to-end suite, which only CI and a hand run take', () => {
    write('src/take/film.test.ts', 'src/take/film.e2e.test.ts')
    git('add', '--all')

    expect(
      tiedTests(['src/take/film.ts', 'src/take/film.e2e.test.ts'], root),
    ).toEqual(['src/take/film.test.ts'])
  })

  it('should tie nothing to a hidden file by its leading dot', () => {
    write('.a.test.ts')
    git('add', '--all')

    expect(tiedTests(['.oxfmtrc.jsonc'], root)).toEqual([])
  })
})
