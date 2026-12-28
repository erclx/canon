import { execFileSync } from 'node:child_process'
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
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  everyTouchedPath,
  forgetGhReads,
  gh,
  isNotFound,
  listComments,
  listPullFiles,
  listReviews,
  parsePullNumber,
  pullRefusalMessage,
  waitSleep,
} from '@/commands/pr/pull'
import { commentRowOf } from '@/pr/rest'

describe('everyTouchedPath', () => {
  it('should name a renamed file under both paths beside added and removed ones', () => {
    const touched = everyTouchedPath({
      present: new Map([
        ['src/new.ts', true],
        ['src/edited.ts', false],
      ]),
      removed: ['src/gone.ts'],
      renamedFrom: new Map([['src/new.ts', 'src/old.ts']]),
    })

    expect(touched.toSorted()).toEqual([
      'src/edited.ts',
      'src/gone.ts',
      'src/new.ts',
      'src/old.ts',
    ])
  })
})

describe('parsePullNumber', () => {
  it.each(['3348]', '33x8', '0', '007', '-1', '#12', '', ' 12', '1.5'])(
    'should refuse %j as bad-input',
    (input) => {
      expect(parsePullNumber(input)).toEqual({
        kind: 'refused',
        reason: 'bad-input',
        number: input,
      })
    },
  )

  it('should accept a positive integer', () => {
    expect(parsePullNumber('3348')).toEqual({ kind: 'found', number: '3348' })
  })
})

describe('isNotFound', () => {
  it('should read the 404 gh prints on stderr', () => {
    expect(isNotFound('gh: Not Found (HTTP 404)')).toBe(true)
  })

  it('should not read another status as not found', () => {
    expect(isNotFound('gh: API rate limit exceeded (HTTP 403)')).toBe(false)
    expect(isNotFound('')).toBe(false)
  })
})

describe('pullRefusalMessage', () => {
  it('should name the number a no-pull refusal carries', () => {
    expect(
      pullRefusalMessage({ reason: 'no-pull', number: '999999' }),
    ).toContain('#999999')
  })

  it('should quote the malformed number a bad-input refusal carries', () => {
    expect(
      pullRefusalMessage({ reason: 'bad-input', number: '3348]' }),
    ).toContain('3348]')
  })

  it('should keep the shared message for every other reason', () => {
    expect(pullRefusalMessage({ reason: 'gh-failed' })).toBe(
      'gh could not answer for this branch. Name the pull request number instead.',
    )
  })
})

describe('gh', () => {
  const saved = { ...process.env }
  let root: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-gh-'))
    const bin = join(root, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
    log = join(root, 'calls')
    process.env.PATH = [bin, saved.PATH].join(delimiter)
    process.env.XDG_CACHE_HOME = join(root, 'cache')
    process.env.FAKE_GH_LOG = log
    process.env.FAKE_GH_BODY = '{"state":"open"}'
    delete process.env.CANON_GH_ETAGS
  })

  afterEach(() => {
    process.env = { ...saved }
    rmSync(root, { recursive: true, force: true })
  })

  const calls = () => readFileSync(log, 'utf8').trim().split('\n')

  it('should call gh once for an identical GET read twice in one process', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/1'])
    await gh(root, ['api', 'repos/o/r/pulls/1'])

    expect(calls()).toHaveLength(1)
  })

  it('should call gh again for an identical GET after a wait sleeps', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/4'])
    await waitSleep(0)
    await gh(root, ['api', 'repos/o/r/pulls/4'])

    expect(calls()).toHaveLength(2)
  })

  it('should never reuse the answer to a write', async () => {
    const write = ['api', '-X', 'POST', 'repos/o/r/issues/2/comments']

    await gh(root, [...write, '-f', 'body=hi'])
    await gh(root, [...write, '-f', 'body=hi'])

    expect(calls()).toHaveLength(2)
  })

  it('should read a 304 exit as the stored body rather than a failure', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/3'])
    await gh(root, ['api', '-X', 'POST', 'repos/o/r/issues/3/comments'])

    const body = await gh(root, ['api', 'repos/o/r/pulls/3'])

    expect(calls()[2]).toContain('If-None-Match: "e1"')
    expect(body).toBe('{"state":"open"}')
  })
})

