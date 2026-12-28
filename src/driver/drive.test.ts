import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { drive, foldFindings } from '@/driver/drive'
import { readDriverPlan, stepProbes } from '@/driver/steps'
import type { DriverPlan, DriverStep, Finding } from '@/driver/steps'

/**
 * Covers the two decisions the orchestrator makes before a browser is involved:
 * what the run document said and which probes each step is owed. Both are pure,
 * so a launch failure in the e2e suite cannot hide a parsing defect.
 */

const VIEWPORT = { width: 1440, heights: [900] }

function planSource(body: Record<string, unknown>): string {
  return JSON.stringify({ viewport: VIEWPORT, ...body })
}

const ONE_STEP = [{ name: 'open the menu', kind: 'click', target: '#menu' }]

describe('readDriverPlan', () => {
  it('should read the viewports, the probes, and the steps it names', () => {
    const read = readDriverPlan(
      planSource({ probes: ['focus'], steps: ONE_STEP }),
    )

    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.plan.viewports).toEqual([{ width: 1440, height: 900 }])
    expect(read.plan.probes).toEqual(['focus'])
    expect(read.plan.steps[0]).toEqual({
      name: 'open the menu',
      kind: 'click',
      target: '#menu',
    })
  })

  it('should read a range of widths in place of one width', () => {
    const widths = { from: 320, to: 1920, step: 10 }
    const read = readDriverPlan(
      planSource({ viewport: { widths, heights: [900] }, steps: ONE_STEP }),
    )

    expect(read).toMatchObject({
      kind: 'read',
      plan: { viewports: [{ widths, height: 900 }] },
    })
  })

  it('should leave axe and layout out when the document names no list', () => {
    const read = readDriverPlan(planSource({ steps: ONE_STEP }))

    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.plan.probes).toEqual([
      'focus',
      'details',
      'diagram-geometry',
      'diagram-strokes',
    ])
  })

  it.each(['axe', 'layout'])(
    'should run %s when the document names it',
    (name) => {
      const read = readDriverPlan(
        planSource({ probes: [name], steps: ONE_STEP }),
      )

      expect(read).toMatchObject({ kind: 'read', plan: { probes: [name] } })
    },
  )

  it('should refuse text that is not JSON', () => {
    const read = readDriverPlan('{ not json')

    expect(read).toMatchObject({ kind: 'refused', reason: 'unreadable-plan' })
  })

  it('should refuse a run carrying no step', () => {
    const read = readDriverPlan(planSource({ steps: [] }))

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-steps' })
  })

  it('should refuse an empty probe list rather than measuring nothing', () => {
    const read = readDriverPlan(planSource({ probes: [], steps: ONE_STEP }))

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-probes' })
  })

  it('should name the probes it ships when the run asks for one it does not', () => {
    const read = readDriverPlan(
      planSource({ probes: ['contrast'], steps: ONE_STEP }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'unknown-probe' })
    if (read.kind !== 'refused') return
    expect(read.detail).toContain('diagram-strokes')
  })

  it('should refuse an empty probe list a single step names', () => {
    // A step-level empty list refuses like the run-level one, since it would measure nothing.
    const read = readDriverPlan(
      planSource({ steps: [{ ...ONE_STEP[0], probes: [] }] }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'no-probes' })
  })

  it('should refuse an unknown probe a single step names', () => {
    const read = readDriverPlan(
      planSource({
        steps: [{ ...ONE_STEP[0], probes: ['contrast'] }],
      }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'unknown-probe' })
  })

  it('should refuse a step with no name, since a finding is attributed by it', () => {
    const read = readDriverPlan(
      planSource({ steps: [{ kind: 'click', target: '#menu' }] }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'bad-step' })
  })

  it('should refuse a click with no target', () => {
    const read = readDriverPlan(
      planSource({ steps: [{ name: 'press it', kind: 'click' }] }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'bad-step' })
  })

  it('should refuse a kind outside the vocabulary', () => {
    const read = readDriverPlan(
      planSource({ steps: [{ name: 'hover it', kind: 'hover', target: 'a' }] }),
    )

    expect(read).toMatchObject({ kind: 'refused', reason: 'bad-step' })
    if (read.kind !== 'refused') return
    expect(read.detail).toContain('hover')
  })

  it('should leave the color scheme unset when the document names none', () => {
    const read = readDriverPlan(planSource({ steps: ONE_STEP }))

    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.plan.colorSchemes).toBeUndefined()
  })

  it('should read a single color scheme as a sweep of one', () => {
    const read = readDriverPlan(
      planSource({ colorScheme: 'dark', steps: ONE_STEP }),
    )

    expect(read).toMatchObject({
      kind: 'read',
      plan: { colorSchemes: ['dark'] },
    })
  })

  it('should read a list of color schemes in the order written', () => {
    const read = readDriverPlan(
      planSource({ colorScheme: ['light', 'dark'], steps: ONE_STEP }),
    )

    expect(read).toMatchObject({
      kind: 'read',
      plan: { colorSchemes: ['light', 'dark'] },
    })
  })

  it.each([
    ['a scheme outside light and dark', 'sepia'],
    ['an empty list', []],
    ['a list naming one scheme twice', ['dark', 'dark']],
    ['a value that is neither a string nor a list', 1],
  ])('should refuse %s as an unreadable plan', (_case, colorScheme) => {
    const read = readDriverPlan(planSource({ colorScheme, steps: ONE_STEP }))

    expect(read).toMatchObject({ kind: 'refused', reason: 'unreadable-plan' })
  })

  it('should leave the expected status unset when the document names none', () => {
    const read = readDriverPlan(planSource({ steps: ONE_STEP }))

    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.plan).not.toHaveProperty('expectStatus')
  })

  it.each([100, 404, 599])('should read %i as an expected status', (status) => {
    const read = readDriverPlan(
      planSource({ expectStatus: status, steps: ONE_STEP }),
    )

    expect(read).toMatchObject({ kind: 'read', plan: { expectStatus: status } })
  })

  it.each([
    ['a status written as text', '404'],
    ['a fraction', 404.5],
    ['a number below the status range', 99],
    ['a number above the status range', 600],
    ['a list of statuses', [404]],
    ['null', null],
  ])('should refuse %s as an unreadable plan', (_case, expectStatus) => {
    const read = readDriverPlan(planSource({ expectStatus, steps: ONE_STEP }))

    expect(read).toMatchObject({ kind: 'refused', reason: 'unreadable-plan' })
    if (read.kind !== 'refused') return
    expect(read.detail).toContain('expectStatus')
  })

  it('should default a tab step to one press', () => {
    const read = readDriverPlan(
      planSource({ steps: [{ name: 'advance focus', kind: 'tab' }] }),
    )

    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.plan.steps[0]).toMatchObject({ kind: 'tab', count: 1 })
  })
})

