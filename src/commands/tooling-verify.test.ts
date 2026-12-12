import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const CLI = join(import.meta.dirname, '../cli.ts')
const RUNS = join(import.meta.dirname, '../../.canon/tmp/runs')

// A git hook exports GIT_DIR, so a run under pre-push would resolve the decoy
// against the toolkit's own repository rather than the temp directory.
const buildEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  )

const listRuns = (): string[] => (existsSync(RUNS) ? readdirSync(RUNS) : [])

let decoy: string

beforeEach(() => {
  decoy = realpathSync(mkdtempSync(join(tmpdir(), 'tooling-verify-decoy-')))
  writeFileSync(
    join(decoy, 'package.json'),
    JSON.stringify({ name: '@erclx/canon' }),
  )
})

afterEach(() => {
  rmSync(decoy, { force: true, recursive: true })
})

const verifyFrom = (cwd: string) =>
  spawnSync('bun', [CLI, 'tooling', 'verify', 'vite-react'], {
    cwd,
    encoding: 'utf8',
    env: buildEnv(),
  })

describe('canon tooling verify from another checkout', () => {
  it('should refuse and name the command that verifies that checkout', () => {
    const before = listRuns()

    const run = verifyFrom(decoy)

    expect(run.status).toBe(1)
    expect(run.stderr).toContain(
      `bun ${decoy}/src/cli.ts tooling verify vite-react`,
    )
    expect(listRuns()).toEqual(before)
  })

  it('should refuse from a subdirectory of that checkout', () => {
    const sub = join(decoy, 'tooling')
    mkdirSync(sub)

    const run = verifyFrom(sub)

    expect(run.status).toBe(1)
    expect(run.stderr).toContain(
      `bun ${decoy}/src/cli.ts tooling verify vite-react`,
    )
  })
})
