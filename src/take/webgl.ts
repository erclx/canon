/**
 * Records whether a page asked for a WebGL context and got none, the one fact
 * that says its 3D pane would film blank. Both functions are sent into the page
 * as source, so each reads only its arguments.
 */

export interface CanvasClass {
  prototype: { getContext(kind: string, ...rest: unknown[]): unknown }
}

export interface CanvasScope {
  HTMLCanvasElement?: CanvasClass
  OffscreenCanvas?: CanvasClass
  [key: symbol]: unknown
}

const RECORD_KEY = 'canon.take.webgl'

/**
 * Wraps the context call on both canvas classes, keeping a denied WebGL request
 * apart from a granted one, since a page asking for `webgl2` then `webgl` is denied once and still draws.
 */
export function recordContexts(scope: CanvasScope, key: string): void {
  const record = { denied: false, granted: false }
  scope[Symbol.for(key)] = record
  for (const canvas of [scope.HTMLCanvasElement, scope.OffscreenCanvas]) {
    if (!canvas) continue
    const original = canvas.prototype.getContext
    canvas.prototype.getContext = function (kind, ...rest) {
      const context = original.call(this, kind, ...rest)
      if (/^(experimental-)?webgl2?$/.test(kind)) {
        if (context) record.granted = true
        else record.denied = true
      }
      return context
    }
  }
}

/** True when every WebGL request the page made so far returned nothing. */
export function contextDenied(scope: CanvasScope, key: string): boolean {
  const record = scope[Symbol.for(key)] as
    | { denied: boolean; granted: boolean }
    | undefined
  return Boolean(record?.denied && !record.granted)
}

const sent = (run: (scope: CanvasScope, key: string) => unknown): string =>
  `(${run.toString()})(globalThis, ${JSON.stringify(RECORD_KEY)})`

/** The page script the stepper injects before load. */
export const WEBGL_SCRIPT = sent(recordContexts)

/** The expression the stepper reads once the beat's setup has run. */
export const WEBGL_DENIED = sent(contextDenied)
