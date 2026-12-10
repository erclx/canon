import {
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  conditionalRead,
  etagStoreDir,
  type GhRun,
  parseIncluded,
  pruneStored,
  readStored,
  storableRead,
  storeKey,
  writeStored,
} from '@/pr/etag-store'

const ARGS = ['api', 'repos/{owner}/{repo}/pulls/7'] as const

function response(status: string, etag: string | undefined, body: string) {
  const head = [`HTTP/2.0 ${status}`]
  if (etag !== undefined) head.push(`Etag: ${etag}\r`)
  head.push('X-Ratelimit-Limit: 5000\r', 'X-Ratelimit-Remaining: 812\r')
  return `${head.join('\n')}\n\r\n${body}`
}

/** A gh that answers each call from the queue and records the args it was handed. */
function fakeGh(answers: GhRun[]) {
  const calls: (readonly string[])[] = []
  const run = async (args: readonly string[]): Promise<GhRun> => {
    calls.push(args)
    const next = answers.shift()
    if (next === undefined) throw new Error('unexpected gh call')
    return next
  }
  return { calls, run }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canon-etags-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('conditionalRead', () => {
  it('should serve the stored body on a 304 after sending its etag', async () => {
    await writeStored(dir, 'k', { etag: '"abc"', body: '{"state":"open"}' })
    const gh = fakeGh([
      {
        stdout: response('304 Not Modified', '"abc"', ''),
        stderr: 'gh: HTTP 304',
        exitCode: 1,
      },
    ])

    const outcome = await conditionalRead(dir, 'k', ARGS, gh.run)

    expect(gh.calls[0]).toEqual([
      'api',
      '-i',
      '-H',
      'If-None-Match: "abc"',
      'repos/{owner}/{repo}/pulls/7',
    ])
    expect(outcome).toMatchObject({ kind: 'read', stdout: '{"state":"open"}' })
  })

  it('should replace the entry and serve the new body on a 200', async () => {
    await writeStored(dir, 'k', { etag: '"abc"', body: '{"state":"open"}' })
    const gh = fakeGh([
      {
        stdout: response('200 OK', '"def"', '{"state":"closed"}'),
        stderr: '',
        exitCode: 0,
      },
    ])

    const outcome = await conditionalRead(dir, 'k', ARGS, gh.run)

    expect(outcome).toMatchObject({
      kind: 'read',
      stdout: '{"state":"closed"}',
    })
    expect(await readStored(dir, 'k')).toEqual({
      etag: '"def"',
      body: '{"state":"closed"}',
    })
  })

  it('should send no etag and store the answer when nothing is stored', async () => {
    const gh = fakeGh([
      { stdout: response('200 OK', '"abc"', '[]'), stderr: '', exitCode: 0 },
    ])

    await conditionalRead(dir, 'k', ARGS, gh.run)

    expect(gh.calls[0]).toEqual(['api', '-i', 'repos/{owner}/{repo}/pulls/7'])
    expect(await readStored(dir, 'k')).toEqual({ etag: '"abc"', body: '[]' })
  })

  it('should report a 404 as failed with gh stderr, storing nothing', async () => {
    const gh = fakeGh([
      {
        stdout: response('404 Not Found', undefined, '{"message":"Not Found"}'),
        stderr: 'gh: Not Found (HTTP 404)',
        exitCode: 1,
      },
    ])

    const outcome = await conditionalRead(dir, 'k', ARGS, gh.run)

    expect(outcome).toEqual({
      kind: 'failed',
      stderr: 'gh: Not Found (HTTP 404)',
    })
    expect(readdirSync(dir)).toEqual([])
  })

  it('should hand back unread on a 304 with no stored body to serve', async () => {
    const gh = fakeGh([
      {
        stdout: response('304 Not Modified', '"abc"', ''),
        stderr: '',
        exitCode: 1,
      },
    ])

    expect(await conditionalRead(dir, 'k', ARGS, gh.run)).toEqual({
      kind: 'unread',
    })
  })

  it('should report a run that printed no status line as failed', async () => {
    const gh = fakeGh([
      { stdout: '', stderr: 'error connecting to api.github.com', exitCode: 1 },
    ])

    expect(await conditionalRead(dir, 'k', ARGS, gh.run)).toEqual({
      kind: 'failed',
      stderr: 'error connecting to api.github.com',
    })
  })
})

describe('readStored', () => {
  it('should never serve a torn entry', async () => {
    writeFileSync(join(dir, 'k.json'), '{"v":1,"etag":"\\"abc\\"","bo')

    expect(await readStored(dir, 'k')).toBeUndefined()
  })

  it('should never serve an entry another entry version wrote', async () => {
    writeFileSync(join(dir, 'k.json'), '{"etag":"\\"abc\\"","body":"[]"}')

    expect(await readStored(dir, 'k')).toBeUndefined()
  })

  it('should leave one readable entry after two concurrent writers', async () => {
    const a = { etag: '"a"', body: 'a'.repeat(200_000) }
    const b = { etag: '"b"', body: 'b'.repeat(200_000) }

    await Promise.all([writeStored(dir, 'k', a), writeStored(dir, 'k', b)])

    expect([a, b]).toContainEqual(await readStored(dir, 'k'))
    expect(readdirSync(dir)).toEqual(['k.json'])
  })
})

describe('pruneStored', () => {
  it('should remove only entries older than the age', async () => {
    await writeStored(dir, 'old', { etag: '"o"', body: '' })
    await writeStored(dir, 'new', { etag: '"n"', body: '' })
    const now = Date.now()
    const tenDaysAgo = (now - 10 * 24 * 60 * 60 * 1000) / 1000
    utimesSync(join(dir, 'old.json'), tenDaysAgo, tenDaysAgo)

    await pruneStored(dir, now)

    expect(readdirSync(dir)).toEqual(['new.json'])
  })
})

describe('storableRead', () => {
  it('should take a plain GET with its headers', () => {
    expect(
      storableRead(['api', '-H', 'Accept: application/vnd.github.diff', 'x/y']),
    ).toEqual({ path: 'x/y', headers: ['Accept: application/vnd.github.diff'] })
  })

  it.each([
    [['api', '-X', 'PUT', 'repos/o/r/pulls/1/merge']],
    [['api', 'repos/o/r/issues/1/comments', '-f', 'body=hi']],
    [['api', 'repos/o/r/issues/1/comments', '--input', '-']],
    [['api', '--paginate', 'repos/o/r/pulls/1/files']],
    [['api', 'repos/o/r/pulls/1', '--jq', '.head.sha']],
    [['api', 'rate_limit']],
    [['pr', 'view', '1']],
  ])('should refuse %j', (args) => {
    expect(storableRead(args)).toBeUndefined()
  })
})

describe('storeKey', () => {
  it('should separate the same path read in two repositories', () => {
    const read = { host: '', path: 'repos/{owner}/{repo}/pulls/1', headers: [] }

    expect(storeKey({ ...read, repo: 'a/x' })).not.toBe(
      storeKey({ ...read, repo: 'b/x' }),
    )
  })

  it('should separate a diff read from the JSON read of one path', () => {
    const read = { host: '', repo: 'a/x', path: 'repos/a/x/pulls/1' }

    expect(storeKey({ ...read, headers: [] })).not.toBe(
      storeKey({ ...read, headers: ['Accept: application/vnd.github.diff'] }),
    )
  })
})

describe('parseIncluded', () => {
  it('should read the status, etag, quota, and body', () => {
    expect(parseIncluded(response('200 OK', 'W/"e"', '{"a":1}'))).toEqual({
      status: 200,
      etag: 'W/"e"',
      body: '{"a":1}',
      remaining: 812,
      limit: 5000,
    })
  })

  it('should refuse output that opens on no status line', () => {
    expect(parseIncluded('{"a":1}')).toBeUndefined()
  })
})

describe('etagStoreDir', () => {
  it('should sit under XDG_CACHE_HOME when set', () => {
    expect(etagStoreDir({ XDG_CACHE_HOME: '/c', HOME: '/h' })).toBe(
      '/c/canon/gh-etags',
    )
  })

  it('should fall back to the home cache folder', () => {
    expect(etagStoreDir({ HOME: '/h' })).toBe('/h/.cache/canon/gh-etags')
  })
})
