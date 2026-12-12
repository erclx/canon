import { spawn } from 'node:child_process'
import {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { FULLSCREEN_SCRIPT } from '@/take/fullscreen'
import type { Viewport } from '@/take/plan'
import type { PageSource } from '@/take/screencast'

/**
 * Launches a desktop app built on Chromium, such as an Electron build, with a
 * debug port and fresh, isolated user data, and attaches to its first window.
 * Each beat launches its own copy, so a beat never meets what the last one
 * left, and the operator's own state for the app is never read or written.
 *
 * The app-drive skill states the same launch in prose in its window
 * reference, so a change to the flags or the isolated folders lands in both.
 */

/** Keep a covered or unfocused window painting, which a screencast needs. */
export const OCCLUSION_FLAGS = [
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
] as const

/** Each folder an app reads its home or state from on Linux, macOS, or Windows, with the name it takes under the launch's root. */
const ISOLATED_FOLDERS = {
  HOME: 'home',
  XDG_STATE_HOME: 'state',
  XDG_CONFIG_HOME: 'config',
  APPDATA: 'appdata',
  LOCALAPPDATA: 'localappdata',
} as const

/** How long an app may take to write its port and open a window. */
const WAIT_MS = 30_000

/** How long an app may take to exit on a polite stop before it is killed. */
const STOP_MS = 5000

const POLL_MS = 50

export function windowArgs(userData: string): string[] {
  return [
    '--remote-debugging-port=0',
    `--user-data-dir=${userData}`,
    ...OCCLUSION_FLAGS,
  ]
}

/**
 * The base environment with every home and state folder moved under `root`,
 * each created, since an app may write its home before anything else.
 */
export function isolatedEnv(
  root: string,
  base: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base }
  for (const [name, folder] of Object.entries(ISOLATED_FOLDERS)) {
    const path = join(root, folder)
    mkdirSync(path, { recursive: true })
    env[name] = path
  }
  return env
}

/**
 * The port on the first line of `DevToolsActivePort`, or undefined while the
 * app has not finished writing it.
 */
export function readDevToolsPort(text: string): number | undefined {
  const first = text.split('\n')[0]?.trim() ?? ''
  if (!/^\d+$/.test(first)) return undefined
  const port = Number(first)
  return port > 0 && port < 65536 ? port : undefined
}

/** Why `path` cannot be launched, or undefined when it can. */
export function binaryProblem(path: string): string | undefined {
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(path)
  } catch {
    return `nothing at ${path}`
  }
  if (stat.isDirectory()) {
    return path.endsWith('.app')
      ? `${path} is a macOS bundle, so name the executable inside it under Contents/MacOS`
      : `${path} is a folder, not an executable`
  }
  try {
    accessSync(path, constants.X_OK)
  } catch {
    return `${path} is not executable`
  }
  return undefined
}

/** A window that failed to open, naming the binary. */
export class WindowFailed extends Error {
  constructor(binary: string, reason: string) {
    super(`${binary} ${reason}`)
  }
}

export interface OpenedWindow {
  readonly page: Page
  /** Ends the app, waiting on its exit, and removes its folder. */
  readonly close: () => Promise<void>
}

export interface WindowRequest {
  readonly binary: string
  /** The size the window's page is set to before filming. */
  readonly viewport: Viewport
  /** The environment the isolated folders are laid over, the process's by default. */
  readonly env?: NodeJS.ProcessEnv
  /** Where the launch's folder is made, the system temp folder by default. */
  readonly parent?: string
  readonly waitMs?: number
}

/**
 * Launches the app and attaches to its first window at `viewport`. Any
 * failure before the window is handed back ends the app and removes its
 * folder, so a refused beat leaves nothing running for the next to meet.
 */
