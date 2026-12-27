import {
  chmodSync,
  copyFileSync,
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
import { CLI, RUN_TIMEOUT_MS } from '@/commands/pr/fixture'

describe('canon pr resolve', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canon-pr-resolve-'))
    const bin = join(dir, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh-threads.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const thread = (id: number, over: Record<string, unknown> = {}) => ({
    id: `node-${id}`,
    isResolved: false,
    comments: {
      nodes: [
        { databaseId: id, body: '**minor**: no.', viewerDidAuthor: true },
      ],
    },
    ...over,
  })
  const opener = (id: number, over: Record<string, unknown>) =>
    thread(id, {
      comments: {
        nodes: [
          {
            databaseId: id,
            body: '**minor**: no.',
            viewerDidAuthor: true,
            ...over,
          },
        ],
      },
    })
  const writePage = (after: string, nodes: unknown[], next?: string) =>
    writeFileSync(
      join(dir, `threads-${after}.json`),
      JSON.stringify({
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                pageInfo: {
                  hasNextPage: next !== undefined,
                  endCursor: next ?? null,
                },
                nodes,
              },
            },
          },
        },
      }),
    )
  const resolved = (): string[] =>
    existsSync(join(dir, 'resolved'))
      ? readFileSync(join(dir, 'resolved'), 'utf8').trim().split('\n')
      : []

  async function runResolve(...args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'resolve', ...args, '--json'],
      {
        cwd: dir,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
          XDG_CACHE_HOME: join(dir, 'cache'),
          GH_REPO: 'o/r',
          FAKE_GH_DIR: dir,
        },
      },
    )
    return {
      record: JSON.parse(result.stdout) as Record<string, unknown>,
      exit: result.exitCode,
    }
  }

  it('should resolve an open thread and leave one already resolved', async () => {
    writePage('', [thread(1), thread(2, { isResolved: true }), thread(3)])

    const { record, exit } = await runResolve('7', '1', '2')

    expect(record).toMatchObject({
      number: 7,
      reason: 'resolved',
      resolved: [1],
      already: [2],
    })
    expect(resolved()).toEqual(['node-1'])
    expect(exit).toBe(0)
  })

  it('should find a thread past the first page', async () => {
    writePage('', [thread(1)], 'cursor2')
    writePage('cursor2', [thread(2)])

    const { record } = await runResolve('7', '2')

    expect(record.resolved).toEqual([2])
  })

  it('should resolve nothing when one id opened no thread here', async () => {
    writePage('', [thread(1)])

    const { record, exit } = await runResolve('7', '1', '99')

    expect(record).toMatchObject({ reason: 'bad-input', comments: [99] })
    expect(resolved()).toEqual([])
    expect(exit).toBe(1)
  })

  it.each([
    ['another account', { viewerDidAuthor: false }],
    ['a person on this account', { body: 'Could this be simpler?' }],
  ])(
    'should resolve nothing when %s opened one of the threads',
    async (_name, over) => {
      writePage('', [thread(1), opener(2, over)])

      const { record } = await runResolve('7', '1', '2')

      expect(record).toMatchObject({ reason: 'not-a-finding', comments: [2] })
      expect(resolved()).toEqual([])
    },
  )

  it('should name what is left when a resolve fails partway', async () => {
    writePage('', [thread(1), thread(2), thread(3)])
    writeFileSync(join(dir, 'refuse'), 'node-2')

    const { record, exit } = await runResolve('7', '1', '2', '3')

    expect(record).toMatchObject({
      reason: 'resolve-failed',
      resolved: [1],
      left: [2, 3],
    })
    expect(exit).toBe(1)
  })

  it('should refuse the read when a page of threads is missing', async () => {
    writePage('', [thread(1)], 'cursor2')

    const { record } = await runResolve('7', '1')

    expect(record.reason).toBe('gh-failed')
    expect(resolved()).toEqual([])
  })

  it('should refuse a number naming no pull request as no-pull', async () => {
    const { record } = await runResolve('8', '1')

    expect(record.reason).toBe('no-pull')
  })

  it('should refuse a malformed id before any call', async () => {
    const { record } = await runResolve('7', 'r1')

    expect(record).toMatchObject({ reason: 'bad-input', input: 'r1' })
  })
})
