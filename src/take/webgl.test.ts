import { describe, expect, it } from 'vitest'
import { type CanvasClass, contextDenied, recordContexts } from '@/take/webgl'

/** A canvas class whose context call answers from `granted`, by kind. */
function canvasGranting(granted: readonly string[]): CanvasClass {
  return {
    prototype: {
      getContext: (kind: string) => (granted.includes(kind) ? { kind } : null),
    },
  }
}

describe('recordContexts', () => {
  it('should report a missing context when the only WebGL request returned nothing', () => {
    const scope = { HTMLCanvasElement: canvasGranting(['2d']) }
    recordContexts(scope, 'test')

    scope.HTMLCanvasElement.prototype.getContext('webgl')

    expect(contextDenied(scope, 'test')).toBe(true)
  })

  it('should report none missing when a denied request is followed by a granted one', () => {
    const scope = { HTMLCanvasElement: canvasGranting(['webgl']) }
    recordContexts(scope, 'test')

    scope.HTMLCanvasElement.prototype.getContext('webgl2')
    scope.HTMLCanvasElement.prototype.getContext('webgl')

    expect(contextDenied(scope, 'test')).toBe(false)
  })

  it('should report none missing when the page asked for a 2D context alone', () => {
    const scope = { HTMLCanvasElement: canvasGranting([]) }
    recordContexts(scope, 'test')

    scope.HTMLCanvasElement.prototype.getContext('2d')

    expect(contextDenied(scope, 'test')).toBe(false)
  })

  it('should record a request made on an offscreen canvas', () => {
    const scope = {
      HTMLCanvasElement: canvasGranting([]),
      OffscreenCanvas: canvasGranting([]),
    }
    recordContexts(scope, 'test')

    scope.OffscreenCanvas.prototype.getContext('webgl2')

    expect(contextDenied(scope, 'test')).toBe(true)
  })

  it('should hand the page the context the original call returned', () => {
    const scope = { HTMLCanvasElement: canvasGranting(['webgl']) }
    recordContexts(scope, 'test')

    const context = scope.HTMLCanvasElement.prototype.getContext('webgl')

    expect(context).toEqual({ kind: 'webgl' })
  })

  it('should report none missing on a page the script never reached', () => {
    expect(contextDenied({}, 'test')).toBe(false)
  })
})
