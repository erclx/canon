import { execaSync } from 'execa'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'

const REPO_HOOK = join(import.meta.dirname, '../../.husky/pre-commit')
const BASE_HOOK = join(
  import.meta.dirname,
  '../../tooling/base/configs/.husky/pre-commit',
)

const VERB_USAGE = 'Usage: canon hooks pre-commit [options]'
const ROOT_USAGE = 'Usage: canon [command]'

let root: string
let bin: string

/** A stub that answers `--help` with `usage`, logs every other call, and exits `code`. */
function stub(name: string, usage: string, code = 0): void {
  copyFileSync(
    new URL('./fixtures/usage-stub.sh', import.meta.url),
    join(bin, name),
  )
  chmodSync(join(bin, name), 0o755)
  writeFileSync(join(bin, `${name}.usage`), `${usage}\n`)
  writeFileSync(join(bin, `${name}.exit`), `${code}\n`)
}

function calls(name: string): string {
  const log = join(bin, `${name}.log`)
  return existsSync(log) ? readFileSync(log, 'utf8') : ''
}

function runHook(hook: string): { code: number; stderr: string } {
  const result = execaSync('sh', ['-e', hook], {
    cwd: root,
    env: { ...gitEnv(), PATH: `${bin}:/usr/bin:/bin` },
    extendEnv: false,
    reject: false,
  })
  return { code: result.exitCode ?? 1, stderr: result.stderr }
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'canon-pre-commit-hook-')))
  bin = join(root, '.bin')
  mkdirSync(bin)
  stub('bunx', '')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('pre-commit hook (base copy)', () => {
  it('should run the check and then lint-staged', () => {
    stub('canon', VERB_USAGE)

    const { code } = runHook(BASE_HOOK)

    expect({ code, canon: calls('canon'), bunx: calls('bunx') }).toEqual({
      code: 0,
      canon: 'hooks pre-commit\n',
      bunx: 'lint-staged\n',
    })
  })

  it('should refuse the commit ahead of lint-staged when the check refuses', () => {
    stub('canon', VERB_USAGE, 2)

    const { code } = runHook(BASE_HOOK)

    expect({ code, bunx: calls('bunx') }).toEqual({ code: 2, bunx: '' })
  })

  it('should say nothing was checked with no canon and still run lint-staged', () => {
    const { code, stderr } = runHook(BASE_HOOK)

    expect({ code, bunx: calls('bunx') }).toEqual({
      code: 0,
      bunx: 'lint-staged\n',
    })
    expect(stderr).toContain('no staged rule or skill was checked')
  })

  it('should say nothing was checked on a canon lacking the verb', () => {
    stub('canon', ROOT_USAGE)

    const { code, stderr } = runHook(BASE_HOOK)

    expect({ code, canon: calls('canon'), bunx: calls('bunx') }).toEqual({
      code: 0,
      canon: '',
      bunx: 'lint-staged\n',
    })
    expect(stderr).toContain('no staged rule or skill was checked')
  })

  it('should still fail the commit when lint-staged fails', () => {
    stub('canon', VERB_USAGE)
    stub('bunx', '', 1)

    expect(runHook(BASE_HOOK).code).toBe(1)
  })
})

describe('pre-commit hook (repo copy)', () => {
  it('should run the check from source and then lint-staged', () => {
    stub('bun', VERB_USAGE)

    const { code } = runHook(REPO_HOOK)

    expect({ code, bun: calls('bun'), bunx: calls('bunx') }).toEqual({
      code: 0,
      bun: 'src/cli.ts hooks pre-commit\n',
      bunx: 'lint-staged\n',
    })
  })

  it('should refuse the commit ahead of lint-staged when the check refuses', () => {
    stub('bun', VERB_USAGE, 2)

    const { code } = runHook(REPO_HOOK)

    expect({ code, bunx: calls('bunx') }).toEqual({ code: 2, bunx: '' })
  })
})
