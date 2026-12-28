import { chromium } from 'playwright-core'
import type { Browser, Page, Response } from 'playwright-core'
import {
  SANDBOXED,
  isBrowserMissing,
  isSandboxBlocked,
  isServerUnreachable,
  launchSandboxFix,
} from '@/browser/engine'
import { AxeEngineMissing, probeAxe } from '@/driver/probes/axe'
import { probeDetails } from '@/driver/probes/details'
import {
  probeDiagramGeometry,
  probeDiagramStrokes,
} from '@/driver/probes/diagram'
import { probeFocus } from '@/driver/probes/focus'
import { probeLayout } from '@/driver/probes/layout'
import { describeViewport, sweepWidths } from '@/driver/probes/viewport'
import type { Sweep, Viewport } from '@/driver/probes/viewport'
import { runStep, stepProbes } from '@/driver/steps'
import type {
  ColorScheme,
  DriverPlan,
  Finding,
  PlacedFinding,
  ProbeName,
} from '@/driver/steps'

/**
 * Walks a page through a caller's interaction sequence and measures each state it
 * reaches, since a render cannot see a defect that exists only after a menu opens.
 * `src/commands/driver.ts` reaches it through a dynamic import so no other command resolves the engine at startup.
 */

/** Each probe keyed by the name a caller writes in the run. */
const PROBES: Record<ProbeName, (page: Page) => Promise<Finding[]>> = {
  focus: probeFocus,
  details: probeDetails,
  'diagram-geometry': probeDiagramGeometry,
  'diagram-strokes': probeDiagramStrokes,
  axe: probeAxe,
  layout: probeLayout,
}

/** The longest a resized page's animations are waited for at each width of a sweep. */
const RESIZE_CAP_MS = 250

/**
 * Runs `axe` after every other probe a step names, whatever order the run
 * wrote, so every probe sharing its step reads the page before the engine's
 * script has ever loaded into it.
 */
function inRunOrder(names: readonly ProbeName[]): ProbeName[] {
  return [
    ...names.filter((name) => name !== 'axe'),
    ...names.filter((name) => name === 'axe'),
  ]
}

export interface DriveOptions {
  readonly url: string
  readonly plan: DriverPlan
  /**
   * A browser binary in place of the engine's own, which a test points at a
   * fake to prove a refusal no real launch on its machine would raise.
   */
  readonly executablePath?: string
}

/** One step measured at one viewport, so a sweep reads as passes rather than a total. */
export interface PassReading {
  readonly viewport: string
  /** Set only when the run sweeps color schemes, like `background`. */
  readonly colorScheme?: ColorScheme
  /**
   * The first painted background up from the body, read after the step. Two
   * schemes reading the same value mean the page never answered the media
   * query, so the second pass rendered the first theme again.
   */
  readonly background?: string
  readonly step: string
  readonly probes: number
  readonly findings: number
  /** How many widths a range was read at, unset for a viewport of one width. */
  readonly widths?: number
}

export type DriverRefusal =
  | 'browser-missing'
  | 'sandbox-blocked'
  | 'axe-missing'
  | 'server-unreachable'
  | 'wrong-status'
  | 'drive-failed'

export type DriverResult =
  | {
      readonly status: 'driven'
      readonly findings: readonly PlacedFinding[]
      readonly passes: readonly PassReading[]
      readonly durationMs: number
    }
  | {
      readonly status: 'failed'
      readonly reason: DriverRefusal
      readonly message: string
      /** The command that clears a `sandbox-blocked` refusal, when one does. */
      readonly fix?: string
      /** What the arrival page answered, set only on `wrong-status`. */
      readonly httpStatus?: number
    }

/** Raised on arrival, so a sweep stops at its first pass and reports none of it. */
class WrongStatus extends Error {
  constructor(
    readonly httpStatus: number,
    message: string,
  ) {
    super(message)
  }
}

function failed(reason: DriverRefusal, error: unknown): DriverResult {
  return {
    status: 'failed',
    reason,
    message: error instanceof Error ? error.message : String(error),
  }
}