describe('paged reads', () => {
  const saved = { ...process.env }
  let root: string
  let pages: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-gh-pages-'))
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
    process.env.PATH = [bin, saved.PATH].join(delimiter)
    process.env.XDG_CACHE_HOME = join(root, 'cache')
    process.env.GH_REPO = 'o/r'
    process.env.FAKE_GH_LOG = log
    process.env.FAKE_GH_PAGES = pages
    delete process.env.CANON_GH_ETAGS
    forgetGhReads()
  })

  afterEach(() => {
    forgetGhReads()
    process.env = { ...saved }
    rmSync(root, { recursive: true, force: true })
  })

  const review = (id: number) => ({
    id,
    body: `review ${id}`,
    commit_id: 'abc',
    submitted_at: '2026-12-10T00:00:00Z',
    state: 'COMMENTED',
    user: { login: 'someone' },
  })
  const reviews = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => review(from + i))
  const writePage = (page: number, rows: unknown) =>
    writeFileSync(join(pages, `page-${page}.json`), JSON.stringify(rows))
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
  const callsSince = (start: number) => calls().slice(start)

  it('should send If-None-Match on every page and serve the stored pages on a 304', async () => {
    writePage(1, reviews(1, 100))
    writePage(2, reviews(101, 1))
    const first = await listReviews(root, '7')
    forgetGhReads()
    const start = calls().length

    const second = await listReviews(root, '7')

    expect(callsSince(start)).toHaveLength(2)
    expect(
      callsSince(start).every((call) => call.includes('If-None-Match')),
    ).toBe(true)
    expect(second).toEqual(first)
    expect(second.kind === 'read' && second.rows).toHaveLength(101)
  })

  it('should replace only the changed page and match a fresh read', async () => {
    writePage(1, reviews(1, 100))
    writePage(2, reviews(101, 1))
    await listReviews(root, '7')
    writePage(2, reviews(101, 2))
    forgetGhReads()

    const stored = await listReviews(root, '7')
    process.env.CANON_GH_ETAGS = 'off'
    forgetGhReads()
    const fresh = await listReviews(root, '7')

    expect(stored).toEqual(fresh)
    expect(stored.kind === 'read' && stored.rows).toHaveLength(102)
  })

  it('should read the changed page under its new etag on the next walk', async () => {
    writePage(1, reviews(1, 100))
    writePage(2, reviews(101, 1))
    await listReviews(root, '7')
    writePage(2, reviews(101, 2))
    forgetGhReads()
    await listReviews(root, '7')
    forgetGhReads()
    const start = calls().length

    const third = await listReviews(root, '7')

    expect(callsSince(start)).toHaveLength(2)
    expect(
      callsSince(start).every((call) => call.includes('If-None-Match')),
    ).toBe(true)
    expect(third.kind === 'read' && third.rows).toHaveLength(102)
  })

  it('should read one empty page and stop when a list fills its last page', async () => {
    writePage(1, reviews(1, 100))

    const read = await listReviews(root, '7')

    expect(calls()).toHaveLength(2)
    expect(read.kind === 'read' && read.rows).toHaveLength(100)
  })

  it('should refuse rather than return a short list when a later page fails', async () => {
    writePage(1, reviews(1, 100))
    writeFileSync(join(pages, 'page-2.fail'), '')

    const read = await listReviews(root, '7')

    expect(read).toEqual({ kind: 'refused', reason: 'gh-failed' })
  })

  it('should refuse a page that is not an array as unparsed', async () => {
    writePage(1, { message: 'Not an array' })

    const read = await listReviews(root, '7')

    expect(read).toEqual({ kind: 'refused', reason: 'unparsed' })
  })

  it('should read the changed files across pages, tagging adds, removals, and renames', async () => {
    const modified = Array.from({ length: 100 }, (_, i) => ({
      status: 'modified',
      filename: `src/m${i}.ts`,
    }))
    writePage(1, modified)
    writePage(2, [
      { status: 'added', filename: 'src/new.ts' },
      { status: 'removed', filename: 'src/old.ts' },
      {
        status: 'renamed',
        filename: 'src/moved.ts',
        previous_filename: 'src/was.ts',
      },
    ])

    const files = await listPullFiles(root, 7)

    expect(files?.present.size).toBe(102)
    expect(files?.present.get('src/m0.ts')).toBe(false)
    expect(files?.present.get('src/new.ts')).toBe(true)
    expect(files?.present.get('src/moved.ts')).toBe(true)
    expect(files?.removed).toEqual(['src/old.ts'])
    expect([...(files?.renamedFrom ?? [])]).toEqual([
      ['src/moved.ts', 'src/was.ts'],
    ])
  })

  it('should return undefined rather than a short set when a files page fails', async () => {
    writePage(
      1,
      Array.from({ length: 100 }, (_, i) => ({
        status: 'added',
        filename: `a${i}`,
      })),
    )
    writeFileSync(join(pages, 'page-2.fail'), '')

    const files = await listPullFiles(root, 7)

    expect(files).toBeUndefined()
  })

  describe('parity with the gh jq filters', () => {
    const jqRows = (filter: string, page: unknown) =>
      execFileSync('jq', ['-r', filter], { input: JSON.stringify(page) })
        .toString()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))

    it('should return the review rows the old filter returned', async () => {
      const page = [review(1), { id: 2, state: 'APPROVED' }]
      writePage(1, page)

      const read = await listReviews(root, '7')

      expect(read).toEqual({
        kind: 'read',
        rows: jqRows(
          '.[] | {id, body, commit_id, submitted_at, state} | @json',
          page,
        ),
      })
    })

    it('should return the comment rows the old filter returned', async () => {
      const page = [
        { html_url: 'https://x/1', body: 'one', user: {} },
        { body: 'no url' },
        { html_url: 'https://x/3', body: null },
      ]
      writePage(1, page)

      const rows = await listComments(root, '7')

      expect(rows).toEqual(
        jqRows('.[] | {html_url, body} | @json', page).map(commentRowOf),
      )
    })
  })
})
