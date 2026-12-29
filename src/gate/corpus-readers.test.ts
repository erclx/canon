import { execaSync } from 'execa'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  e2eCliSpawners,
  e2eReadersOf,
  readTestSources,
} from '@/gate/corpus-readers'
import { gitEnv } from '@/git/env'

describe('e2eReadersOf', () => {
  const skill = 'claude/skills/ui-film/SKILL.md'

  it('should select only the end-to-end suites reading the folder', () => {
    const sources = new Map([
      ['src/take/film.e2e.test.ts', "join(PROJECT_ROOT, 'claude/skills')"],
      ['src/skills.test.ts', "join(PROJECT_ROOT, 'claude/skills')"],
    ])

    expect(e2eReadersOf(skill, sources)).toEqual(['src/take/film.e2e.test.ts'])
  })

  it('should select a suite that joins the segments as arguments', () => {
    const sources = new Map([
      ['src/a.e2e.test.ts', "join(PROJECT_ROOT, 'claude', 'skills', name)"],
    ])

    expect(e2eReadersOf(skill, sources)).toEqual(['src/a.e2e.test.ts'])
  })

  it('should match a root-level file by its whole path', () => {
    const sources = new Map([
      ['src/a.e2e.test.ts', "readFileSync(join(REPO_ROOT, 'README.md'))"],
    ])

    expect(e2eReadersOf('README.md', sources)).toEqual(['src/a.e2e.test.ts'])
  })

  it('should skip a suite naming the folder without resolving from the root', () => {
    const sources = new Map([
      ['src/a.e2e.test.ts', "expect(name).toBe('claude/skills/x')"],
    ])

    expect(e2eReadersOf(skill, sources)).toEqual([])
  })

  it('should skip a suite naming a different folder', () => {
    const sources = new Map([
      ['src/a.e2e.test.ts', "join(process.cwd(), 'docs/agents')"],
    ])

    expect(e2eReadersOf(skill, sources)).toEqual([])
  })
})

describe('e2eCliSpawners', () => {
  it('should select the end-to-end suites that spawn the cli entry', () => {
    const sources = new Map([
      ['src/a.e2e.test.ts', "new URL('../cli.ts', import.meta.url)"],
      ['src/b.e2e.test.ts', "import { run } from '@/cli/run'"],
      ['src/c.test.ts', "new URL('../cli.ts', import.meta.url)"],
    ])

    expect(e2eCliSpawners(sources)).toEqual(['src/a.e2e.test.ts'])
  })

  it('should hold that every real suite imports the command module it drives', () => {
    const drives: Record<string, string> = {
      'src/commands/take.e2e.test.ts': '@/commands/take',
      'src/take/film-step.e2e.test.ts': '@/commands/take',
      'src/browser/swipe.e2e.test.ts': '@/commands/browser',
      'src/commands/browser.e2e.test.ts': '@/commands/browser',
    }
    const sources = readTestSources(process.cwd())
    const spawners = e2eCliSpawners(sources)
    const runtimeImport = (command: string): RegExp =>
      new RegExp(`^import\\s+(?!type\\b)(?:[^'"]*from\\s+)?'${command}'`, 'm')

    const unimported = spawners.filter(
      (path) =>
        drives[path] === undefined ||
        !runtimeImport(drives[path]).test(sources.get(path) ?? ''),
    )

    expect([...spawners].sort()).toEqual(Object.keys(drives).sort())
    expect(unimported).toEqual([])
  })
})

describe('readTestSources', () => {
  let root: string

  const git = (...args: string[]): void => {
    execaSync('git', ['-C', root, ...args], { env: gitEnv(), extendEnv: false })
  }

  const write = (path: string, content: string): void => {
    const full = join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-corpus-readers-'))
    git('init', '--initial-branch=main')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should read tracked tests and leave out sources and untracked files', () => {
    write('src/a.test.ts', 'tracked')
    write('src/a.ts', 'source')
    git('add', '--all')
    write('src/c.test.ts', 'untracked')

    expect([...readTestSources(root)]).toEqual([['src/a.test.ts', 'tracked']])
  })

  it('should append a fixture module beside a test to its source', () => {
    write('src/hooks/guard/small-hooks.test.ts', 'runs ROOT hooks')
    write('src/hooks/guard/fixture.ts', 'export const ROOT')
    git('add', '--all')

    expect([...readTestSources(root)]).toEqual([
      [
        'src/hooks/guard/small-hooks.test.ts',
        'runs ROOT hooks\nexport const ROOT',
      ],
    ])
  })

  it('should not append a production module beside a test', () => {
    write('src/claude/skills.test.ts', 'asserts the parser')
    write('src/claude/skills.ts', 'export const SKILLS')
    git('add', '--all')

    expect([...readTestSources(root)]).toEqual([
      ['src/claude/skills.test.ts', 'asserts the parser'],
    ])
  })

  it('should leave out a tracked test the working tree deleted', () => {
    write('src/a.test.ts', 'tracked')
    git('add', '--all')
    rmSync(join(root, 'src/a.test.ts'))

    expect(readTestSources(root).size).toBe(0)
  })
})