export async function openWindow(
  request: WindowRequest,
): Promise<OpenedWindow> {
  const { binary } = request
  const waitMs = request.waitMs ?? WAIT_MS
  const deadline = Date.now() + waitMs
  const root = mkdtempSync(
    join(request.parent ?? tmpdir(), 'canon-take-window-'),
  )
  const userData = join(root, 'user-data')
  const app = launch(
    binary,
    windowArgs(userData),
    isolatedEnv(root, request.env ?? process.env),
  )
  let browser: Browser | undefined
  const close = async (): Promise<void> => {
    await browser?.close().catch(() => undefined)
    await app.stop()
    rmSync(root, { recursive: true, force: true })
  }

  try {
    const portFile = join(userData, 'DevToolsActivePort')
    const port = await until(
      binary,
      deadline,
      waitMs,
      app,
      { done: 'wrote its debug port', missing: 'wrote no debug port' },
      () => readDevToolsPort(readOrEmpty(portFile)),
    )
    // Imported here, so the pure helpers above load without the engine.
    const { chromium } = await import('playwright-core')
    browser = await chromium
      .connectOverCDP(`http://127.0.0.1:${port}`, {
        timeout: Math.max(1, deadline - Date.now()),
      })
      .catch((error: unknown) => {
        throw new WindowFailed(
          binary,
          `refused the debug connection on port ${port}: ${messageOf(error)}`,
        )
      })
    const attached = browser
    const page = await until(
      binary,
      deadline,
      waitMs,
      app,
      { done: 'opened a window', missing: 'opened no window' },
      () => attached.contexts()[0]?.pages()[0],
    )
    await page.waitForLoadState('load', {
      timeout: Math.max(1, deadline - Date.now()),
    })
    await page.setViewportSize(request.viewport)
    return { page, close }
  } catch (error) {
    await close()
    throw error instanceof WindowFailed
      ? error
      : new WindowFailed(binary, `failed to open: ${messageOf(error)}`)
  }
}

/**
 * A fresh launch of the app as the page a screencast beat films. The page
 * loaded before the attach, so the fullscreen script the beat's prepare
 * installs reaches only a later load and is run on this one here.
 */
export function windowSource(
  binary: string,
  viewport: Viewport,
  env?: NodeJS.ProcessEnv,
): PageSource {
  return async (prepare) => {
    const opened = await openWindow({
      binary,
      viewport,
      ...(env ? { env } : {}),
    })
    try {
      await prepare(opened.page)
      await opened.page.evaluate(FULLSCREEN_SCRIPT)
      return opened
    } catch (error) {
      await opened.close()
      throw error
    }
  }
}

interface LaunchedApp {
  /** Why the app is no longer running, once it is not. */
  readonly ended: () => string | undefined
  readonly stop: () => Promise<void>
}

/**
 * Starts the app in its own process group, so a stop reaches every helper
 * process it spawned. The group is killed outright if canon exits first.
 */
function launch(
  binary: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): LaunchedApp {
  const grouped = process.platform !== 'win32'
  const child = spawn(binary, args, { env, stdio: 'ignore', detached: grouped })
  let ended: string | undefined
  const exited = new Promise<void>((done) => {
    child.once('exit', (code, signal) => {
      ended = signal ? `was killed by ${signal}` : `exited with code ${code}`
      done()
    })
    child.once('error', (error) => {
      ended = `failed to start: ${error.message}`
      done()
    })
  })
  // Signals the whole group even after the app exits, since a helper it spawned can outlive it.
  const signalAll = (signal: NodeJS.Signals): void => {
    try {
      if (grouped && child.pid !== undefined) process.kill(-child.pid, signal)
      else child.kill(signal)
    } catch {
      // Nothing is left to signal.
    }
  }
  // The app sits outside the terminal's group, so an interrupt to canon reaches it only through here.
  const killNow = (): void => signalAll('SIGKILL')
  const interrupt = (signal: NodeJS.Signals): void => {
    release()
    killNow()
    process.kill(process.pid, signal)
  }
  const release = (): void => {
    process.off('exit', killNow)
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
  process.on('exit', killNow)
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)

  return {
    ended: () => ended,
    stop: async () => {
      release()
      if (ended === undefined) signalAll('SIGTERM')
      const timer = waitFor(STOP_MS)
      await Promise.race([exited, timer.promise])
      timer.cancel()
      signalAll('SIGKILL')
      await exited
    },
  }
}

/** What a poll waits on, as it reads once done and once missed. */
interface Awaited {
  readonly done: string
  readonly missing: string
}

/**
 * Polls `read` until it answers, refusing once the app ends or the deadline
 * passes, so an app that never opens a window refuses rather than hangs.
 */
async function until<T>(
  binary: string,
  deadline: number,
  waitMs: number,
  app: LaunchedApp,
  awaited: Awaited,
  read: () => T | undefined,
): Promise<T> {
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    const ended = app.ended()
    if (ended !== undefined) {
      throw new WindowFailed(binary, `${ended} before it ${awaited.done}`)
    }
    if (Date.now() >= deadline) {
      throw new WindowFailed(
        binary,
        `${awaited.missing} within ${(waitMs / 1000).toFixed(1)} s`,
      )
    }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
}

function waitFor(ms: number): {
  readonly promise: Promise<void>
  readonly cancel: () => void
} {
  let timer: ReturnType<typeof setTimeout> | undefined
  const promise = new Promise<void>((done) => {
    timer = setTimeout(done, ms)
  })
  return { promise, cancel: () => clearTimeout(timer) }
}

function readOrEmpty(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
