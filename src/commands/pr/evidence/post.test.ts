import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLI,
  RUN_TIMEOUT_MS,
  initBranchRepo,
  markedCommentBody,
  writeFakeGh,
} from '@/commands/pr/fixture'
import { renderPreviewBody } from '@/pr/preview-comment'

describe('canon pr evidence --post', () => {
  const LOCAL = 'http://localhost:5173'
  let tempDir: string
  let repoRoot: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-evidence-post-'))
    repoRoot = join(tempDir, 'repo')
    mkdirSync(repoRoot)
    writeFakeGh(
      join(tempDir, 'bin'),
      join(tempDir, 'comments.json'),
      join(tempDir, 'api.log'),
    )
    initBranchRepo(repoRoot, { 'docs/guide.md': '# guide\n' })
    writeThread([])
    writeChecklist('- [ ] the hero settles\n')
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  function writeThread(comments: readonly { id: number; body: string }[]) {
    const rows = comments.map(({ id, body }) => ({
      url: `https://github.com/o/r/pull/7#issuecomment-${id}`,
      body,
    }))
    writeFileSync(
      join(tempDir, 'comments.json'),
      JSON.stringify({ comments: rows }),
    )
  }

  function writeChecklist(text: string): void {
    writeFileSync(join(tempDir, 'checklist.md'), text)
  }

  /** Each comment write the stub took, in order, as `<method> <path> <heading>`. */
  function writes(): string[] {
    const log = join(tempDir, 'comment-writes.log')
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
  }

  async function run(...args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot, ...args],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
      },
    )
    return {
      exit: result.exitCode,
      record: JSON.parse(result.stdout) as Record<string, unknown>,
      stderr: result.stderr,
    }
  }

  const withChecklist = (...args: string[]) =>
    run('--checklist', join(tempDir, 'checklist.md'), ...args)

  it('should create both comments, the preview first, and report each', async () => {
    const { record, exit } = await withChecklist('--local', LOCAL, '--post')

    expect(exit).toBe(0)
    expect(record.reason).toBe('ok')
    expect(record.posted).toEqual({
      preview: {
        action: 'create',
        id: 901,
        url: 'https://github.com/o/r/pull/7#issuecomment-901',
      },
      evidence: {
        action: 'create',
        id: 902,
        url: 'https://github.com/o/r/pull/7#issuecomment-902',
      },
    })
    expect(writes()).toEqual(['create ## Preview', 'create ## Evidence'])
  })

  it('should edit each comment under the id read from the thread', async () => {
    writeThread([
      { id: 31, body: renderPreviewBody({ local: LOCAL }, 'o/r') ?? '' },
      { id: 32, body: markedCommentBody() },
    ])

    const { record } = await run('--post')

    expect(writes()).toEqual(['edit 31 ## Preview', 'edit 32 ## Evidence'])
    expect(record.posted).toMatchObject({
      preview: { action: 'edit', id: 31 },
      evidence: { action: 'edit', id: 32 },
    })
  })

  it('should delete a preview comment whose last link was dropped', async () => {
    writeThread([
      { id: 31, body: renderPreviewBody({ local: LOCAL }, 'o/r') ?? '' },
      { id: 32, body: markedCommentBody() },
    ])

    const { record } = await run('--local-skip', 'no-server', '--post')

    expect(readFileSync(join(tempDir, 'deletes.log'), 'utf8')).toBe('31\n')
    expect(record.posted).toMatchObject({
      preview: { action: 'delete', id: 31 },
      evidence: { action: 'edit', id: 32 },
    })
  })

  it('should write no comment without the flag', async () => {
    const { record } = await withChecklist('--local', LOCAL)

    expect(record.reason).toBe('ok')
    expect(record).not.toHaveProperty('posted')
    expect(writes()).toEqual([])
  })

  it('should write nothing when there is no evidence', async () => {
    const { record } = await run('--local', LOCAL, '--post')

    expect(record.reason).toBe('no-evidence')
    expect(writes()).toEqual([])
  })

  it('should name a banned character and send nothing', async () => {
    writeFileSync(
      join(tempDir, 'pr-body'),
      '## Testing\n\n- [x] UI pass, 1 of 1 boxes passed at `1111111` <!-- pr-ui-pass -->\n',
    )
    writeChecklist('- [ ] the hero \u2014 it settles\n')

    const { record, exit, stderr } = await withChecklist(
      '--local',
      LOCAL,
      '--post',
    )

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      reason: 'scan-failed',
      bannedCharacters: [expect.any(String)],
    })
    expect(stderr).toContain('the hero \u2014 it settles')
    expect(writes()).toEqual([])
    expect(existsSync(join(tempDir, 'body-write.log'))).toBe(false)
  })

  it('should keep the preview that landed when the evidence is refused', async () => {
    writeFileSync(
      join(tempDir, 'evidence-write-fail'),
      'gh: Forbidden (HTTP 403)',
    )

    const { record, exit } = await withChecklist('--local', LOCAL, '--post')

    expect(exit).toBe(1)
    expect(record).toMatchObject({
      reason: 'post-failed',
      posted: { preview: { action: 'create', id: 901 } },
      failed: { evidence: { action: 'create', mayHaveLanded: false } },
    })
  })

  it('should say the text may have landed when GitHub gives no answer', async () => {
    writeFileSync(join(tempDir, 'evidence-write-fail'), 'connection reset')

    const { record } = await withChecklist('--post')

    expect(record).toMatchObject({
      reason: 'post-failed',
      posted: {},
      failed: { evidence: { action: 'create', mayHaveLanded: true } },
    })
    expect(writes()).toEqual(['create ## Evidence'])
  })

  it('should refuse beside --check', async () => {
    const { record } = await run('--check', '--post')

    expect(record.reason).toBe('check-writes')
  })
})
