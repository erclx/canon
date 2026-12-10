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

describe('canon pr list', () => {
  let root: string
  let pages: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-pr-list-'))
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

  const pull = (number: number) => ({
    number,
    title: `title ${number}`,
    head: { ref: `feat/branch-${number}`, sha: 'abc' },
    user: { login: 'someone' },
  })
  const writePage = (page: number, rows: unknown) =>
    writeFileSync(join(pages, `page-${page}.json`), JSON.stringify(rows))
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)

  async function runList(env: Record<string, string> = {}) {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'list', '--json', '--root', root],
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
          ...env,
        },
        extendEnv: false,
      },
    )
    return {
      exit: result.exitCode,
      record: JSON.parse(String(result.stdout).trim().split('\n').at(-1) ?? ''),
    }
  }

  it('should report every open pull request across pages sorted by number', async () => {
    writePage(
      1,
      Array.from({ length: 100 }, (_, i) => pull(200 - i)),
    )
    writePage(2, [pull(3)])

    const { exit, record } = await runList()

    expect(exit).toBe(0)
    expect(record.pulls).toHaveLength(101)
    expect(record.pulls[0]).toEqual({
      number: 3,
      headRef: 'feat/branch-3',
      title: 'title 3',
    })
    expect(record.pulls.at(-1).number).toBe(200)
    expect(calls()[0]).toContain('pulls?state=open&per_page=100&page=1')
  })

  it('should answer a second call over unchanged pages from the store on a 304', async () => {
    writePage(1, [pull(7), pull(9)])
    const first = await runList()
    const start = calls().length

    const second = await runList()

    const since = calls().slice(start)
    expect(since).toHaveLength(1)
    expect(since[0]).toContain('If-None-Match')
    expect(second.record.pulls).toEqual(first.record.pulls)
  })

  it('should read uncached with the store switched off', async () => {
    writePage(1, [pull(7)])
    await runList({ CANON_GH_ETAGS: 'off' })

    const second = await runList({ CANON_GH_ETAGS: 'off' })

    expect(calls().some((call) => call.includes('If-None-Match'))).toBe(false)
    expect(second.record.pulls).toEqual([
      { number: 7, headRef: 'feat/branch-7', title: 'title 7' },
    ])
  })

  it('should refuse rather than return a short list when a page fails', async () => {
    writePage(
      1,
      Array.from({ length: 100 }, (_, i) => pull(i + 1)),
    )
    writeFileSync(join(pages, 'page-2.fail'), '')

    const { exit, record } = await runList()

    expect(exit).toBe(1)
    expect(record.reason).toBe('gh-failed')
    expect(record.pulls).toBeUndefined()
  })

  it('should refuse a page that is not an array as unparsed', async () => {
    writePage(1, { message: 'Not an array' })

    const { exit, record } = await runList()

    expect(exit).toBe(1)
    expect(record.reason).toBe('unparsed')
  })
})
