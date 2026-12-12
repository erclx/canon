import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { available, bandLuma, html, probe } from '@/take/fixtures/film-suite'
import { readTakePlan } from '@/take/plan'
import { takeWindow } from '@/take/film'

/**
 * Films a beat of a window canon launches and attaches to, rather than a
 * browser it drives itself. Playwright's own Chromium, run headless through a
 * wrapper script, stands in for an Electron binary, since the attach speaks
 * the same Chromium protocol and Electron would add a large download.
 */

const BOARD = readFileSync(
  new URL('./fixtures/canvas-board.html', import.meta.url),
  'utf8',
)

const PLAN = readFileSync(
  new URL('./fixtures/canvas-board.json', import.meta.url),
  'utf8',
)

const BROWSER = chromium.executablePath()

describe.skipIf(!available() || !existsSync(BROWSER))(
  'a take of a desktop window',
  () => {
    let server: { url: string; stop: () => void }
    let dir: string
    let app: string
    let pidFile: string

    beforeAll(() => {
      const served = Bun.serve({ port: 0, fetch: () => html(BOARD) })
      server = {
        url: `http://127.0.0.1:${served.port}/board`,
        stop: () => served.stop(true),
      }
      dir = mkdtempSync(join(tmpdir(), 'canon-take-window-e2e-'))
      pidFile = join(dir, 'pid')
      // exec keeps the pid, so the file names the process canon must end.
      app = join(dir, 'app.sh')
      writeFileSync(
        app,
        `#!/bin/sh\necho $$ > '${pidFile}'\nexec '${BROWSER}' --headless=new "$@" '${server.url}'\n`,
      )
      chmodSync(app, 0o755)
    })

    afterAll(() => {
      server.stop()
      rmSync(dir, { recursive: true, force: true })
    })

    it('should film a beat naming no route by screencast and end the app after it', async () => {
      const read = readTakePlan(PLAN, 'screencast')
      if (read.kind !== 'read') throw new Error(read.detail)

      const result = await takeWindow({
        binary: app,
        plan: read.plan,
        out: join(dir, 'takes'),
      })

      expect(result).not.toHaveProperty('message')
      expect(result).toMatchObject({
        status: 'filmed',
        beats: [{ requested: 'screencast', route: 'screencast' }],
      })
      if (result.status !== 'filmed' || !result.beats[0]) return
      const [beat] = result.beats
      expect(existsSync(join(result.out, beat.log))).toBe(true)
      expect(probe(join(result.out, beat.clip))).toMatchObject({
        width: 1920,
        height: 1080,
      })
      // Green only once the press reached the window and the overlay closed.
      const [margin = 0] = bandLuma(join(result.out, beat.still), '8:8:780:360')
      expect(margin).toBeGreaterThan(90)
      expect(margin).toBeLessThan(140)
      expect(
        JSON.parse(readFileSync(join(result.out, 'take.json'), 'utf8')),
      ).toMatchObject({ window: app })
      expect(isAlive(Number(readFileSync(pidFile, 'utf8')))).toBe(false)
    }, 180_000)
  },
)

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
