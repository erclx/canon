import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { SANDBOXED } from '@/browser/engine'
import { lastFrame, openFrameEncoder, probeFrames } from '@/take/encode'
import { frameStamp, slotFrames } from '@/take/frame-clock'
import { FULLSCREEN_SCRIPT } from '@/take/fullscreen'
import { FPS, type LogEvent, type Point, startOf } from '@/take/log'
import { NetworkTally, withHeld } from '@/take/network'
import {
  type PointerInput,
  type Stage,
  TargetRefused,
  performSteps,
  recordStrings,
} from '@/take/perform'
import type { Beat, Viewport } from '@/take/plan'
import { HOLD_MS, withinCap } from '@/take/stepper'

/**
 * Films a beat in real time through Playwright's screencast, for a page frame
 * stepping cannot drive. It films the window one to one, so it goes soft under a
 * zoom, and its frames land when the page paints rather than one per step.
 */

const FRAME_MS = 1000 / FPS

const SETTLE_MS = 2500

/** How long a refusal waits on the screenshot it shows. */
const STILL_CAP_MS = 2000

/**
 * How long a move waits on the page's next animation frame before it goes
 * anyway, since a page whose frames stall is the stepper's case and this route
 * must still film.
 */
const ALIGN_CAP_MS = 100

/** How long the calibration waits on the page to paint its move. */
const CALIBRATE_CAP_MS = 500

export interface ScreencastTake {
  readonly frames: number
  readonly events: readonly LogEvent[]
  /** What `events` were shifted by, absent when the page gave no frame to read. */
  readonly lag?: number
  /** The clip's closing frame as a JPEG. */
  readonly still: Buffer
  /** Every string the page showed at the clip's open or close. */
  readonly strings: readonly string[]
  /** What the beat's network list caught, absent when it names none. */
  readonly network?: NetworkTally
}

/** A page the screencast films, and how to let it go once filmed. */
export interface OpenedPage {
  readonly page: Page
  readonly close: () => Promise<void>
}

/**
 * Where a beat's page comes from, opened at the beat's window. `prepare`
 * installs the beat's page script and request routing, and a source runs it
 * before the page loads wherever it opens the page itself.
 */
export type PageSource = (
  prepare: (page: Page) => Promise<void>,
) => Promise<OpenedPage>

/** A fresh Chromium opening `url`, the source every web beat films. */
export function addressSource(
  url: string,
  beat: Beat,
  viewport: Viewport,
): PageSource {
  return async (prepare) => {
    const browser = await chromium.launch({
      ...SANDBOXED,
      ...(beat.scrollbars ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}),
    })
    try {
      const page = await browser.newPage({ viewport })
      await prepare(page)
      await page.goto(url, { waitUntil: 'load' })
      return { page, close: () => browser.close() }
    } catch (error) {
      await browser.close()
      throw error
    }
  }
}

