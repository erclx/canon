import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readPlanDrift } from '@/dispatch/plan-drift'
import { gitEnv } from '@/git/env'

let ROOT: string

const PLAN = '.canon/plans/feature-alpha.md'

async function git(...args: string[]): Promise<string> {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  const run = await $`git -C ${ROOT} ${identity} ${args}`.env(gitEnv()).quiet()
  return run.text().trim()
}

function write(path: string, text: string): void {
  mkdirSync(dirname(join(ROOT, path)), { recursive: true })
  writeFileSync(join(ROOT, path), text)
}

async function commit(files: Record<string, string>): Promise<string> {
  for (const [path, text] of Object.entries(files)) write(path, text)
  await git('add', '--', ...Object.keys(files))
  await git('commit', '-q', '--no-verify', '-m', 'change')
  return git('rev-parse', 'HEAD')
}

function writePlan(stamp: string, declared: string[]): void {
  write(
    PLAN,
    [
      '# Feature: alpha',
      '',
      '## Constraints',
      '',
      stamp,
      '',
      '## Files to touch',
      '',
      ...declared.map((path) => `- \`${path}\`: changed`),
      '',
    ].join('\n'),
  )
}

beforeEach(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dispatch-drift-'))
  await git('init', '-q', '-b', 'main')
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('readPlanDrift', () => {
  it('should name only the plan files main changed since its commit', async () => {
    const base = await commit({ 'src/a.ts': '1', 'src/b.ts': '1' })
    writePlan(`Measured against \`${base}\` on 2026-12-28.`, [
      'src/a.ts',
      'src/b.ts',
    ])
    await commit({ 'src/a.ts': '2', 'src/other.ts': '1' })

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'read',
      changed: ['src/a.ts'],
    })
  })

  it('should name a declared folder once when files under it changed', async () => {
    const base = await commit({ 'src/lib/a.ts': '1' })
    writePlan(`Measured against \`${base}\` on 2026-12-28.`, ['src/lib/'])
    await commit({ 'src/lib/a.ts': '2', 'src/lib/b.ts': '1' })

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'read',
      changed: ['src/lib'],
    })
  })

  it('should name a file main moved away under the path the plan knows', async () => {
    const base = await commit({ 'src/a.ts': 'a long enough line to match\n' })
    writePlan(`Measured against \`${base}\` on 2026-12-28.`, ['src/a.ts'])
    await git('mv', 'src/a.ts', 'src/moved.ts')
    await git('commit', '-q', '--no-verify', '-m', 'move')

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'read',
      changed: ['src/a.ts'],
    })
  })

  it('should leave out what a side branch holding the commit changed', async () => {
    await commit({ 'src/a.ts': '1' })
    await git('checkout', '-q', '-b', 'side')
    const side = await commit({ 'src/a.ts': '2' })
    await git('checkout', '-q', 'main')
    writePlan(`Measured against \`${side}\` on 2026-12-28.`, ['src/a.ts'])

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'read',
      changed: [],
    })
  })

  it('should read a plan naming no commit as unread', async () => {
    await commit({ 'src/a.ts': '1' })
    writePlan('- Shared path: another row edits it', ['src/a.ts'])

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'unread',
      reason: 'no-commit',
    })
  })

  it('should read a commit this checkout lacks as unread rather than unchanged', async () => {
    await commit({ 'src/a.ts': '1' })
    writePlan('Measured against `0123456789` on 2026-12-28.', ['src/a.ts'])

    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'unread',
      reason: 'git-failed',
    })
  })

  it('should read a missing plan file as unread', async () => {
    expect(await readPlanDrift(ROOT, PLAN)).toEqual({
      kind: 'unread',
      reason: 'no-plan',
    })
  })
})
