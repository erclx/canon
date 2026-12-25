import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PASS } from '@/hooks/check'
import { scratchGuard } from '@/hooks/scratch-guard'

const ROOT = join(import.meta.dirname, '../..')

const JOB_NOTE = '/home/someone/.claude/jobs/efde12bc/tmp/notes.md'

let project: string

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'scratch-guard-'))
})

afterEach(() => {
  rmSync(project, { recursive: true, force: true })
})

const guard = (file_path: string) =>
  scratchGuard({
    canon: () => Promise.resolve(undefined),
    payload: {
      session_id: 'scratch-parity',
      tool_input: { file_path },
      tool_name: 'Write',
    },
    project,
  })

const isIgnored = (path: string): boolean =>
  spawnSync('git', ['check-ignore', '--quiet', path], { cwd: ROOT }).status ===
  0

describe('scratchGuard', () => {
  it('should accept the scratch folder git ignores and send other temp writes there', async () => {
    const scratch = '.canon/tmp/topic/notes.md'

    expect(await guard(`/tmp/repo/${scratch}`)).toEqual(PASS)
    expect(await guard('/tmp/notes.md')).toMatchObject({
      kind: 'note',
      text: expect.stringContaining('.canon/tmp/<slug>/'),
    })
    expect(isIgnored(scratch)).toBe(true)
  })

  it('should pass a write under the harness job folder and leave no marker', async () => {
    expect(await guard(JOB_NOTE)).toEqual(PASS)
    expect(existsSync(join(project, '.canon'))).toBe(false)
  })

  it.each([
    '/elsewhere/tmp/notes.md',
    '/home/someone/.claude/jobs-old/tmp/notes.md',
    '/home/someone/jobs/tmp/notes.md',
  ])('should still warn on %s', async (path) => {
    expect((await guard(path)).kind).toBe('note')
  })
})