export async function filmScreencast(request: {
  readonly source: PageSource
  readonly beat: Beat
  readonly clip: string
  /** The window the page opens at, which the clip films at one to one. */
  readonly viewport: Viewport
}): Promise<ScreencastTake> {
  const { viewport } = request
  const start = startOf(viewport)
  const network = request.beat.network
    ? new NetworkTally(request.beat.network)
    : undefined
  // Ahead of the open, so a folder that refuses leaves no browser holding the process open.
  const scratch = openSpool(request.clip)
  const opened = await request
    .source(async (page) => {
      await page.addInitScript({ content: FULLSCREEN_SCRIPT })
      // Every request is routed, since `network` does the matching, and a held route stays pending until close.
      if (network) {
        await page.route(
          () => true,
          (route) => {
            const action = network.actionFor(route.request().url())
            if (action === 'hold') return
            return action === 'abort' ? route.abort('failed') : route.continue()
          },
        )
      }
    })
    .catch((error: unknown) => {
      scratch.remove()
      throw network ? withHeld(error, network) : error
    })
  const { page } = opened
  // Best effort, so a closed or crashed page leaves the refusal standing without a still.
  const still = (): Promise<Buffer | undefined> =>
    page
      .screenshot({ type: 'jpeg', quality: 95, timeout: STILL_CAP_MS })
      .catch(() => undefined)
  try {
    await page.waitForTimeout(SETTLE_MS)

    const stageOn = (clock: () => number): Stage => ({
      viewport,
      now: clock,
      hold: (ms) => page.waitForTimeout(ms),
      align: () => nextFrame(page, ALIGN_CAP_MS).then(() => undefined),
      pointer: async (input) => {
        // A move waited on its frame already, so padding it would land the next one a frame late.
        if (input.type === 'move') return send(page.mouse, input)
        const sent = clock()
        await send(page.mouse, input)
        const spent = clock() - sent
        if (spent < FRAME_MS) await page.waitForTimeout(FRAME_MS - spent)
      },
      key: async (text) => {
        await page.keyboard.insertText(text)
        await page.waitForTimeout(FRAME_MS)
      },
      // Playwright's mouse reads the modifiers its keyboard holds, so a press is all a modified click needs.
      press: async (input) => {
        if (input.type === 'down') await page.keyboard.down(input.key)
        else await page.keyboard.up(input.key)
        await page.waitForTimeout(FRAME_MS)
      },
      evaluate: (expression) => page.evaluate(expression),
    })

    const live = stageOn(() => performance.now())
    await performSteps(live, request.beat.setup, { pointer: start })
    if (request.beat.setup.length > 0) await live.hold(1000)
    const lag = await calibrate(page, start)

    const shown = new Set<string>()
    await recordStrings(live, shown)
    const events: LogEvent[] = []
    const spool: SpooledFrame[] = []
    let spoolFailure: unknown
    await page.screencast.start({
      size: viewport,
      // The docs tie this to `path`, but 1.64.1 still reads it here, doubling the frames Chromium may hold unacknowledged.
      fps: FPS,
      // Spooled and synchronous, so Chromium's frame pacing waits on no encoder. A throw here goes unawaited.
      onFrame: ({ data, timestamp }) => {
        const stamp = frameStamp({
          presentedWall: timestamp,
          wallNow: Date.now(),
          monoNow: performance.now(),
        })
        const path = join(scratch.folder, `${spool.length}.jpg`)
        try {
          writeFileSync(path, data)
          spool.push({ path, stamp })
        } catch (error) {
          spoolFailure ??= error
        }
      },
    })
    const started = performance.now()
    const recording = stageOn(() => performance.now() - started)
    await recording.hold(HOLD_MS)
    await performSteps(recording, request.beat.steps, {
      pointer: start,
      log: events,
    })
    await recording.hold(HOLD_MS)
    const filmedMs = recording.now()
    await page.screencast.stop()
    if (spoolFailure !== undefined) throw spoolFailure
    await recordStrings(live, shown)

    await encodeSpool(spool, request.clip, started, filmedMs)
    const frames = await probeFrames(request.clip)
    const closing = await lastFrame(request.clip, frames)
    const kept = {
      frames,
      still: closing,
      strings: [...shown],
      ...(network ? { network } : {}),
    }
    if (lag === undefined) return { ...kept, events }
    return {
      ...kept,
      events: events.map((event) => shifted(event, lag)),
      lag: Number(lag.toFixed(1)),
    }
  } catch (error) {
    if (error instanceof TargetRefused) error.still = await still()
    throw error
  } finally {
    await opened.close()
    scratch.remove()
  }
}

type Page = import('playwright-core').Page
type Mouse = import('playwright-core').Mouse

interface SpooledFrame {
  readonly path: string
  /** When the frame was presented, on the monotonic clock. */
  readonly stamp: number
}

/**
 * Opens the folder holding one take's frames beside its clip, not in a temp
 * folder nothing sweeps, since a 34 s beat on a busy page spools about 650 MB. A
 * take killed outright leaves it where its owner looks, and the next take clears it.
 */
function openSpool(clip: string): { folder: string; remove: () => void } {
  const folder = join(dirname(clip), 'spool')
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const remove = (): void => {
    process.off('exit', remove)
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
    rmSync(folder, { recursive: true, force: true })
  }
  // A signal skips the exit event, so it removes the folder and re-raises itself with this handler gone.
  const interrupt = (signal: NodeJS.Signals): void => {
    remove()
    process.kill(process.pid, signal)
  }
  process.on('exit', remove)
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  return { folder, remove }
}