export async function drive(options: DriveOptions): Promise<DriverResult> {
  const started = Date.now()

  let browser: Browser
  try {
    browser = await chromium.launch({
      ...SANDBOXED,
      ...(options.executablePath
        ? { executablePath: options.executablePath }
        : {}),
    })
  } catch (error) {
    if (isBrowserMissing(error)) return failed('browser-missing', error)
    if (isSandboxBlocked(error)) {
      const fix = launchSandboxFix()
      return { ...failed('sandbox-blocked', error), ...(fix ? { fix } : {}) }
    }
    return failed('drive-failed', error)
  }

  const findings: PlacedFinding[] = []
  const passes: PassReading[] = []

  try {
    // Unset rather than light, so a run naming no scheme keeps its record.
    const schemes = options.plan.colorSchemes ?? [undefined]
    for (const colorScheme of schemes) {
      for (const viewport of options.plan.viewports) {
        const pass = await driveViewport(
          browser,
          options,
          viewport,
          colorScheme,
        )
        findings.push(...pass.findings)
        passes.push(...pass.passes)
      }
    }
  } catch (error) {
    if (error instanceof AxeEngineMissing) return failed('axe-missing', error)
    if (error instanceof WrongStatus) {
      return {
        status: 'failed',
        reason: 'wrong-status',
        message: error.message,
        httpStatus: error.httpStatus,
      }
    }
    return failed(
      isServerUnreachable(error) ? 'server-unreachable' : 'drive-failed',
      error,
    )
  } finally {
    // Dropped, since a failing close would replace the caller's refusal with one about teardown.
    await browser.close().catch(() => undefined)
  }

  return {
    status: 'driven',
    findings,
    passes,
    durationMs: Date.now() - started,
  }
}

/**
 * One pass at one viewport and scheme, in a fresh context rather than a resize
 * or a re-emulation of the last, since a step already run leaves the page in a
 * state the next pass would inherit instead of asking the same question again.
 * A range is the exception, one page resized through it, so each step runs once
 * at the first width and every later width inherits what it opened.
 */
async function driveViewport(
  browser: Browser,
  options: DriveOptions,
  viewport: Viewport | Sweep,
  colorScheme: ColorScheme | undefined,
): Promise<{ findings: PlacedFinding[]; passes: PassReading[] }> {
  const { height } = viewport
  const widths =
    'widths' in viewport ? sweepWidths(viewport.widths) : [viewport.width]
  const [first = 0] = widths
  const context = await browser.newContext({
    viewport: { width: first, height },
    // A measurement wants motion suppressed, since geometry read mid-transition is neither state.
    reducedMotion: 'reduce',
    ...(colorScheme ? { colorScheme } : {}),
  })

  const findings: PlacedFinding[] = []
  const passes: PassReading[] = []
  const where = describeViewport(viewport)
  const scheme = colorScheme ? { colorScheme } : {}

  try {
    const page = await context.newPage()
    const response = await page.goto(options.url, {
      waitUntil: 'domcontentloaded',
    })
    checkArrival(response, options.plan.expectStatus)

    for (const step of options.plan.steps) {
      if ('widths' in viewport) await resize(page, first, height)
      await runStep(page, step)

      const names = stepProbes(options.plan, step)
      const placed =
        'widths' in viewport
          ? await sweepProbes(page, names, widths, height)
          : (await runProbes(page, inRunOrder(names))).map((finding) => ({
              finding,
              viewport: where,
            }))
      for (const { finding, viewport: at } of placed) {
        findings.push({ ...finding, step: step.name, viewport: at, ...scheme })
      }

      passes.push({
        viewport: where,
        ...(colorScheme
          ? { colorScheme, background: await paintedBackground(page) }
          : {}),
        step: step.name,
        probes: names.length,
        findings: placed.length,
        ...('widths' in viewport ? { widths: widths.length } : {}),
      })
    }
  } finally {
    await context.close().catch(() => undefined)
  }

  return { findings, passes }
}

async function runProbes(
  page: Page,
  names: readonly ProbeName[],
): Promise<Finding[]> {
  const findings: Finding[] = []
  for (const name of names) findings.push(...(await PROBES[name](page)))
  return findings
}

/**
 * Reads every width without `axe`, then walks them again for it, so no probe
 * reads a page the engine's script has already loaded into.
 */
