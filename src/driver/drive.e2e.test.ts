import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { drive } from '@/driver/drive'
import type { DriverResult } from '@/driver/drive'
import { readDriverPlan } from '@/driver/steps'

/**
 * Drives a served page through one interaction at two viewport heights, since the
 * fixture's defect needs both the open menu and the short viewport. The suite
 * skips without a browser binary, so read the verify.yml E2E job for whether it passed.
 */

/**
 * A menu whose open panel is pushed off the right edge only where the viewport is
 * short. Contrived in mechanism, not in shape: a reflow below a height breakpoint is ordinary.
 */
const PAGE = readFileSync(
  new URL('./fixtures/reflow.html', import.meta.url),
  'utf8',
)

/**
 * Text that clears contrast on the light background and fails on the dark one,
 * themed through `prefers-color-scheme`, so a run that renders one scheme
 * reports either a pass or a failure with no theme to place it under.
 */
const DARK_CONTRAST = readFileSync(
  new URL('./fixtures/dark-contrast.html', import.meta.url),
  'utf8',
)

/**
 * A two-column layout whose button leaves the window from 901 to 1055 wide
 * alone, so a page drawn at 390, 768, and 1440 looks finished at all three.
 */
const BETWEEN_WIDTHS = readFileSync(
  new URL('./fixtures/between-widths.html', import.meta.url),
  'utf8',
)

const RUN = JSON.stringify({
  viewport: { width: 390, heights: [900, 1200] },
  probes: ['details'],
  steps: [{ name: 'open the menu', kind: 'click', target: '#menu summary' }],
})

async function browserAvailable(): Promise<boolean> {
  const { chromium } = await import('playwright-core')
  try {
    const browser = await chromium.launch()
    await browser.close()
    return true
  } catch {
    return false
  }
}

const hasBrowser = await browserAvailable()

describe.skipIf(!hasBrowser)('drive against a served application', () => {
  let server: { port: number; stop: () => void }

  let requested: string[]

  beforeAll(() => {
    const pages: Record<string, string> = {
      '/dark-contrast': DARK_CONTRAST,
      '/between-widths': BETWEEN_WIDTHS,
    }
    const served = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname } = new URL(request.url)
        requested.push(pathname)
        return new Response(pages[pathname] ?? PAGE, {
          headers: { 'content-type': 'text/html' },
        })
      },
    })
    server = { port: Number(served.port), stop: () => served.stop(true) }
  })

  beforeEach(() => {
    requested = []
  })

  afterAll(() => {
    server.stop()
  })

  function driveBetween(viewport: Record<string, unknown>) {
    const read = readDriverPlan(
      JSON.stringify({
        viewport,
        probes: ['layout'],
        steps: [{ name: 'arrive', kind: 'wait', ms: 0 }],
      }),
    )
    if (read.kind !== 'read') throw new Error(read.detail)
    return drive({
      url: `http://127.0.0.1:${server.port}/between-widths`,
      plan: read.plan,
    })
  }

  it.each([390, 768, 1440])(
    'should find nothing at the drawn width %i',
    async (width) => {
      const result = await driveBetween({ width, heights: [900] })

      expect(result).toMatchObject({ status: 'driven', findings: [] })
    },
    120_000,
  )

  it('should report a break between the drawn widths once, with its range', async () => {
    const result = await driveBetween({
      widths: { from: 320, to: 1920, step: 10 },
      heights: [900],
    })

    expect(result).toMatchObject({
      status: 'driven',
      findings: [{ selector: 'button#install', viewport: '910-1050x900' }],
      passes: [{ viewport: '320-1920x900', widths: 161, findings: 1 }],
    })
  }, 120_000)

  it('should load the page once for every width of a range', async () => {
    await driveBetween({
      widths: { from: 320, to: 1920, step: 100 },
      heights: [900],
    })

    expect(requested.filter((path) => path === '/between-widths')).toEqual([
      '/between-widths',
    ])
  }, 120_000)

  it('should find at one height what the other reports clean', async () => {
    const read = readDriverPlan(RUN)
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return

    const result = await drive({
      url: `http://127.0.0.1:${server.port}/`,
      plan: read.plan,
    })

    expect(result.status).toBe('driven')
    if (result.status !== 'driven') return

    // One pass per height, each carrying the step that produced it.
    expect(result.passes).toEqual([
      { viewport: '390x900', step: 'open the menu', probes: 1, findings: 1 },
      { viewport: '390x1200', step: 'open the menu', probes: 1, findings: 0 },
    ])

    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]).toMatchObject({
      probe: 'details',
      step: 'open the menu',
      viewport: '390x900',
    })
    expect(result.findings[0]?.detail).toContain('outside the viewport')
  }, 120_000)

  it('should place each axe finding with its rule and gate', async () => {
    const read = readDriverPlan(
      JSON.stringify({
        viewport: { width: 390, heights: [900] },
        probes: ['axe'],
        steps: [
          { name: 'open the menu', kind: 'click', target: '#menu summary' },
        ],
      }),
    )
    if (read.kind !== 'read') return

    const result = await drive({
      url: `http://127.0.0.1:${server.port}/`,
      plan: read.plan,
    })

    expect(result.status).toBe('driven')
    if (result.status !== 'driven') return

    // The fixture carries no `lang` and no `<title>`, and both are gate rules.
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          probe: 'axe',
          rule: 'html-has-lang',
          gate: true,
          step: 'open the menu',
          viewport: '390x900',
        }),
        expect.objectContaining({ rule: 'document-title', gate: true }),
      ]),
    )
  }, 120_000)

  it('should place a contrast failure under the one scheme that paints it', async () => {
    const read = readDriverPlan(
      JSON.stringify({
        viewport: { width: 390, heights: [900] },
        colorScheme: ['light', 'dark'],
        probes: ['axe'],
        steps: [{ name: 'arrive', kind: 'wait', ms: 0 }],
      }),
    )
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return

    const result = await drive({
      url: `http://127.0.0.1:${server.port}/dark-contrast`,
      plan: read.plan,
    })

    expect(result.status).toBe('driven')
    if (result.status !== 'driven') return

    const contrast = result.findings.filter(
      (finding) => finding.rule === 'color-contrast',
    )
    expect(contrast).toHaveLength(1)
    expect(contrast[0]).toMatchObject({
      viewport: '390x900',
      colorScheme: 'dark',
    })

    // The background is how a reader tells a page with no second theme apart.
    expect(result.passes).toEqual([
      expect.objectContaining({
        colorScheme: 'light',
        background: 'rgb(255, 255, 255)',
      }),
      expect.objectContaining({
        colorScheme: 'dark',
        background: 'rgb(51, 51, 51)',
      }),
    ])
  }, 120_000)

  it('should add no scheme to a pass or a finding when the run names none', async () => {
    const read = readDriverPlan(RUN)
    if (read.kind !== 'read') return

    const result = await drive({
      url: `http://127.0.0.1:${server.port}/`,
      plan: read.plan,
    })

    expect(result.status).toBe('driven')
    if (result.status !== 'driven') return
    expect(result.passes[0]).not.toHaveProperty('colorScheme')
    expect(result.passes[0]).not.toHaveProperty('background')
    expect(result.findings[0]).not.toHaveProperty('colorScheme')
  }, 120_000)

  it('should refuse by naming the server rather than reporting no findings', async () => {
    const read = readDriverPlan(RUN)
    if (read.kind !== 'read') return

    // A port handed out and released refuses the connection, unlike a reserved port the engine blocks.
    const closed = Bun.serve({ port: 0, fetch: () => new Response('') })
    const port = Number(closed.port)
    closed.stop(true)

    const result = await drive({
      url: `http://127.0.0.1:${port}/`,
      plan: read.plan,
    })

    // Nothing measured reads like nothing found, so an unreachable page refuses rather than reporting empty.
    expect(result).toMatchObject({
      status: 'failed',
      reason: 'server-unreachable',
    })
  }, 120_000)
})