/**
 * Writes the clip from the spool, one frame per slot of the stage clock, so its
 * length is the take's rather than whatever the frames span. Refuses when no
 * frame arrived, since there is nothing true to show.
 */
async function encodeSpool(
  spool: readonly SpooledFrame[],
  clip: string,
  startMs: number,
  lengthMs: number,
): Promise<void> {
  const slots = slotFrames(
    spool.map((frame) => frame.stamp),
    { startMs, lengthMs, frameMs: FRAME_MS },
  )
  if (slots.length === 0) {
    throw new Error(
      `the screencast delivered no frame in ${(lengthMs / 1000).toFixed(2)} s of filming`,
    )
  }
  const encoder = openFrameEncoder(clip, FPS)
  try {
    let shown = -1
    let jpeg = Buffer.alloc(0)
    for (const index of slots) {
      const frame = spool[index]
      if (frame && index !== shown) {
        jpeg = readFileSync(frame.path)
        shown = index
      }
      await encoder.write(jpeg)
    }
    await encoder.close()
  } catch (error) {
    encoder.abort()
    throw error
  }
}

/**
 * The page time of its next animation frame, or undefined when none comes
 * within `capMs`, as on a hidden page, or the page closed first.
 */
function nextFrame(page: Page, capMs: number): Promise<number | undefined> {
  return withinCap(
    page
      .evaluate(
        () => new Promise<number>((done) => requestAnimationFrame(done)),
      )
      .catch(() => undefined),
    capMs,
  )
}

/** Where the calibration's armed listener hands back the frame it painted in. */
const PAINTED = '__canonTakePainted'

/**
 * How long a move takes to show in the clip, measured by an aligned move to the window's center and
 * the animation frame after its handler. The lag counts one page frame past the readings, which held
 * a dragged box within 7 px where a clip-rate assumption left 10 to 15. Undefined when no frame reads.
 */
async function calibrate(
  page: Page,
  start: Point,
): Promise<number | undefined> {
  await page.mouse.move(start.x - 1, start.y)
  const interval = await withinCap(
    page
      .evaluate(
        () =>
          new Promise<number>((done) =>
            requestAnimationFrame((first) =>
              requestAnimationFrame((second) => done(second - first)),
            ),
          ),
      )
      .catch(() => undefined),
    2 * ALIGN_CAP_MS,
  )
  await page.evaluate((key) => {
    const slot = window as unknown as Record<string, unknown>
    slot[key] = new Promise<number>((done) => {
      addEventListener('pointermove', () => requestAnimationFrame(done), {
        once: true,
        capture: true,
      })
    })
  }, PAINTED)
  const aligned = await nextFrame(page, ALIGN_CAP_MS)
  await page.mouse.move(start.x, start.y)
  const painted = await withinCap(
    page
      .evaluate((key) => {
        const slot = window as unknown as Record<string, unknown>
        const armed = slot[key] as Promise<number>
        delete slot[key]
        return armed
      }, PAINTED)
      .catch(() => undefined),
    CALIBRATE_CAP_MS,
  )
  if (interval === undefined || aligned === undefined) return undefined
  if (painted === undefined) return undefined
  return Math.max(0, painted - aligned) + interval
}

/** An event moved `lag` later on the clip, with every point it sent. */
function shifted(event: LogEvent, lag: number): LogEvent {
  if (event.kind === 'move' && event.points) {
    return {
      ...event,
      t: event.t + lag,
      points: event.points.map((point) => ({ ...point, t: point.t + lag })),
    }
  }
  return { ...event, t: event.t + lag }
}

async function send(mouse: Mouse, input: PointerInput): Promise<void> {
  switch (input.type) {
    case 'move':
      return mouse.move(input.x, input.y)
    case 'down':
      return mouse.down(pressOf(input))
    case 'up':
      return mouse.up(pressOf(input))
    case 'wheel':
      return mouse.wheel(0, input.dy)
  }
}

function pressOf(
  input: Extract<PointerInput, { readonly type: 'down' | 'up' }>,
): { clickCount: number; button?: 'right' } {
  return input.button
    ? { clickCount: input.clickCount, button: input.button }
    : { clickCount: input.clickCount }
}
