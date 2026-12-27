import {
  chmodSync,
  copyFileSync,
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
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

// The page fake answers both listings from one set of pages, so each row
// carries the review fields and the comment field together.
describe('canon pr thread', () => {
  let root: string
  let pages: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-pr-thread-'))
    const bin = join(root, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh-pages.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
    pages = join(root, 'pages')
    mkdirSync(pages)
    log = join(root, 'calls')
    writeFileSync(log, '')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const row = (id: number) => ({
    id,
    body: `row ${id}`,
    commit_id: 'abc',
    submitted_at: '2026-12-10T00:00:00Z',
    created_at: '2026-12-10T01:00:00Z',
    user: { login: 'someone' },
  })
  const rows = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => row(from + i))
  const writePage = (page: number, body: unknown) =>
    writeFileSync(join(pages, `page-${page}.json`), JSON.stringify(body))
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)

  async function runThread(number = '7', ...flags: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'thread', number, '--json', '--root', root, ...flags],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
          XDG_CACHE_HOME: join(root, 'cache'),
          GH_REPO: 'o/r',
          FAKE_GH_LOG: log,
          FAKE_GH_PAGES: pages,
          FAKE_GH_DIR: root,
        },
        extendEnv: false,
      },
    )
    return {
      exit: result.exitCode,
      record: JSON.parse(String(result.stdout).trim().split('\n').at(-1) ?? ''),
    }
  }

  it('should walk every page of both listings', async () => {
    writePage(1, rows(1, 100))
    writePage(2, rows(101, 1))

    const { exit, record } = await runThread()

    expect(exit).toBe(0)
    expect(record.number).toBe(7)
    expect(record.reviews).toHaveLength(101)
    expect(record.comments).toHaveLength(101)
    expect(record.reviews[0]).toEqual({
      body: 'row 1',
      commitId: 'abc',
      submittedAt: '2026-12-10T00:00:00Z',
    })
    expect(record.comments[0]).toEqual({
      body: 'row 1',
      createdAt: '2026-12-10T01:00:00Z',
    })
  })

  it('should answer a second call over unchanged pages from the store on a 304', async () => {
    writePage(1, rows(1, 3))
    const first = await runThread()
    const start = calls().length

    const second = await runThread()

    const since = calls().slice(start)
    expect(since).toHaveLength(2)
    expect(since.every((call) => call.includes('If-None-Match'))).toBe(true)
    expect(since.some((call) => call.includes('pulls/7/reviews'))).toBe(true)
    expect(since.some((call) => call.includes('issues/7/comments'))).toBe(true)
    expect(second.record).toEqual(first.record)
  })

  it('should read a pending review as a null submittedAt', async () => {
    const { submitted_at: _, ...pending } = row(1)
    writePage(1, [pending])

    const { record } = await runThread()

    expect(record.reviews[0].submittedAt).toBeNull()
  })

  it('should refuse the whole thread rather than return a short one when a page fails', async () => {
    writePage(1, rows(1, 100))
    writeFileSync(join(pages, 'page-2.fail'), '')

    const { exit, record } = await runThread()

    expect(exit).toBe(1)
    expect(record.reason).toBe('gh-failed')
    expect(record.reviews).toBeUndefined()
  })

  it('should refuse a malformed number before any call', async () => {
    const { exit, record } = await runThread('33x8')

    expect(exit).toBe(1)
    expect(record.reason).toBe('bad-input')
    expect(record.input).toBe('33x8')
    expect(calls()).toEqual([])
  })

  describe('with --threads', () => {
    beforeEach(() => {
      copyFileSync(
        join(import.meta.dirname, 'fixtures/fake-gh-threads.sh'),
        join(root, 'bin/gh'),
      )
      chmodSync(join(root, 'bin/gh'), 0o755)
    })

    const comment = (id: number, over: Record<string, unknown> = {}) => ({
      id,
      in_reply_to_id: null,
      path: 'src/a.ts',
      line: null,
      start_line: null,
      original_line: 14,
      original_start_line: 12,
      body: '**minor**: no.',
      html_url: `https://github.com/o/r/pull/7#discussion_r${id}`,
      created_at: '2026-12-10T00:00:00Z',
      user: { login: 'someone' },
      ...over,
    })
    const writeComments = (rows: unknown[]) =>
      writeFileSync(join(root, 'inline.json'), JSON.stringify(rows))
    const writeStates = (
      after: string,
      states: [number, boolean][],
      next?: string,
    ) =>
      writeFileSync(
        join(root, `threads-${after}.json`),
        JSON.stringify({
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  pageInfo: {
                    hasNextPage: next !== undefined,
                    endCursor: next ?? null,
                  },
                  nodes: states.map(([id, isResolved]) => ({
                    id: `node-${id}`,
                    isResolved,
                    comments: {
                      nodes: [
                        { databaseId: id, body: '', viewerDidAuthor: true },
                      ],
                    },
                  })),
                },
              },
            },
          },
        }),
      )

    it('should list each thread with its lines, state, and replies', async () => {
      writeComments([
        comment(1),
        comment(2, { body: 'A question.', original_start_line: null }),
        comment(3, { in_reply_to_id: 1, body: 'Fixed.' }),
      ])
      writeStates('', [[1, true]], 'cursor2')
      writeStates('cursor2', [[2, false]])

      const { record } = await runThread('7', '--threads')

      expect(record.threads).toEqual([
        {
          id: 1,
          url: 'https://github.com/o/r/pull/7#discussion_r1',
          author: 'someone',
          path: 'src/a.ts',
          line: null,
          startLine: null,
          originalLine: 14,
          originalStartLine: 12,
          severity: 'minor',
          state: 'resolved',
          body: '**minor**: no.',
          createdAt: '2026-12-10T00:00:00Z',
          replies: [
            {
              id: 3,
              author: 'someone',
              body: 'Fixed.',
              createdAt: '2026-12-10T00:00:00Z',
            },
          ],
        },
        expect.objectContaining({
          id: 2,
          originalStartLine: null,
          severity: null,
          state: 'open',
          replies: [],
        }),
      ])
    })

    it('should refuse the whole record when a page of states cannot be read', async () => {
      writeComments([comment(1)])
      writeStates('', [[1, false]], 'cursor2')

      const { exit, record } = await runThread('7', '--threads')

      expect(exit).toBe(1)
      expect(record.reason).toBe('gh-failed')
      expect(record.reviews).toBeUndefined()
    })
  })

  it('should carry no threads and read none without the flag', async () => {
    const { record } = await runThread()

    expect(record).not.toHaveProperty('threads')
    expect(calls().some((call) => call.includes('pulls/7/comments'))).toBe(
      false,
    )
  })
})