async function sweepProbes(
  page: Page,
  names: readonly ProbeName[],
  widths: readonly number[],
  height: number,
): Promise<{ finding: Finding; viewport: string }[]> {
  const walks = [
    names.filter((name) => name !== 'axe'),
    names.filter((name) => name === 'axe'),
  ].filter((walk) => walk.length > 0)

  const placed: { finding: Finding; viewport: string }[] = []
  for (const walk of walks) {
    const readings: WidthReading[] = []
    for (const width of widths) {
      await resize(page, width, height)
      readings.push({ width, findings: await runProbes(page, walk) })
    }
    for (const { from, to, finding } of foldFindings(readings)) {
      placed.push({
        finding,
        viewport: `${from === to ? from : `${from}-${to}`}x${height}`,
      })
    }
  }
  return placed
}

/**
 * Two frames let the page's own resize handlers run and paint, and the wait for
 * its animations is capped, since one that repeats never finishes. A page that
 * delays its resize handler longer than that is read before it settles.
 */
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.evaluate(async (cap) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    await frame()
    await frame()
    await Promise.race([
      Promise.allSettled(
        document.getAnimations().map((animation) => animation.finished),
      ),
      new Promise((done) => setTimeout(done, cap)),
    ])
  }, RESIZE_CAP_MS)
}

/** What the probes found at one width of a sweep. */
export interface WidthReading {
  readonly width: number
  readonly findings: readonly Finding[]
}

export interface FoldedFinding {
  readonly from: number
  readonly to: number
  readonly finding: Finding
}

/**
 * Folds a finding that holds across neighboring widths into one with its range.
 * Sizes change at every width, so findings match on their words alone, and the
 * fold keeps the first width's reading beside the last one's.
 */
export function foldFindings(
  readings: readonly WidthReading[],
): FoldedFinding[] {
  interface Run extends FoldedFinding {
    readonly last: string
  }
  const folded: Run[] = []
  let open = new Map<string, number>()

  for (const { width, findings } of readings) {
    const held = new Map<string, number>()
    for (const finding of findings) {
      const words = wordsOf(finding)
      let nth = 0
      while (held.has(`${words}\n${nth}`)) nth += 1
      const key = `${words}\n${nth}`

      const at = open.get(key)
      const run = at === undefined ? undefined : folded[at]
      if (at !== undefined && run) {
        folded[at] = { ...run, to: width, last: finding.measured }
        held.set(key, at)
      } else {
        held.set(key, folded.length)
        folded.push({ from: width, to: width, finding, last: finding.measured })
      }
    }
    open = held
  }

  return folded.map(({ from, to, finding, last }) => ({
    from,
    to,
    finding:
      finding.measured === last
        ? finding
        : {
            ...finding,
            measured: `${finding.measured} at ${from}, ${last} at ${to}`,
          },
  }))
}

/** What names a finding from one width to the next, with the sizes in its detail left out. */
function wordsOf(finding: Finding): string {
  const { probe, selector, detail, rule, outcome } = finding
  return [probe, selector, detail.replace(/\d+/g, '#'), rule, outcome].join(
    '\n',
  )
}

/**
 * Refuses a page that did not load, since an error page measures as clean. An
 * address such as `about:blank` answers with no response, which is not a failure.
 */
function checkArrival(
  response: Response | null,
  expected: number | undefined,
): void {
  if (!response) return

  const status = response.status()
  if (expected === undefined ? status < 400 : status === expected) return

  const wanted =
    expected === undefined ? '' : `, and the run expects ${expected}`
  throw new WrongStatus(status, `${response.url()} answered ${status}${wanted}`)
}

/**
 * The background a reader sees, walking up from the body because a page often
 * paints its theme on the root and leaves the body transparent.
 */
async function paintedBackground(page: Page): Promise<string> {
  return page.evaluate(() => {
    const transparent = 'rgba(0, 0, 0, 0)'
    for (const element of [document.body, document.documentElement]) {
      if (!element) continue
      const color = getComputedStyle(element).backgroundColor
      if (color !== transparent) return color
    }
    return transparent
  })
}
