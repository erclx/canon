import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, PROXY_GH, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

const BODY = [
  '## Summary',
  '',
  'Speed up the read. The read takes 4 ms, down from 9 ms. HELD argument.',
  '',
  '## Testing',
  '',
  '- [x] `bun run check`',
  '',
  '## Technical context',
  '',
  'HELD reasoning.',
].join('\n')

describe('canon pr sections', () => {
  let root: string

  const writePull = (overrides: Record<string, unknown> = {}) =>
    writeFileSync(
      join(root, 'pull.json'),
      JSON.stringify({
        number: 7,
        title: 'feat(pr): add a read',
        html_url: 'https://github.com/o/r/pull/7',
        head: { ref: 'feat/x', sha: 'abc123' },
        body: BODY,
        ...overrides,
      }),
    )

  const run = (...args: string[]) =>
    execa(process.execPath, [CLI, 'pr', 'sections', ...args, '--root', root], {
      cwd: root,
      reject: false,
      timeout: RUN_TIMEOUT_MS,
      env: {
        PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
        FAKE_DIR: root,
        CANON_GH_ETAGS: 'off',
      },
    })

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-pr-sections-'))
    mkdirSync(join(root, 'bin'))
    writeFileSync(join(root, 'bin', 'gh'), PROXY_GH, { mode: 0o755 })
    writePull()
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should print the record with the held sections named and their text absent', async () => {
    const result = await run('7', '--json')

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      root,
      number: 7,
      title: 'feat(pr): add a read',
      head: 'abc123',
      url: 'https://github.com/o/r/pull/7',
      sections: [{ heading: 'Testing', text: '- [x] `bun run check`' }],
      heldBack: ['Summary', 'Technical context'],
    })
  })

  it('should hold back the same text without --json', async () => {
    const result = await run('7')

    expect(result.stdout).toBe('## Testing\n\n- [x] `bun run check`')
    expect(result.stderr).toContain('Technical context')
    expect(result.stderr).not.toContain('HELD')
  })

  it('should add the claim on a perf title and nothing else of the Summary', async () => {
    writePull({ title: 'perf(pr): speed up the read' })

    const result = await run('7', '--json')

    expect(JSON.parse(result.stdout).claim).toBe(
      'The read takes 4 ms, down from 9 ms.',
    )
    expect(result.stdout).not.toContain('HELD')
  })

  it('should return empty lists for a pull request with no body', async () => {
    writePull({ body: null })

    const result = await run('7', '--json')

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      sections: [],
      heldBack: [],
    })
  })

  it.each([
    ['33x8', 'bad-input'],
    ['404', 'no-pull'],
    ['8', 'gh-failed'],
  ])('should refuse %s with %s', async (number, reason) => {
    const result = await run(number, '--json')

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).reason).toBe(reason)
  })
})
