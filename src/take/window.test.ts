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
 * Covers the launch a window take makes before any frame, against a shell
 * fixture standing in for the app, so no case needs Electron or a browser.
 */

const VIEWPORT = { width: 800, height: 600 }

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canon-take-window-test-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const APP = new URL('./fixtures/window-app.sh', import.meta.url).pathname

/** The fixture app acting as `mode` names, with the file its pid lands in. */
function fakeApp(mode: 'refused-port' | 'silent' | 'exit'): {
  env: NodeJS.ProcessEnv
  pidFile: string
} {
  const pidFile = join(dir, 'pid')
  return {
    env: { ...process.env, PID_FILE: pidFile, WINDOW_APP_MODE: mode },
    pidFile,
  }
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
    expect(binaryProblem(APP)).toBeUndefined()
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
    const { env, pidFile } = fakeApp('refused-port')
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({ binary: APP, viewport: VIEWPORT, env, parent })

    await expect(opening).rejects.toThrow(/refused the debug connection/)
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(isAlive(pid)).toBe(false)
    expect(readdirSync(parent)).toEqual([])
  })

  it('should refuse an app that writes no port within its wait, naming the binary', async () => {
    const { env, pidFile } = fakeApp('silent')
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({
      binary: APP,
      viewport: VIEWPORT,
      env,
      parent,
      waitMs: 300,
    })

    await expect(opening).rejects.toThrow(/wrote no debug port/)
    expect(isAlive(Number(readFileSync(pidFile, 'utf8')))).toBe(false)
    expect(readdirSync(parent)).toEqual([])
  })

  it('should refuse an app that exits before writing its port, with its code', async () => {
    const { env } = fakeApp('exit')
    const parent = join(dir, 'scratch')
    mkdirSync(parent)

    const opening = openWindow({ binary: APP, viewport: VIEWPORT, env, parent })

    await expect(opening).rejects.toThrow(/exited with code 3/)
    expect(readdirSync(parent)).toEqual([])
  })
})
