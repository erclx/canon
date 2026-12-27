import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import {
  SANDBOXED,
  enterKeyboardModality,
  isBrowserMissing,
  isSandboxBlocked,
  isServerUnreachable,
  launchSandboxFix,
} from '@/browser/engine'
import type { Reading } from '@/inventory/group'
import {
  readNamedValues,
  readPropertyGaps,
  type PropertyGaps,
} from '@/inventory/properties'
import type { Subject } from '@/inventory/subjects'

/**
 * Walks a running application, or board frame files, and reads one property off
 * every element a subject names. `src/commands/inventory.ts` reaches it through a
 * dynamic import so no other command resolves the engine, and it ships to targets.
 */

/**
 * One page the walk opens, by the label the listing prints for it. A route
 * walk labels a target by its route, and a frame walk by the frame's path.
 */
export interface WalkTarget {
  readonly label: string
  readonly url: string
  readonly width?: number
}

/**
 * The reader and the query arrive apart, since the toolkit ships the reader and
 * the project declares which elements it runs over. `frames` reads each target
 * light then dark, since a board frame carries both themes in one file.
 */
export interface WalkOptions {
  readonly targets: readonly WalkTarget[]
  readonly subject: Subject
  readonly query: string
  readonly frames: boolean
  /** Custom properties to compute on each frame, for a record holding no value itself. */
  readonly named?: readonly string[]
}

/** A target that answered, and the elements read off it. */
export interface TargetReading {
  readonly label: string
  readonly location: string
  readonly elements: number
  readonly width: number
}

/** The window every target opens at, unless a frame names the width it was drawn at. */
const WINDOW = { width: 1280, height: 720 } as const

export type WalkRefusal =
  | 'browser-missing'
  | 'sandbox-blocked'
  | 'server-unreachable'
  | 'frames-missing'
  | 'walk-failed'

export type WalkResult =
  | ({
      readonly status: 'read'
      readonly readings: readonly Reading[]
      readonly targets: readonly TargetReading[]
      /** What `named` computed to across every frame and theme, each once. */
      readonly computed: readonly string[]
      readonly durationMs: number
    } & PropertyGaps)
  | {
      readonly status: 'failed'
      readonly reason: WalkRefusal
      readonly message: string
      /** The command that clears a `sandbox-blocked` refusal, when one does. */
      readonly fix?: string
    }

function failed(reason: WalkRefusal, error: unknown): WalkResult {
  return {
    status: 'failed',
    reason,
    message: error instanceof Error ? error.message : String(error),
  }
}

/** The location a frame's dark read is listed under. */
function darkLabel(label: string): string {
  return `${label} (dark)`
}

export async function walk(options: WalkOptions): Promise<WalkResult> {
  const started = Date.now()

  let browser: Browser
  try {
    browser = await chromium.launch(SANDBOXED)
  } catch (error) {
    if (isBrowserMissing(error)) return failed('browser-missing', error)
    if (isSandboxBlocked(error)) {
      const fix = launchSandboxFix()
      return { ...failed('sandbox-blocked', error), ...(fix ? { fix } : {}) }
    }
    return failed('walk-failed', error)
  }

  const readings: Reading[] = []
  const targets: TargetReading[] = []
  const undefinedNames = new Set<string>()
  const unreadable = new Set<string>()
  const computed = new Set<string>()

  const readInto = async (
    page: Page,
    { label, width = WINDOW.width }: WalkTarget,
    location: string = label,
  ): Promise<void> => {
    const rows = await page.evaluate(options.subject.read, {
      query: options.query,
      subject: options.subject.name,
    })
    for (const row of rows) readings.push({ location, ...row })
    targets.push({ label, location, elements: rows.length, width })
    if (!options.frames) return
    const gaps = await page.evaluate(readPropertyGaps)
    for (const name of gaps.undefined) undefinedNames.add(name)
    for (const sheet of gaps.unreadable) unreadable.add(sheet)
    if (!options.named) return
    const values = await page.evaluate(readNamedValues, {
      subject: options.subject.name,
      named: options.named,
    })
    for (const value of values) computed.add(value)
  }

  try {
    const page = await browser.newPage({ viewport: WINDOW })

    for (const target of options.targets) {
      if (!options.frames) {
        await page.goto(target.url, { waitUntil: 'domcontentloaded' })
        await enterKeyboardModality(page)
        await readInto(page, target)
        continue
      }

      // A frame's stylesheets and fonts change what computes, so the read waits for load.
      await page.emulateMedia({ colorScheme: 'light' })
      await page.setViewportSize({
        ...WINDOW,
        width: target.width ?? WINDOW.width,
      })
      const answer = await page.goto(target.url, { waitUntil: 'load' })
      // A missing frame answers with a page of its own, which would read as a clean one.
      if (answer && answer.status() >= 400) {
        return failed(
          'frames-missing',
          `${target.url} answered ${answer.status()}`,
        )
      }
      await readInto(page, target)

      // The dark read sets both `data-theme` and the media query and finishes each color transition.
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark')
        for (const animation of document.getAnimations()) {
          if (animation instanceof CSSTransition) animation.finish()
        }
      })
      await readInto(page, target, darkLabel(target.label))
    }
  } catch (error) {
    return failed(
      isServerUnreachable(error) ? 'server-unreachable' : 'walk-failed',
      error,
    )
  } finally {
    // Dropped, since a failing close would replace the caller's refusal with one about teardown.
    await browser.close().catch(() => undefined)
  }

  return {
    status: 'read',
    readings,
    targets,
    undefined: [...undefinedNames].sort(),
    unreadable: [...unreadable].sort(),
    computed: [...computed],
    durationMs: Date.now() - started,
  }
}
