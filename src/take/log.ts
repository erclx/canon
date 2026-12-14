import type { Modifier } from '@/take/keys'
import {
  DEFAULT_VIEWPORT,
  ROUTES,
  type Route,
  type Viewport,
} from '@/take/plan'

/**
 * The take's log and the pointer path, in CSS pixels and clip milliseconds. The
 * path lives here, not in a route, since the route moving the pointer and the
 * edit redrawing it from this log must agree on one curve.
 */

export const LOG_VERSION = 1

export const FPS = 60

/**
 * The page a take films when no size is asked for, in CSS pixels. A beat can
 * film a smaller one, so a module reads the beat's size rather than this.
 */
export const VIEWPORT = DEFAULT_VIEWPORT

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A position the page was sent, at the clip time it was sent. */
export interface SentPoint extends Point {
  readonly t: number
}

export type LogEvent =
  | {
      readonly t: number
      readonly kind: 'move'
      readonly from: Point
      readonly to: Point
      readonly ms: number
      /**
       * Every position sent, which a reader holds until the next, since the page
       * paints only its last one. Absent in an older or harness log.
       */
      readonly points?: readonly SentPoint[]
      /** How long the camera holds aimed at `to` once the glide ends. */
      readonly hold?: number
    }
  | {
      readonly t: number
      readonly kind: 'click'
      readonly at: Point
      /** The box pressed, absent for a press the plan aimed at a point. */
      readonly box?: Box
      /** The keys held through the press, absent when none is. */
      readonly modifiers?: readonly Modifier[]
      /** 2 for a double click, absent for a single one. */
      readonly count?: number
      /** The right button for a context menu, absent for the left one. */
      readonly button?: 'right'
    }
  | {
      readonly t: number
      readonly kind: 'drag'
      /** Where the button went down and where it came up. */
      readonly from: Point
      readonly to: Point
      /** The box pressed and the drop box, each absent on a point end. */
      readonly box?: Box
      readonly drop?: Box
      readonly modifiers?: readonly Modifier[]
      /**
       * From press to release. The travel between is logged as `move` events,
       * which the cursor is read off.
       */
      readonly ms: number
    }
  | {
      readonly t: number
      readonly kind: 'key'
      /** The combination as the plan wrote it, such as `Control+K`. */
      readonly keys: string
      readonly ms: number
      /**
       * The box focus moved to, absent when the press left focus on `body` or
       * on the element that held it, so the camera aims only at a new focus.
       */
      readonly focus?: Box
    }
  | {
      readonly t: number
      readonly kind: 'type'
      readonly at: Point
      readonly box: Box
      readonly chars: number
      /** From the first key to the last, so the camera holds for the burst. */
      readonly ms: number
    }
  | {
      readonly t: number
      readonly kind: 'scroll'
      readonly at: Point
      readonly dx: number
      readonly dy: number
      readonly ms: number
    }

export interface TakeLog {
  readonly version: typeof LOG_VERSION
  readonly viewport: { readonly width: number; readonly height: number }
  readonly fps: number
  /** The route that filmed the clip, which can differ from the one asked for. */
  readonly route: Route
  /**
   * The clip's size in pixels, which sets how deep the camera may zoom before
   * the clip goes soft. A log written before this field read it off `route`.
   */
  readonly clip?: { readonly width: number; readonly height: number }
  /** False when the beat turned the camera's zoom off. */
  readonly push?: false
  /** False when no hand drives the beat, so nothing aims and no cursor draws. */
  readonly hand?: false
  /**
   * Milliseconds a screencast take shifted every event by, being how long a
   * move took to show in the clip. Absent on the stepped route, which needs
   * no shift, and where the page gave no frame to calibrate on.
   */
  readonly lag?: number
  readonly frames: number
  readonly events: readonly LogEvent[]
}

/**
 * The size a route films a window at: the stepper at the device scale times
 * the window, and a screencast at the window whatever the scale.
 */
export function clipSize(
  route: Route,
  viewport: Viewport,
  deviceScale: 1 | 2 = 2,
): ClipSize {
  const scale = route === 'step' ? deviceScale : 1
  return { width: viewport.width * scale, height: viewport.height * scale }
}

export interface ClipSize {
  readonly width: number
  readonly height: number
}

/**
 * Says how a measured clip differs from the size its route filmed at, or
 * nothing when the two match, since a page that resizes itself can crop the
 * clip under settings that predicted a full frame.
 */
export function clipMismatch(
  expected: ClipSize,
  measured: ClipSize,
): string | undefined {
  if (
    expected.width === measured.width &&
    expected.height === measured.height
  ) {
    return undefined
  }
  return `the clip measured ${measured.width}x${measured.height}, not the ${expected.width}x${expected.height} its route films at`
}

export type TakeLogRead =
  | { readonly kind: 'read'; readonly log: TakeLog }
  | { readonly kind: 'refused'; readonly detail: string }

/**
 * Reads a log back off disk, refusing one a reader cannot build on. A harness
 * writes logs by hand, so each event is held to the fields its kind requires,
 * and the refusal names the first that fails rather than a reader crashing on it.
 */
