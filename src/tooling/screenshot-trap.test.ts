import { type SpawnSyncReturns, spawn, spawnSync } from 'node:child_process'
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
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SCRIPT = join(
  import.meta.dirname,
  '../../tooling/web/configs/scripts/screenshot.sh',
)

let fixture: string
let bin: string
let readyMarker: string
let previewPort: string

/** Asks the kernel for a free port, so no case shares one with another run. */
const freePort = (): Promise<string> =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(String(port)))
    })
  })

const stubBin = (name: string, body: string): void => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, {
    mode: 0o755,
  })
}

const copyStub = (name: string, fixture: string): void => {
  copyFileSync(
    new URL(`./fixtures/${fixture}`, import.meta.url),
    join(bin, name),
  )
  chmodSync(join(bin, name), 0o755)
}

beforeEach(async () => {
  previewPort = await freePort()
  fixture = mkdtempSync(join(tmpdir(), 'screenshot-trap-'))
  bin = join(fixture, 'bin')
  mkdirSync(bin, { recursive: true })
  readyMarker = join(fixture, 'ready')

  // curl never touches a network, and reports the preview reachable once the detached grandchild writes its marker.
  stubBin('curl', `test -f "${readyMarker}" && exit 0\nexit 1`)
})

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true })
})

// Reproduces astro preview forking a detached grandchild and returning: the stubbed `bun run preview`
// backgrounds a subshell that writes the readiness marker and exits, so $! is gone when the EXIT trap runs.
const runScript = (captureExitCode: number): SpawnSyncReturns<string> => {
  copyStub('bun', 'bun-forking-preview.sh')

  return spawnSync('bash', [SCRIPT], {
    cwd: fixture,
    encoding: 'utf8',
    env: {
      ...process.env,
      FAKE_CAPTURE_EXIT: String(captureExitCode),
      PATH: `${bin}:${process.env.PATH}`,
      PREVIEW_PORT: previewPort,
      READY_MARKER: readyMarker,
    },
    timeout: 10_000,
  })
}

const isRunning = (pid: string): boolean => {
  const { stdout } = spawnSync('ps', ['-o', 'stat=', '-p', pid], {
    encoding: 'utf8',
  })
  // A zombie has ended and only waits for its parent to read it.
  return stdout.trim() !== '' && !stdout.trim().startsWith('Z')
}

describe('screenshot.sh EXIT trap', () => {
  it('should exit 0 on a successful capture when the preview pid has already exited by trap time', () => {
    const result = runScript(0)

    expect(result.status).toBe(0)
  })

  it('should still exit non-zero on a genuinely failing capture', () => {
    const result = runScript(1)

    expect(result.status).not.toBe(0)
  })

  it('should leave the port unbound when a detached grandchild outlives the tracked pid', () => {
    if (spawnSync('lsof', ['-v']).error) {
      throw new Error(
        'lsof is required to verify this test and was not found on PATH',
      )
    }

    const port = previewPort
    const listener = join(fixture, 'listener.js')
    writeFileSync(
      listener,
      "require('net').createServer((c) => c.end()).listen(process.env.PREVIEW_PORT, () => require('fs').writeFileSync(process.env.READY_MARKER, ''))",
    )
    copyStub('bun', 'bun-detached-preview.sh')

    const result = spawnSync('bash', [SCRIPT], {
      cwd: fixture,
      encoding: 'utf8',
      env: {
        ...process.env,
        FAKE_LISTENER: listener,
        PATH: `${bin}:${process.env.PATH}`,
        PREVIEW_PORT: port,
        READY_MARKER: readyMarker,
      },
      timeout: 10_000,
    })

    const portPidList = (): string[] =>
      (
        spawnSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8' })
          .stdout ?? ''
      )
        .trim()
        .split('\n')
        .filter(Boolean)

    try {
      expect(result.status).toBe(0)
      expect(portPidList()).toEqual([])
    } finally {
      // A regression in the trap would leave this bound, so a failed assertion must not leak the listener.
      for (const pid of portPidList()) {
        spawnSync('kill', [pid])
      }
    }
  })

  it('should end the capture and every further server when the run is interrupted', async () => {
    copyStub('bun', 'bun-serving-capture.sh')
    const started = join(fixture, 'started')
    const run = spawn('bash', [SCRIPT], {
      cwd: fixture,
      stdio: 'ignore',
      env: {
        ...process.env,
        EXTRA_PORT: await freePort(),
        PATH: `${bin}:${process.env.PATH}`,
        PREVIEW_PORT: previewPort,
        READY_MARKER: readyMarker,
        STARTED_MARKER: started,
      },
    })
    const closed = new Promise((resolve) => run.once('close', resolve))
    await vi.waitUntil(() => existsSync(started), { timeout: 10_000 })
    const [harness, extra, dir] = readFileSync(started, 'utf8')
      .trim()
      .split(' ')

    run.kill('SIGTERM')
    await closed

    expect(isRunning(harness)).toBe(false)
    expect(isRunning(extra)).toBe(false)
    expect(existsSync(dir)).toBe(false)
  }, 20_000)
})
