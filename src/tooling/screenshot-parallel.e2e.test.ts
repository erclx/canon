import { spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PROJECT_ROOT } from '@/roots/project'

/**
 * Runs the web stack's whole `bun run screenshot` path on an app that saves a file on every visit, by one worker and
 * by four. It skips without a browser binary, so a green pipeline is not evidence.
 */

const CONFIGS = join(PROJECT_ROOT, 'tooling/web/configs')
const FIXTURES = join(import.meta.dirname, 'fixtures')
const TIMEOUT_MS = 120_000

async function browserAvailable(): Promise<boolean> {
  try {
    const { chromium } = await import('playwright-core')
    const browser = await chromium.launch()
    await browser.close()
    return true
  } catch {
    return false
  }
}

const hasBrowser = await browserAvailable()

const NAMES = Array.from({ length: 12 }, (_, index) => `visit-${index}`)

/** One frame per visit, and one more case whose setup ends the process it runs in when `DYING` is set. */
const CASES_SOURCE = `const only1280 = ['320', '390', '768', '1536']
export const EVIDENCE_ROOT = 'evidence'
export const CASES = ${JSON.stringify(NAMES)}.map((name) => ({
  section: name, theme: 'light', route: '/' + name, excludeViewports: only1280,
}))
if (process.env.DYING) {
  CASES.splice(3, 0, {
    section: 'dying', theme: 'light', route: '/dying', excludeViewports: only1280,
    setup: async () => process.exit(3),
  })
}
`

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })

interface Shot {
  readonly code: number | null
  readonly output: string
  /** Each frame's bytes by its section. */
  readonly frames: Readonly<Record<string, string>>
  /** The ports the visits reached, one per server. */
  readonly ports: ReadonlySet<string>
}

let fixture: string

async function shoot(env: Record<string, string>): Promise<Shot> {
  const log = join(fixture, 'visits.log')
  rmSync(log, { force: true })
  rmSync(join(fixture, 'screenshots'), { force: true, recursive: true })
  const child = spawn('bash', ['scripts/screenshot.sh'], {
    cwd: fixture,
    env: {
      ...process.env,
      PREVIEW_PORT: String(await freePort()),
      SCREENSHOT_SLOTS_DIR: join(fixture, 'slots'),
      VISIT_LOG: log,
      ...env,
    },
  })
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })

  const out = join(fixture, 'screenshots', 'localhost')
  const sections = existsSync(out) ? readdirSync(out).sort() : []
  return {
    code,
    output,
    frames: Object.fromEntries(
      sections.map((section) => [
        section,
        readFileSync(join(out, section, '1280--light.png'), 'base64'),
      ]),
    ),
    ports: new Set(readFileSync(log, 'utf8').trim().split('\n')),
  }
}

describe.skipIf(!hasBrowser)('screenshot.sh over several workers', () => {
  let one: Shot
  let four: Shot

  beforeAll(async () => {
    fixture = mkdtempSync(join(tmpdir(), 'screenshot-parallel-'))
    cpSync(CONFIGS, fixture, { recursive: true })
    for (const file of ['saving-server.ts', 'saving-page.html']) {
      cpSync(join(FIXTURES, file), join(fixture, file))
    }
    symlinkSync(
      join(PROJECT_ROOT, 'node_modules'),
      join(fixture, 'node_modules'),
    )
    mkdirSync(join(fixture, 'e2e/capture'), { recursive: true })
    writeFileSync(join(fixture, 'e2e/capture/cases.ts'), CASES_SOURCE)
    mkdirSync(join(fixture, 'canon/config'), { recursive: true })
    writeFileSync(
      join(fixture, 'canon/config/app.toml'),
      '[preview]\nwrites = ["data"]\nenv = "SAVING_ROOT"\n',
    )
    writeFileSync(
      join(fixture, 'package.json'),
      '{"scripts":{"build":"true","preview":"bun saving-server.ts"}}',
    )
    one = await shoot({ SCREENSHOT_WORKERS: '1' })
    four = await shoot({ SCREENSHOT_WORKERS: '4' })
  }, TIMEOUT_MS)

  afterAll(() => {
    rmSync(fixture, { force: true, recursive: true })
  })

  it('should take a frame per case with one worker on one server', () => {
    expect(one.code, one.output).toBe(0)
    expect(Object.keys(one.frames)).toEqual([...NAMES].sort())
    expect(one.ports.size).toBe(1)
  })

  it('should give the same pictures from several servers', () => {
    expect(four.code, four.output).toBe(0)
    expect(four.ports.size).toBeGreaterThan(1)
    expect(four.frames).toEqual(one.frames)
  })

  it(
    'should fail the case a worker died on and take the rest',
    async () => {
      const shot = await shoot({ SCREENSHOT_WORKERS: '2', DYING: '1' })

      expect(shot.code).toBe(1)
      expect(shot.output).toContain('dying/1280--light: its worker exited')
      expect(shot.frames).toEqual(one.frames)
    },
    TIMEOUT_MS,
  )
})
