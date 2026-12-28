import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CHROMIUM_REVISION, browsersRoot } from '@/browser/agent-cli'
// Spawns `canon browser` through the CLI, so vitest selects this suite on a
// change to the command only through this import.
import '@/commands/browser'

const CLI = fileURLToPath(new URL('../cli.ts', import.meta.url))
const PAGE = '<!doctype html><title>pair page</title>'
const PAIRS = [1, 2, 3, 4]

const hasChromium = existsSync(
  `${browsersRoot(process.env, process.platform, homedir())}/chromium-${CHROMIUM_REVISION}`,
)

// Each test runs from an empty folder that is also its temp folder, so nothing
// an earlier call fetched is there to start from.
let scratch = ''

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cb-'))
})

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true })
})

interface Result {
  readonly code: number
  readonly out: string
  readonly err: string
}

async function browser(
  words: readonly string[],
  env: Readonly<Record<string, string>> = {},
): Promise<Result> {
  const child = Bun.spawn(['bun', CLI, 'browser', ...words], {
    cwd: scratch,
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1', TMPDIR: scratch, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, out: out.trim(), err: err.trim() }
}

describe('canon browser with nothing to fetch from', () => {
  it('should start the pinned tool', async () => {
    const result = await browser(['--version'], {
      BUN_CONFIG_REGISTRY: 'http://127.0.0.1:1',
      BUN_INSTALL_CACHE_DIR: join(scratch, 'cache'),
    })

    expect(result).toMatchObject({ code: 0, out: '0.1.22' })
  }, 60_000)
})

describe.skipIf(!hasChromium)('canon browser opened in pairs', () => {
  let server: { url: string; stop: () => void }
  const sessions = ['a', 'b'].map((side) => `-s=cb-${process.pid}-${side}`)

  beforeEach(() => {
    const served = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(PAGE, { headers: { 'content-type': 'text/html' } }),
    })
    server = {
      url: `http://127.0.0.1:${served.port}/`,
      stop: () => served.stop(true),
    }
  })

  afterEach(async () => {
    await Promise.all(sessions.map((session) => browser([session, 'close'])))
    server.stop()
  })

  it.each(PAIRS)(
    'should answer on both sides of pair %i',
    async () => {
      const opened = await Promise.all(
        sessions.map((session) => browser([session, 'open', server.url])),
      )
      const titles = await Promise.all(
        sessions.map((session) =>
          browser([session, '--raw', 'eval', 'document.title']),
        ),
      )

      expect(opened).toMatchObject([{ code: 0 }, { code: 0 }])
      expect(titles.map(({ out }) => out)).toEqual([
        '"pair page"',
        '"pair page"',
      ])
    },
    120_000,
  )
})