export function readTakeLog(source: string): TakeLogRead {
  let document: unknown
  try {
    document = JSON.parse(source)
  } catch (error) {
    return {
      kind: 'refused',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
  if (typeof document !== 'object' || document === null) {
    return { kind: 'refused', detail: 'the document is not an object' }
  }
  const log = document as Partial<Record<keyof TakeLog, unknown>>
  const missing = [
    isSize(log.viewport) ? '' : 'viewport',
    isCount(log.fps) && log.fps > 0 ? '' : 'fps',
    ROUTES.includes(log.route as Route) ? '' : 'route',
    isCount(log.frames) ? '' : 'frames',
    Array.isArray(log.events) ? '' : 'events',
  ].filter(Boolean)
  if (missing.length > 0) {
    return {
      kind: 'refused',
      detail: `the document carries no valid ${missing.join(', ')}, so it is not a take's log.json`,
    }
  }
  const faults = (log.events as readonly unknown[]).flatMap((event, index) => {
    const fault = eventFault(event)
    return fault === undefined ? [] : [`event ${index}${fault}`]
  })
  const [first, ...rest] = faults
  if (first !== undefined) {
    const more =
      rest.length === 0
        ? ''
        : `, and ${rest.length} more ${rest.length === 1 ? 'event is' : 'events are'} malformed`
    return {
      kind: 'refused',
      detail: `${first}${more}. Events count from 0, and a harness log carries the fields a take writes for each kind.`,
    }
  }
  return { kind: 'read', log: document as TakeLog }
}

type Check = (value: unknown) => boolean

/** The fields each kind of event cannot be read without, as `LogEvent` requires them. */
const REQUIRED: Record<LogEvent['kind'], Readonly<Record<string, Check>>> = {
  move: { from: isPoint, to: isPoint, ms: isNumber },
  click: { at: isPoint },
  drag: { from: isPoint, to: isPoint, ms: isNumber },
  key: { keys: isText, ms: isNumber },
  type: { at: isPoint, box: isBox, chars: isNumber, ms: isNumber },
  scroll: { at: isPoint, dx: isNumber, dy: isNumber, ms: isNumber },
}

/** The fields a log may leave off, held to their shape only when present, since a reader walks them. */
const OPTIONAL: Readonly<Record<string, Check>> = {
  points: isSentPoints,
  hold: isNumber,
  box: isBox,
  drop: isBox,
  focus: isBox,
}

/** What is wrong with one event, worded to follow its index, or nothing when a reader can build on it. */
function eventFault(event: unknown): string | undefined {
  if (!isRecord(event)) return ' is not an object'
  const { kind } = event
  if (typeof kind !== 'string' || !Object.hasOwn(REQUIRED, kind)) {
    return ` carries kind ${JSON.stringify(kind)}, which is none of ${Object.keys(REQUIRED).join(', ')}`
  }
  const required = { t: isNumber, ...REQUIRED[kind as LogEvent['kind']] }
  const bad = [
    ...Object.entries(required).filter(
      ([field, holds]) => !holds(event[field]),
    ),
    ...Object.entries(OPTIONAL).filter(
      ([field, holds]) => event[field] !== undefined && !holds(event[field]),
    ),
  ].map(([field]) => field)
  return bad.length === 0
    ? undefined
    : `, a ${kind}, carries no valid ${bad.join(', ')}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function isText(value: unknown): boolean {
  return typeof value === 'string'
}

function isPoint(value: unknown): boolean {
  return isRecord(value) && isNumber(value.x) && isNumber(value.y)
}

function isBox(value: unknown): boolean {
  return (
    isRecord(value) &&
    isPoint(value) &&
    isNumber(value.width) &&
    isNumber(value.height)
  )
}

function isSentPoints(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (point) => isRecord(point) && isPoint(point) && isNumber(point.t),
    )
  )
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

function isSize(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const { width, height } = value as Record<string, unknown>
  return isCount(width) && isCount(height)
}

/** Where the pointer rests before a take's first move, the window's center. */
export function startOf(viewport: Viewport): Point {
  return { x: viewport.width / 2, y: viewport.height / 2 }
}

/** The pointer's rest in the default window. */
export const START: Point = startOf(VIEWPORT)

/**
 * How long the pointer takes to travel, slower for longer reaches and never so
 * quick that a viewer loses it, since a 300 ms floor read as a jump on every
 * short reach the operator judged.
 */
export function travelMs(from: Point, to: Point): number {
  return Math.min(
    1200,
    Math.max(600, Math.hypot(to.x - from.x, to.y - from.y) * 0.9),
  )
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
}

export function along(from: Point, to: Point, progress: number): Point {
  const k = easeInOutCubic(progress)
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }
}

/**
 * How far past a clip time a stamp may sit and still count as sent by then,
 * since a stage clock summing frame lengths and a reader multiplying a frame
 * index reach the same frame a rounding error apart.
 */
const STAMP_SLACK_MS = 1e-6

/**
 * The pointer at a clip time, held at the last point sent or read off the eased
 * curve when a move carries none, resting on `start` before the first move.
 */
export function cursorAt(
  events: readonly LogEvent[],
  ms: number,
  start: Point = START,
): Point {
  let position = start
  for (const event of events) {
    if (event.kind !== 'move') continue
    if (ms + STAMP_SLACK_MS < event.t) break
    position = event.points?.length
      ? sentAt(event.from, event.points, ms)
      : along(event.from, event.to, (ms - event.t) / event.ms)
  }
  return position
}

function sentAt(from: Point, points: readonly SentPoint[], ms: number): Point {
  let held: Point = from
  for (const point of points) {
    if (point.t > ms + STAMP_SLACK_MS) break
    held = { x: point.x, y: point.y }
  }
  return held
}
