/**
 * Resolves the viewport sweep a run is driven at. A defect can be a function of
 * how much scroll remains, so one height can report clean over a live defect.
 * It refuses rather than defaulting, since no sample is broad enough to ship as one.
 */

export interface Viewport {
  readonly width: number
  readonly height: number
}

/** Every width from `from` to `to`, `step` apart, read on one loaded page. */
export interface WidthRange {
  readonly from: number
  readonly to: number
  readonly step: number
}

export interface Sweep {
  readonly widths: WidthRange
  readonly height: number
}

/** What the caller wrote under `viewport`, before anything is trusted about it. */
export interface ViewportSpec {
  readonly width?: unknown
  readonly widths?: unknown
  readonly heights?: unknown
}

export type ViewportRefusal =
  | 'no-viewport'
  | 'no-width'
  | 'bad-widths'
  | 'no-heights'

interface Refused {
  readonly kind: 'refused'
  readonly reason: ViewportRefusal
  readonly detail: string
}

export type ViewportRead =
  | Refused
  | {
      readonly kind: 'resolved'
      readonly viewports: readonly (Viewport | Sweep)[]
    }

function refused(reason: ViewportRefusal, detail: string): Refused {
  return { kind: 'refused', reason, detail }
}

export function resolveViewports(spec: ViewportSpec | undefined): ViewportRead {
  if (spec === undefined || typeof spec !== 'object' || spec === null) {
    return refused(
      'no-viewport',
      'the run declares no viewport, and the heights a defect hides at are a property of the layout rather than of this command',
    )
  }

  const across = readAcross(spec)
  if ('kind' in across) return across

  if (!Array.isArray(spec.heights) || spec.heights.length === 0) {
    return refused(
      'no-heights',
      'viewport.heights names no height. Name every height the layout should hold at, since one height reports clean over a defect that is a function of remaining scroll.',
    )
  }

  const viewports: (Viewport | Sweep)[] = []
  for (const height of spec.heights) {
    if (typeof height !== 'number' || height <= 0) {
      return refused(
        'no-heights',
        `viewport.heights carries ${String(height)}, which is not a positive number`,
      )
    }
    viewports.push({ ...across, height })
  }

  return { kind: 'resolved', viewports }
}

/** What the run renders across, being one width or a range in its place. */
function readAcross(
  spec: ViewportSpec,
): Pick<Viewport, 'width'> | Pick<Sweep, 'widths'> | Refused {
  if (spec.widths === undefined) {
    if (typeof spec.width === 'number' && spec.width > 0) {
      return { width: spec.width }
    }
    return refused(
      'no-width',
      'viewport.width is not a positive number, so no render has a width to wrap at',
    )
  }

  if (spec.width !== undefined) {
    return refused(
      'bad-widths',
      'the viewport names both width and widths, and it takes one of them',
    )
  }
  if (!isWidthRange(spec.widths)) {
    return refused(
      'bad-widths',
      'viewport.widths takes whole numbers for from, to, and step, all above zero and with to past from',
    )
  }
  const { from, to, step } = spec.widths
  return { widths: { from, to, step } }
}

function isWidthRange(value: unknown): value is WidthRange {
  if (typeof value !== 'object' || value === null) return false
  const { from, to, step } = value as Record<string, unknown>
  return isSize(from) && isSize(to) && isSize(step) && to > from
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** The last width is always read, since a range names the edge it means to reach. */
export function sweepWidths({ from, to, step }: WidthRange): number[] {
  const count = Math.ceil((to - from) / step)
  const stepped = Array.from({ length: count }, (_, at) => from + at * step)
  return [...stepped, to]
}

/** How a viewport is named on a finding, so two sweeps read apart in one report. */
export function describeViewport(viewport: Viewport | Sweep): string {
  const across =
    'widths' in viewport
      ? `${viewport.widths.from}-${viewport.widths.to}`
      : viewport.width
  return `${across}x${viewport.height}`
}
