import type { Page } from 'playwright-core'
import {
  type ViewportSpec,
  type ViewportRefusal,
  resolveViewports,
} from '@/driver/probes/viewport'

/**
 * The interaction vocabulary a caller writes a run in, and the runner that
 * performs one step of it. It carries no pointer travel or caption, since a
 * measurement wants the page in the next state as directly as possible.
 */

/** How long a transition is given to finish before anything measures the result. */
const SETTLE_MS = 250

/**
 * The probes a step can ask for, a fixed catalog rather than the pluggable
 * subject system `@/inventory/subjects` carries, since each lesson behind them
 * was a probe running at the wrong moment or trusting the wrong signal.
 */
export const PROBE_NAMES = [
  'focus',
  'details',
  'diagram-geometry',
  'diagram-strokes',
  'axe',
  'layout',
] as const

export type ProbeName = (typeof PROBE_NAMES)[number]

/**
 * What a run that names no list measures. `axe` is left out because it loads a
 * third-party script into the page under test, and `layout` because uneven
 * spacing is sometimes meant, so a run opts into either by name.
 */
export const DEFAULT_PROBES: readonly ProbeName[] = PROBE_NAMES.filter(
  (name) => name !== 'axe' && name !== 'layout',
)

/**
 * One thing a probe measured and judged wrong. The orchestrator fills in the step
 * and viewport, since a probe does not know which pass it is on. A `measured`
 * row carries what a reader needs to check the judgment without rerunning.
 */
export interface Finding {
  readonly probe: ProbeName
  readonly selector: string
  readonly detail: string
  readonly measured: string
  /** The engine rule that raised it, set by a probe that delegates to one. */
  readonly rule?: string
  /** Whether the engine judged the element or declined to decide. */
  readonly outcome?: 'violation' | 'incomplete'
  /**
   * True when the finding is one a review holds open on. The probe sets it and
   * still never gates, since a gate belongs to the reader, not to this command.
   */
  readonly gate?: boolean
}

/** A finding once the run has said where it happened. */
export interface PlacedFinding extends Finding {
  readonly step: string
  readonly viewport: string
  /** Set only when the run sweeps color schemes, so a run naming none reads as before. */
  readonly colorScheme?: ColorScheme
}

/** The schemes a run can emulate through `prefers-color-scheme`. */
export const COLOR_SCHEMES = ['light', 'dark'] as const

export type ColorScheme = (typeof COLOR_SCHEMES)[number]

interface StepCommon {
  /** What the step did, carried onto every finding it produced. */
  readonly name: string
  /** Overrides the run-level list for this step alone. */
  readonly probes?: readonly ProbeName[]
}

export type DriverStep = StepCommon &
  (
    | { readonly kind: 'click'; readonly target: string }
    | { readonly kind: 'scroll'; readonly target: string }
    | { readonly kind: 'fill'; readonly target: string; readonly text: string }
    | { readonly kind: 'tab'; readonly count: number }
    | { readonly kind: 'wait'; readonly ms: number }
  )

export interface DriverPlan {
  /** Runs after every step that names no list of its own. */
  readonly probes: readonly ProbeName[]
  readonly viewports: readonly {
    readonly width: number
    readonly height: number
  }[]
  readonly steps: readonly DriverStep[]
  /**
   * Absent when the run names no `colorScheme`, which renders the page's
   * default theme alone, the way every run did before the field existed.
   */
  readonly colorSchemes?: readonly ColorScheme[]
  /**
   * The one status the arrival page may answer with. Absent when the run names
   * none, which measures any answer below 400.
   */
  readonly expectStatus?: number
}

export type PlanRefusal =
  | 'unreadable-plan'
  | 'no-steps'
  | 'no-probes'
  | 'unknown-probe'
  | 'bad-step'
  | ViewportRefusal

export type PlanRead =
  | { readonly kind: 'read'; readonly plan: DriverPlan }
  | {
      readonly kind: 'refused'
      readonly reason: PlanRefusal
      readonly detail: string
    }

function refused(reason: PlanRefusal, detail: string): PlanRead {
  return { kind: 'refused', reason, detail }
}

/**
 * Reads a run out of a JSON document, a file rather than a project-root config
 * key and JSON rather than TOML, since an interaction sequence is a script
 * written for one question and not state a project holds.
 */
export function readDriverPlan(source: string): PlanRead {
  let document: unknown
  try {
    document = JSON.parse(source)
  } catch (error) {
    return refused(
      'unreadable-plan',
      error instanceof Error ? error.message : String(error),
    )
  }

  if (typeof document !== 'object' || document === null) {
    return refused('unreadable-plan', 'the document is not an object')
  }

  const record = document as Record<string, unknown>

  const viewports = resolveViewports(
    record.viewport as ViewportSpec | undefined,
  )
  if (viewports.kind === 'refused') {
    return refused(viewports.reason, viewports.detail)
  }

  const colorSchemes = readColorSchemes(record.colorScheme)
  if (typeof colorSchemes === 'string') {
    return refused('unreadable-plan', colorSchemes)
  }

  const { expectStatus } = record
  if (expectStatus !== undefined && !isHttpStatus(expectStatus)) {
    return refused(
      'unreadable-plan',
      `expectStatus is ${JSON.stringify(expectStatus)}, and it takes a whole number from 100 to 599`,
    )
  }

  const probes = readProbeList(record.probes)
  if (typeof probes === 'string') return refused('unknown-probe', probes)
  if (probes.length === 0) {
    return refused(
      'no-probes',
      'probes names no probe, so every step would run and measure nothing',
    )
  }

  if (!Array.isArray(record.steps) || record.steps.length === 0) {
    return refused('no-steps', 'steps carries no entry, so nothing is driven')
  }

  const steps: DriverStep[] = []
  for (const [index, entry] of record.steps.entries()) {
    const step = readStep(entry, index)
    if (typeof step === 'string') return refused('bad-step', step)
    if (step.probes) {
      const named = readProbeList(step.probes)
      if (typeof named === 'string') return refused('unknown-probe', named)
      // Refused like the run-level list, since an empty list measures nothing and reads as a pass.
      if (named.length === 0) {
        return refused(
          'no-probes',
          `${step.name} names an empty probe list, so the step would run and measure nothing`,
        )
      }
    }
    steps.push(step)
  }

  return {
    kind: 'read',
    plan: {
      probes,
      viewports: viewports.viewports,
      steps,
      ...(colorSchemes ? { colorSchemes } : {}),
      ...(expectStatus === undefined ? {} : { expectStatus }),
    },
  }
}

