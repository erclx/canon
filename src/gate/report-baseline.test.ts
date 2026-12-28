import { type SpawnSyncReturns, spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../scripts/ci/report-baseline.sh')
const FRAME = 'assets/evidence/home/top/390--dark.png'
const ADDED = 'assets/evidence/home/added/390--dark.png'
const MOVED = '### The landing page capture moved'

const GIT_ENV = {
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_AUTHOR_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
}

let root: string
let repo: string
let summary: string

const git = (...args: string[]): void => {
  spawnSync('git', args, { cwd: repo, env: { ...process.env, ...GIT_ENV } })
}

const writeFile = (path: string, content: string): void => {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), content)
}

const runScript = (): SpawnSyncReturns<string> =>
  spawnSync('bash', [SCRIPT], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
  })

const readSummary = (): string => readFileSync(summary, 'utf8')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'report-baseline-'))
  repo = join(root, 'repo')
  summary = join(root, 'summary.md')
  mkdirSync(repo)
  git('init', '-q')
  writeFile(FRAME, 'frame\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'baseline')
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

describe('report-baseline.sh', () => {
  it('should report a match when every frame equals the baseline', () => {
    const result = runScript()

    expect(result.status).toBe(0)
    expect(readSummary()).not.toContain(MOVED)
  })

  it('should name a frame that changed', () => {
    writeFile(FRAME, 'changed\n')

    const result = runScript()

    expect(result.status).toBe(0)
    expect(readSummary()).toContain(MOVED)
    expect(readSummary()).toContain(FRAME)
  })

  it('should name a frame no baseline holds yet', () => {
    writeFile(ADDED, 'new\n')

    const result = runScript()

    expect(result.status).toBe(0)
    expect(readSummary()).toContain(MOVED)
    expect(readSummary()).toContain(ADDED)
  })

  it('should name a frame the capture dropped', () => {
    rmSync(join(repo, FRAME))

    const result = runScript()

    expect(result.status).toBe(0)
    expect(readSummary()).toContain(MOVED)
    expect(readSummary()).toContain(FRAME)
  })
})
