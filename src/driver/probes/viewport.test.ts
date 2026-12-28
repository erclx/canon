import { describe, expect, it } from 'vitest'
import {
  describeViewport,
  resolveViewports,
  sweepWidths,
} from '@/driver/probes/viewport'

/**
 * Pins the refusal rather than a reading, since refusing is this module's whole
 * contract. A default height would be inherited unchosen by every later caller
 * and report clean over a defect that passed at 900 and failed at 1200.
 */

describe('resolveViewports', () => {
  it('should refuse a run that declares no viewport at all', () => {
    const read = resolveViewports(undefined)

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-viewport' })
  })

  it('should refuse a viewport carrying no width to wrap at', () => {
    const read = resolveViewports({ heights: [900] })

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-width' })
  })

  it('should refuse an empty height list rather than choosing one', () => {
    const read = resolveViewports({ width: 1440, heights: [] })

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-heights' })
    if (read.kind !== 'refused') return
    expect(read.detail).toContain('remaining scroll')
  })

  it('should refuse a height that is not a positive number', () => {
    const read = resolveViewports({ width: 1440, heights: [900, '1200'] })

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-heights' })
  })

  it('should pair one width with every height the caller named', () => {
    const read = resolveViewports({ width: 1440, heights: [900, 1200, 1500] })

    expect(read).toMatchObject({ kind: 'resolved' })
    if (read.kind !== 'resolved') return
    expect(read.viewports).toEqual([
      { width: 1440, height: 900 },
      { width: 1440, height: 1200 },
      { width: 1440, height: 1500 },
    ])
  })

  it('should pair one range of widths with every height the caller named', () => {
    const widths = { from: 320, to: 1920, step: 10 }
    const read = resolveViewports({ widths, heights: [844, 1080] })

    expect(read).toEqual({
      kind: 'resolved',
      viewports: [
        { widths, height: 844 },
        { widths, height: 1080 },
      ],
    })
  })

  it.each([
    ['a range that is not an object', 320],
    [
      'a range with no step, which is never chosen here',
      { from: 320, to: 640 },
    ],
    ['a step of zero, which never ends', { from: 320, to: 640, step: 0 }],
    ['a fraction', { from: 320, to: 640, step: 0.5 }],
    ['a range that runs backward', { from: 640, to: 320, step: 10 }],
    ['a range holding one width', { from: 640, to: 640, step: 10 }],
    ['a start of zero', { from: 0, to: 640, step: 10 }],
  ])('should refuse %s', (_case, widths) => {
    const read = resolveViewports({ widths, heights: [900] })

    expect(read).toMatchObject({ kind: 'refused', reason: 'bad-widths' })
  })

  it('should refuse a viewport naming both a width and a range', () => {
    const read = resolveViewports({
      width: 390,
      widths: { from: 320, to: 640, step: 10 },
      heights: [900],
    })

    expect(read).toMatchObject({ kind: 'refused', reason: 'bad-widths' })
  })
})

describe('sweepWidths', () => {
  it('should step from the first width to the last', () => {
    expect(sweepWidths({ from: 320, to: 350, step: 10 })).toEqual([
      320, 330, 340, 350,
    ])
  })

  it('should end on the last width where the step does not land there', () => {
    expect(sweepWidths({ from: 320, to: 345, step: 10 })).toEqual([
      320, 330, 340, 345,
    ])
  })
})

describe('describeViewport', () => {
  it('should read as the dimensions so two passes of one sweep separate', () => {
    expect(describeViewport({ width: 1440, height: 900 })).toBe('1440x900')
  })

  it('should read a sweep as the range it covers', () => {
    const widths = { from: 320, to: 1920, step: 10 }

    expect(describeViewport({ widths, height: 900 })).toBe('320-1920x900')
  })
})