describe('stepProbes', () => {
  const plan: DriverPlan = {
    probes: ['focus', 'details'],
    viewports: [{ width: 1440, height: 900 }],
    steps: [],
  }

  it('should fall to the run list where a step names none', () => {
    const step: DriverStep = { name: 'open', kind: 'click', target: '#menu' }

    expect(stepProbes(plan, step)).toEqual(['focus', 'details'])
  })

  it('should take the step list over the run list where it names one', () => {
    const step: DriverStep = {
      name: 'reach the diagram',
      kind: 'scroll',
      target: 'figure',
      probes: ['diagram-strokes'],
    }

    expect(stepProbes(plan, step)).toEqual(['diagram-strokes'])
  })
})

describe('foldFindings', () => {
  function past(px: number, selector = 'pre.code'): Finding {
    return {
      probe: 'layout',
      selector,
      detail: 'holds text that runs past its right edge',
      measured: `${px}px past`,
    }
  }

  it('should fold a finding held across neighboring widths into one range', () => {
    const folded = foldFindings([
      { width: 900, findings: [] },
      { width: 910, findings: [past(154)] },
      { width: 920, findings: [past(144)] },
      { width: 930, findings: [past(134)] },
      { width: 940, findings: [] },
    ])

    expect(folded).toEqual([
      {
        from: 910,
        to: 930,
        finding: {
          ...past(154),
          measured: '154px past at 910, 134px past at 930',
        },
      },
    ])
  })

  it('should keep a finding at one width alone with that width', () => {
    const folded = foldFindings([
      { width: 758, findings: [] },
      { width: 768, findings: [past(12)] },
      { width: 778, findings: [] },
    ])

    expect(folded).toEqual([{ from: 768, to: 768, finding: past(12) }])
  })

  it('should keep a reading that never changes as it was measured', () => {
    const folded = foldFindings([
      { width: 320, findings: [past(12)] },
      { width: 330, findings: [past(12)] },
    ])

    expect(folded).toEqual([{ from: 320, to: 330, finding: past(12) }])
  })

  it('should split a finding that clears and comes back into two', () => {
    const folded = foldFindings([
      { width: 320, findings: [past(12)] },
      { width: 330, findings: [] },
      { width: 340, findings: [past(12)] },
    ])

    expect(folded).toMatchObject([
      { from: 320, to: 320 },
      { from: 340, to: 340 },
    ])
  })

  it('should keep two elements failing at the same widths apart', () => {
    const folded = foldFindings([
      { width: 320, findings: [past(12), past(12, 'p.lead')] },
      { width: 330, findings: [past(12), past(12, 'p.lead')] },
    ])

    expect(folded).toMatchObject([
      { from: 320, to: 330, finding: { selector: 'pre.code' } },
      { from: 320, to: 330, finding: { selector: 'p.lead' } },
    ])
  })

  it('should keep two readings of one selector at one width apart', () => {
    const folded = foldFindings([
      { width: 320, findings: [past(12), past(40)] },
      { width: 330, findings: [past(10), past(38)] },
    ])

    expect(folded.map(({ finding }) => finding.measured)).toEqual([
      '12px past at 320, 10px past at 330',
      '40px past at 320, 38px past at 330',
    ])
  })

  it('should fold a detail whose only change between widths is its size', () => {
    const sits = (px: number): Finding => ({
      ...past(px),
      detail: `sits ${px}px outside the viewport`,
    })
    const folded = foldFindings([
      { width: 320, findings: [sits(30)] },
      { width: 330, findings: [sits(20)] },
    ])

    expect(folded).toMatchObject([
      {
        from: 320,
        to: 330,
        finding: { detail: 'sits 30px outside the viewport' },
      },
    ])
  })

  it('should keep apart two elements whose names differ by a number', () => {
    const on = (selector: string): Finding => ({
      ...past(8),
      detail: `overlaps ${selector}`,
    })
    const folded = foldFindings([
      { width: 480, findings: [on('button#step-1')] },
      { width: 490, findings: [on('button#step-2')] },
    ])

    expect(folded).toMatchObject([
      { from: 480, to: 480, finding: { detail: 'overlaps button#step-1' } },
      { from: 490, to: 490, finding: { detail: 'overlaps button#step-2' } },
    ])
  })

  it('should fold a detail whose only change between widths is a box', () => {
    const small = (width: number): Finding => ({
      ...past(8),
      detail: `is ${width}x20 once open, under the 24px minimum`,
    })
    const folded = foldFindings([
      { width: 320, findings: [small(20)] },
      { width: 330, findings: [small(22)] },
    ])

    expect(folded).toMatchObject([{ from: 320, to: 330 }])
  })
})