/**
 * Returns the schemes to sweep, undefined for a run naming none, or the
 * message naming what failed. A repeated scheme is refused rather than
 * collapsed, since it reads as a run that meant to name the other one.
 */
function readColorSchemes(value: unknown): ColorScheme[] | undefined | string {
  if (value === undefined) return undefined
  const entries = typeof value === 'string' ? [value] : value
  if (!Array.isArray(entries) || entries.length === 0) {
    return `colorScheme is ${JSON.stringify(value)}, and it takes light, dark, or a list of both`
  }

  const schemes: ColorScheme[] = []
  for (const entry of entries) {
    if (!isColorScheme(entry)) {
      return `colorScheme names ${String(entry)}, which is not ${COLOR_SCHEMES.join(' or ')}`
    }
    if (schemes.includes(entry)) {
      return `colorScheme names ${entry} twice`
    }
    schemes.push(entry)
  }
  return schemes
}

function isColorScheme(value: unknown): value is ColorScheme {
  return (
    typeof value === 'string' && COLOR_SCHEMES.includes(value as ColorScheme)
  )
}

function isHttpStatus(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 100 &&
    value <= 599
  )
}

/** Returns the parsed list, or the message naming what failed. */
function readProbeList(value: unknown): ProbeName[] | string {
  if (value === undefined) return [...DEFAULT_PROBES]
  if (!Array.isArray(value)) return 'probes is not a list'

  const names: ProbeName[] = []
  for (const entry of value) {
    if (!isProbeName(entry)) {
      return `no probe named ${String(entry)}. This build ships: ${PROBE_NAMES.join(', ')}.`
    }
    names.push(entry)
  }
  return names
}

function isProbeName(value: unknown): value is ProbeName {
  return typeof value === 'string' && PROBE_NAMES.includes(value as ProbeName)
}

/** Returns the parsed step, or the message naming what failed. */
function readStep(entry: unknown, index: number): DriverStep | string {
  const at = `step ${index + 1}`
  if (typeof entry !== 'object' || entry === null)
    return `${at} is not an object`

  const step = entry as Record<string, unknown>
  const name = typeof step.name === 'string' ? step.name : undefined
  if (!name) return `${at} carries no name, and a finding is attributed by it`

  const probes = step.probes as readonly ProbeName[] | undefined
  const common = { name, ...(probes ? { probes } : {}) }
  const target = typeof step.target === 'string' ? step.target : undefined

  switch (step.kind) {
    case 'click':
      if (!target) return `${at} is a click with no target`
      return { ...common, kind: 'click', target }
    case 'scroll':
      if (!target) return `${at} is a scroll with no target`
      return { ...common, kind: 'scroll', target }
    case 'fill':
      if (!target) return `${at} is a fill with no target`
      if (typeof step.text !== 'string') return `${at} is a fill with no text`
      return { ...common, kind: 'fill', target, text: step.text }
    case 'tab':
      return {
        ...common,
        kind: 'tab',
        count: typeof step.count === 'number' ? step.count : 1,
      }
    case 'wait':
      if (typeof step.ms !== 'number') return `${at} is a wait with no ms`
      return { ...common, kind: 'wait', ms: step.ms }
    default:
      return `${at} names kind ${String(step.kind)}, which is not click, scroll, fill, tab, or wait`
  }
}

/** The probes this step asks for, which is the run's list unless it names one. */
export function stepProbes(
  plan: DriverPlan,
  step: DriverStep,
): readonly ProbeName[] {
  return step.probes ?? plan.probes
}

/**
 * Performs one step and lets whatever it started settle. The settle is the
 * step's rather than each probe's, because a transition runs once and every
 * probe after it would otherwise pay for the same wait again.
 */
export async function runStep(page: Page, step: DriverStep): Promise<void> {
  switch (step.kind) {
    case 'click':
      await page.locator(step.target).first().click()
      break
    case 'scroll':
      await page.locator(step.target).first().scrollIntoViewIfNeeded()
      break
    case 'fill':
      await page.locator(step.target).first().fill(step.text)
      break
    case 'tab':
      for (let press = 0; press < step.count; press += 1) {
        await page.keyboard.press('Tab')
      }
      break
    case 'wait':
      await page.waitForTimeout(step.ms)
      return
  }

  await page.waitForTimeout(SETTLE_MS)
}
