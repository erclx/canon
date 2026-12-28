import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectRoster } from '@/dispatch/roster'
import { gitEnv } from '@/git/env'

const HERE = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'
const ELSEWHERE = '11112222-1111-4222-8333-444455556666'

let BASE: string

const repo = async (name: string): Promise<string> => {
  const path = join(BASE, name)
  await $`git init -q -b feat/alpha ${path}`.env(gitEnv()).quiet()
  return path
}

const writeSession = (file: string, cwd: string, sessionId?: string): void => {
  writeFileSync(
    join(BASE, 'config', 'sessions', `${file}.json`),
    JSON.stringify({ pid: process.pid, cwd, name: file, sessionId }),
  )
}

beforeEach(() => {
  BASE = mkdtempSync(join(tmpdir(), 'dispatch-roster-'))
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(BASE, 'config'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(BASE, { recursive: true, force: true })
})

describe('projectRoster', () => {
  it('should leave out another project and a session with no id', async () => {
    mkdirSync(join(BASE, 'config', 'sessions'), { recursive: true })
    const [root, other] = await Promise.all([repo('mine'), repo('other')])
    writeSession('mine', root, HERE)
    writeSession('other', other, ELSEWHERE)
    writeSession('unnamed', root)

    expect(await projectRoster(root)()).toEqual([
      { sessionId: HERE, name: 'mine', branch: 'feat/alpha' },
    ])
  })

  it('should answer null, not empty, on a machine with no session records', async () => {
    const root = await repo('mine')

    expect(await projectRoster(root)()).toBeNull()
  })
})