/**
 * Launches fake browsers, so the refusal is proved with no AppArmor and no
 * Chromium. A real start never gets past the launch here, and a reworded box
 * in a later engine falls this case back to `drive-failed`.
 */
describe('drive', () => {
  let dir: string

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'canon-drive-'))
  })

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function fake(name: string, body: string): string {
    const path = join(dir, name)
    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
    return path
  }

  const plan: DriverPlan = {
    viewports: [{ width: 800, height: 600 }],
    probes: ['focus'],
    steps: [{ name: 'hold', kind: 'wait', ms: 0 }],
  }

  it('should refuse as sandbox-blocked when the browser finds no usable sandbox', async () => {
    const executablePath = fake(
      'sandboxed',
      "echo '[1112/101500.000000:FATAL:zygote_host_impl_linux.cc(128)] No usable sandbox!' >&2\nexit 1",
    )

    const result = await drive({ url: 'about:blank', plan, executablePath })

    expect(result).toMatchObject({
      status: 'failed',
      reason: 'sandbox-blocked',
    })
  })

  it('should refuse as drive-failed when the browser dies for another reason', async () => {
    const executablePath = fake(
      'broken',
      "echo 'error while loading shared libraries: libnss3.so' >&2\nexit 1",
    )

    const result = await drive({ url: 'about:blank', plan, executablePath })

    expect(result).toMatchObject({ status: 'failed', reason: 'drive-failed' })
  })
})
