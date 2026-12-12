import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  binaryProblem,
  isolatedEnv,
  openWindow,
  readDevToolsPort,
  windowArgs,
} from '@/take/window'

/**
 * Covers the launch a window take makes before any frame: the flags and the
 * isolated folders, the port the app writes, and the cleanup when the attach
 * fails. The fake binaries are shell scripts standing in for an app, so no
 * case needs Electron or a browser.
 */

const VIEWPORT = { width: 800, height: 600 }

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canon-take-window-test-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** Writes an executable script whose body runs after it records its pid. */
function fakeApp(body: string): { binary: string; pidFile: string } {
  const binary = join(dir, 'app.sh')
  const pidFile = join(dir, 'pid')
  writeFileSync(
    binary,
    [
      '#!/bin/sh',
      `echo $$ > '${pidFile}'`,
      'for arg in "$@"; do',
      '  case "$arg" in --user-data-dir=*) data="${arg#--user-data-dir=}" ;; esac',
      'done',
      body,
      '',
    ].join('\n'),
  )
  chmodSync(binary, 0o755)
  return { binary, pidFile }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('windowArgs', () => {
  it('should ask for a chosen debug port and the given user data folder', () => {
    const args = windowArgs('/tmp/ud')

    expect(args).toEqual(
      expect.arrayContaining([
        '--remote-debugging-port=0',
        '--user-data-dir=/tmp/ud',
      ]),
    )
  })

  it('should pass the three flags that keep a covered window painting', () => {
    const args = windowArgs('/tmp/ud')

    expect(args).toEqual(
      expect.arrayContaining([
        '--disable-features=CalculateNativeWinOcclusion',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
      ]),
    )
  })
})

describe('isolatedEnv', () => {
  it('should point every home and state folder under the root', () => {
    const env = isolatedEnv(dir, { HOME: '/home/someone', PATH: '/bin' })

    expect(env).toMatchObject({
      HOME: join(dir, 'home'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_CONFIG_HOME: join(dir, 'config'),
      APPDATA: join(dir, 'appdata'),
      LOCALAPPDATA: join(dir, 'localappdata'),
    })
  })

  it('should keep every other variable of the base', () => {
    const env = isolatedEnv(dir, { DISPLAY: ':0', PATH: '/bin' })

    expect(env).toMatchObject({ DISPLAY: ':0', PATH: '/bin' })
  })

  it('should create each folder, since an app may write its home at once', () => {
    isolatedEnv(dir, {})

    expect(readdirSync(dir).sort()).toEqual([
      'appdata',
      'config',
      'home',
      'localappdata',
      'state',
    ])
  })
})

describe('readDevToolsPort', () => {
  it('should read the port off the first line', () => {
    expect(readDevToolsPort('39217\n/devtools/browser/4a1b\n')).toBe(39217)
  })

  it('should read nothing from a file the app has not finished writing', () => {
    expect(readDevToolsPort('')).toBeUndefined()
  })

  it('should read nothing from a first line that is not a port', () => {
    expect(readDevToolsPort('/devtools/browser/4a1b\n')).toBeUndefined()
  })
})

describe('binaryProblem', () => {
  it('should pass an executable file', () => {
    const { binary } = fakeApp('exit 0')

    expect(binaryProblem(binary)).toBeUndefined()
  })

  it('should name a path holding nothing', () => {
    expect(binaryProblem(join(dir, 'absent'))).toMatch(/nothing at/)
  })

  it('should name a file that is not executable', () => {
    const plain = join(dir, 'plain')
    writeFileSync(plain, '')
    chmodSync(plain, 0o644)

    expect(binaryProblem(plain)).toMatch(/not executable/)
  })

  it('should send a macOS bundle to the executable inside it', () => {
    const bundle = join(dir, 'Board.app')
    mkdirSync(bundle)

    expect(binaryProblem(bundle)).toMatch(/Contents\/MacOS/)
  })
})

describe('openWindow', () => {
  it('should end the app and remove its folder when the attach is refused', async () => {
    // Port 9 is discard, which nothing on a test machine listens on.
    const { binary, pidFile } = fakeApp(
      'mkdir -p "$data" && printf "9\\n/devtools/browser/x\\n" > "$data/DevToolsActivePort"\nexec sleep 60',
    )
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({ binary, viewport: VIEWPORT, parent })

    await expect(opening).rejects.toThrow(binary)
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(isAlive(pid)).toBe(false)
    expect(readdirSync(parent)).toEqual([])
  })

  it('should refuse an app that writes no port within its wait, naming the binary', async () => {
    const { binary, pidFile } = fakeApp('exec sleep 60')
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({
      binary,
      viewport: VIEWPORT,
      parent,
      waitMs: 300,
    })

    await expect(opening).rejects.toThrow(/wrote no debug port/)
    expect(isAlive(Number(readFileSync(pidFile, 'utf8')))).toBe(false)
    expect(readdirSync(parent)).toEqual([])
  })

  it('should refuse an app that exits before writing its port, with its code', async () => {
    const { binary } = fakeApp('exit 3')
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({ binary, viewport: VIEWPORT, parent })

    await expect(opening).rejects.toThrow(/exited with code 3/)
    expect(readdirSync(parent)).toEqual([])
  })
})
