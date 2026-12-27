import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Command } from 'commander'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { register } from '@/commands/init'
import { gitEnv } from '@/git/env'
import { readInstalled } from '@/version/installed'

// The suite runs from a checkout, where no package manager owns the command and the version stop never applies.
vi.mock('@/version/manager', () => ({
  detectManager: () => ({ id: 'npm', evidence: 'node_modules' }),
}))

let target: string
let stderr: string

function publish(version: string): void {
  vi.stubGlobal('fetch', async () => Response.json({ latest: version }))
}

async function init(...args: string[]): Promise<typeof process.exitCode> {
  const program = new Command()
  register(program)
  await program.parseAsync(['init', ...args, target], { from: 'user' })
  return process.exitCode
}

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), 'canon-init-'))
  stderr = ''
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk)
    return true
  })
})

afterEach(() => {
  process.exitCode = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  rmSync(target, { recursive: true, force: true })
})

describe('canon init', () => {
  it('should write nothing when a newer release is published', async () => {
    publish('9999.0.0')

    const code = await init('--tooling')

    expect(code).toBe(1)
    expect(readdirSync(target)).toEqual([])
  }, 60_000)

  it('should leave the hook and scripts of a project with code alone, naming them', async () => {
    publish(readInstalled().version ?? '')
    const hook = 'make test\n'
    const manifest =
      '{ "scripts": { "check": "make lint", "format": "gofmt" } }\n'
    mkdirSync(join(target, '.husky'))
    writeFileSync(join(target, '.husky/pre-push'), hook)
    writeFileSync(join(target, 'package.json'), manifest)
    spawnSync('git', ['init', '-q', target], { env: gitEnv() })

    const code = await init()

    expect(code).toBe(0)
    expect(readFileSync(join(target, '.husky/pre-push'), 'utf8')).toBe(hook)
    expect(readFileSync(join(target, 'package.json'), 'utf8')).toBe(manifest)
    expect(readdirSync(target)).toContain('CLAUDE.md')
    expect(stderr).toContain(
      '.husky/pre-push, package.json:check, package.json:format',
    )
  }, 60_000)
})