/**
 * Answers a status per path, so a page that did not load is told apart from
 * one that did by what the server said rather than by what the browser drew.
 */
describe.skipIf(!hasBrowser)('drive against a page that did not load', () => {
  let server: { port: number; stop: () => void }
  let requested: string[]

  beforeAll(() => {
    const statuses: Record<string, number> = { '/missing': 404, '/broken': 500 }
    const served = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname } = new URL(request.url)
        requested.push(pathname)
        if (pathname === '/moved') {
          return new Response(null, {
            status: 302,
            headers: { location: '/missing' },
          })
        }
        return new Response(PAGE, {
          status: statuses[pathname] ?? 200,
          headers: { 'content-type': 'text/html' },
        })
      },
    })
    server = { port: Number(served.port), stop: () => served.stop(true) }
  })

  beforeEach(() => {
    requested = []
  })

  afterAll(() => {
    server.stop()
  })

  function arrive(
    path: string,
    run: Record<string, unknown> = {},
  ): Promise<DriverResult> {
    return driveUrl(`http://127.0.0.1:${server.port}${path}`, run)
  }

  function driveUrl(
    url: string,
    run: Record<string, unknown> = {},
  ): Promise<DriverResult> {
    const read = readDriverPlan(
      JSON.stringify({
        viewport: { width: 390, heights: [900] },
        probes: ['details'],
        steps: [{ name: 'arrive', kind: 'wait', ms: 0 }],
        ...run,
      }),
    )
    if (read.kind !== 'read') throw new Error(read.detail)
    return drive({ url, plan: read.plan })
  }

  it.each([
    ['a missing page', '/missing', 404],
    ['a server error', '/broken', 500],
    ['a redirect ending on a missing page', '/moved', 404],
  ])(
    'should refuse %s with the status it answered',
    async (_case, path, httpStatus) => {
      expect(await arrive(path)).toMatchObject({
        status: 'failed',
        reason: 'wrong-status',
        httpStatus,
      })
    },
    120_000,
  )

  it('should refuse a sweep on its first pass rather than report part of it', async () => {
    const result = await arrive('/missing', {
      viewport: { width: 390, heights: [900, 1200, 1500] },
      colorScheme: ['light', 'dark'],
    })

    expect(result).toMatchObject({ status: 'failed', reason: 'wrong-status' })
    expect(requested.filter((path) => path === '/missing')).toHaveLength(1)
  }, 120_000)

  it('should measure an error page whose status the run names', async () => {
    const result = await arrive('/missing', { expectStatus: 404 })

    expect(result).toMatchObject({
      status: 'driven',
      passes: [{ step: 'arrive', probes: 1 }],
    })
  }, 120_000)

  it.each([
    ['a page that loads where the run names 404', '/', 404, 200],
    ['a 500 where the run names 404', '/broken', 404, 500],
  ])(
    'should refuse %s',
    async (_case, path, expectStatus, httpStatus) => {
      expect(await arrive(path, { expectStatus })).toMatchObject({
        status: 'failed',
        reason: 'wrong-status',
        httpStatus,
      })
    },
    120_000,
  )

  it('should measure an address that answers with no response at all', async () => {
    expect(await driveUrl('about:blank')).toMatchObject({ status: 'driven' })
  }, 120_000)
})
