import { execaSync } from 'execa'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  gitBlobHash,
  serializeHistory,
  SHIPPED_HISTORY_PATH,
} from '@/sync/history'
import { buildSeedsReport } from '@/sync/seeds-report'

const SEEDS_DIR = join('tooling', 'claude', 'seeds')

let TOOLKIT: string
let TARGET: string

function write(root: string, rel: string, content: string): void {
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function writeSeed(rel: string, content: string): void {
  write(TOOLKIT, join(SEEDS_DIR, rel), content)
}

function writeShippedIndex(rel: string, content: string, commit: string): void {
  const path = join(SEEDS_DIR, rel).split(sep).join('/')
  const blobs = new Map([[gitBlobHash(Buffer.from(content)), commit]])
  write(
    TOOLKIT,
    SHIPPED_HISTORY_PATH,
    serializeHistory(new Map([[path, blobs]])),
  )
}

function git(root: string, ...args: string[]): void {
  execaSync('git', ['-C', root, ...args], {
    env: {
      ...gitEnv(),
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
    extendEnv: false,
  })
}

function stateOf(rel: string, entries: ReturnType<typeof entriesOf>): string {
  return entries.find((entry) => entry.rel === rel)?.state ?? 'absent'
}

function entriesOf() {
  return buildSeedsReport(TOOLKIT, TARGET).entries
}

beforeEach(() => {
  TOOLKIT = mkdtempSync(join(tmpdir(), 'canon-seeds-toolkit-'))
  TARGET = mkdtempSync(join(tmpdir(), 'canon-seeds-target-'))
})

afterEach(() => {
  rmSync(TOOLKIT, { recursive: true, force: true })
  rmSync(TARGET, { recursive: true, force: true })
})

describe('buildSeedsReport', () => {
  it('should report nothing for a toolkit shipping no seeds', () => {
    expect(buildSeedsReport(TOOLKIT, TARGET)).toEqual({
      entries: [],
      historyUnavailable: false,
    })
  })

  it('should report a seed the target never installed as missing', () => {
    writeSeed('CLAUDE.md', 'seed body\n')

    expect(stateOf('CLAUDE.md', entriesOf())).toBe('missing')
  })

  it('should report an untouched seed as matching', () => {
    writeSeed('CLAUDE.md', 'seed body\n')
    write(TARGET, 'CLAUDE.md', 'seed body\n')

    expect(stateOf('CLAUDE.md', entriesOf())).toBe('matching')
  })

  it('should report an edited seed as drifted', () => {
    writeSeed('CLAUDE.md', 'seed body\n')
    write(TARGET, 'CLAUDE.md', 'project body\n')

    expect(stateOf('CLAUDE.md', entriesOf())).toBe('drifted')
  })

  it('should report a stub-marked seed installed stripped as matching', () => {
    writeSeed('CLAUDE.md', '---\ntitle: Project\nstub: true\n---\n\nbody\n')
    write(TARGET, 'CLAUDE.md', '---\ntitle: Project\n---\n\nbody\n')

    expect(stateOf('CLAUDE.md', entriesOf())).toBe('matching')
  })

  it('should still report an edited stub-marked seed as drifted', () => {
    writeSeed('CLAUDE.md', '---\ntitle: Project\nstub: true\n---\n\nbody\n')
    write(TARGET, 'CLAUDE.md', '---\ntitle: Project\n---\n\nproject body\n')

    expect(stateOf('CLAUDE.md', entriesOf())).toBe('drifted')
  })

  it('should classify a seed under .claude alongside the root one', () => {
    writeSeed(join('.claude', 'REQUIREMENTS.md'), 'seed body\n')
    write(TARGET, join('.claude', 'REQUIREMENTS.md'), 'seed body\n')

    expect(stateOf(join('.claude', 'REQUIREMENTS.md'), entriesOf())).toBe(
      'matching',
    )
  })

  it('should report history as unavailable when a differing seed cannot be attributed', () => {
    writeSeed('CLAUDE.md', 'seed body\n')
    write(TARGET, 'CLAUDE.md', 'project body\n')

    expect(buildSeedsReport(TOOLKIT, TARGET).historyUnavailable).toBe(true)
  })

  it('should attribute an older shipped copy as stale from the shipped index with no git', () => {
    writeSeed('CLAUDE.md', 'new body\n')
    write(TARGET, 'CLAUDE.md', 'old body\n')
    writeShippedIndex('CLAUDE.md', 'old body\n', 'c0ffee')

    const report = buildSeedsReport(TOOLKIT, TARGET)

    expect(report.entries).toEqual([
      { state: 'stale', rel: 'CLAUDE.md', since: 'c0ffee' },
    ])
    expect(report.historyUnavailable).toBe(false)
  })

  it('should read the shipped index for a package untracked inside an enclosing git repository', () => {
    const enclosing = TOOLKIT
    git(enclosing, 'init', '--initial-branch=main')
    write(enclosing, 'README.md', 'project\n')
    git(enclosing, 'add', 'README.md')
    git(enclosing, 'commit', '-m', 'add readme')
    TOOLKIT = join(enclosing, 'node_modules', 'canon')
    writeSeed('CLAUDE.md', 'new body\n')
    write(TARGET, 'CLAUDE.md', 'old body\n')
    writeShippedIndex('CLAUDE.md', 'old body\n', 'c0ffee')

    const report = buildSeedsReport(TOOLKIT, TARGET)
    TOOLKIT = enclosing

    expect(report.entries).toEqual([
      { state: 'stale', rel: 'CLAUDE.md', since: 'c0ffee' },
    ])
    expect(report.historyUnavailable).toBe(false)
  })

  it('should not reach for history when every seed matches', () => {
    writeSeed('CLAUDE.md', 'seed body\n')
    write(TARGET, 'CLAUDE.md', 'seed body\n')

    expect(buildSeedsReport(TOOLKIT, TARGET).historyUnavailable).toBe(false)
  })

  describe('retired hooks', () => {
    const RETIRED = join('.claude', 'hooks', 'old.sh')

    function retiredEntries() {
      return buildSeedsReport(TOOLKIT, TARGET, ['old.sh']).entries
    }

    it('should leave out a retired hook the target does not hold', () => {
      expect(retiredEntries()).toEqual([])
    })

    it('should attribute a retired hook the toolkit once shipped', () => {
      write(TARGET, RETIRED, 'old body\n')
      writeShippedIndex(RETIRED, 'old body\n', 'c0ffee')

      expect(retiredEntries()).toEqual([
        { state: 'retired', rel: RETIRED, since: 'c0ffee' },
      ])
    })

    it('should leave an edited retired hook unattributed', () => {
      write(TARGET, RETIRED, 'project body\n')
      writeShippedIndex(RETIRED, 'old body\n', 'c0ffee')

      expect(retiredEntries()).toEqual([{ state: 'retired', rel: RETIRED }])
    })

    it('should report history as unavailable for a retired hook with none to read', () => {
      write(TARGET, RETIRED, 'old body\n')

      const report = buildSeedsReport(TOOLKIT, TARGET, ['old.sh'])

      expect(report.entries).toEqual([{ state: 'retired', rel: RETIRED }])
      expect(report.historyUnavailable).toBe(true)
    })

    it('should attribute a deleted hook from the toolkit git history', () => {
      git(TOOLKIT, 'init', '--initial-branch=main')
      writeSeed(RETIRED, 'old body\n')
      git(TOOLKIT, 'add', '.')
      git(TOOLKIT, 'commit', '-m', 'add hook')
      git(TOOLKIT, 'rm', '-q', join(SEEDS_DIR, RETIRED))
      git(TOOLKIT, 'commit', '-m', 'retire hook')
      write(TARGET, RETIRED, 'old body\n')

      const [entry] = retiredEntries()

      expect(entry?.state).toBe('retired')
      expect(entry?.since).toMatch(/^[0-9a-f]{40}$/)
    })
  })
})
