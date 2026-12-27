import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Browser, Page } from 'playwright-core'
import { probeLayout } from '@/driver/probes/layout'

/**
 * Pins the faults against one fixture and the shapes that only resemble
 * them against another. It skips without a browser binary, so green is no
 * evidence it passed.
 */

const VIEWPORT = { width: 800, height: 900 }

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

const FAULTS = fixture('layout.html')
const CLEAN = fixture('layout-clean.html')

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

describe.skipIf(!hasBrowser)('probeLayout against a rendered page', () => {
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    const { chromium } = await import('playwright-core')
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: VIEWPORT })
  }, 120_000)

  afterAll(async () => {
    await browser.close()
  })

  async function read(html: string) {
    await page.setContent(html)
    return probeLayout(page)
  }

  it('should report one finding for each fault on the page', async () => {
    const findings = await read(FAULTS)

    expect(findings.map((finding) => finding.selector)).toEqual([
      'section#dialog',
      'div#toolbar',
      'button#close',
      'button#confirm',
    ])
  }, 120_000)

  it.each([
    ['uneven opposite sides', 'section#dialog', 'left 24px, right 40px'],
    ['the gaps of an uneven row', 'div#toolbar', '8px, 28px'],
    ['the control another one sits on', 'button#close', 'button#edit'],
    ['how much of a control is cut', 'button#confirm', '12px'],
  ])(
    'should name %s',
    async (_case, selector, text) => {
      const findings = await read(FAULTS)
      const finding = findings.find((entry) => entry.selector === selector)

      expect(`${finding?.detail} ${finding?.measured}`).toContain(text)
    },
    120_000,
  )

  it('should report nothing on a page whose spacing is only unusual', async () => {
    expect(await read(CLEAN)).toEqual([])
  }, 120_000)

  it.each([
    [
      'a control hidden behind an open menu',
      `<button style="width:90px">Behind</button>
       <div style="position:absolute;top:0;left:0;padding:8px;background:#eee">
         <button style="width:90px">On top</button>
       </div>`,
    ],
    [
      'a remove button clear of its chip label',
      `<a href="#" style="position:absolute;width:200px;height:30px">Tag</a>
       <button style="position:absolute;left:180px;top:12px;width:20px;height:20px"></button>`,
    ],
    [
      'a control the fold cuts behind an open dialog',
      `<body style="margin:0;overflow:hidden">
         <button style="display:block;margin-top:890px;height:40px">Save</button>
         <div aria-modal="true" style="position:fixed;top:0">Sure?</div>`,
    ],
  ])(
    'should leave out %s',
    async (_case, html) => {
      expect(await read(html)).toEqual([])
    },
    120_000,
  )

  it.each([
    [
      'a control wholly inside another of its size',
      `<button style="position:absolute;width:90px;height:32px">Edit</button>
       <button id="over" style="position:absolute;width:32px;height:32px"></button>`,
    ],
    [
      'a small control covering the label of a large one',
      `<button style="position:absolute;width:400px;height:32px;text-align:left">Edit</button>
       <button id="over" style="position:absolute;width:32px;height:32px"></button>`,
    ],
    [
      'a control below the end of a scroller its parent cuts',
      `<div style="height:100px;overflow:hidden"><div style="height:120px;overflow:auto">
         <button id="over" style="display:block;margin-top:300px;height:32px">Last</button>
       </div></div>`,
    ],
  ])(
    'should report %s',
    async (_case, html) => {
      const findings = await read(html)

      expect(findings.map((finding) => finding.selector)).toEqual([
        'button#over',
      ])
    },
    120_000,
  )

  it('should read the space a wrapper inside the container adds', async () => {
    const findings = await read(
      `<section id="card" style="padding:16px;border:1px solid">
         <div><p style="margin:0 0 24px">Text</p></div>
       </section>`,
    )

    expect(findings[0]?.measured).toContain('top 16px, bottom 40px')
  }, 120_000)

  it('should report a control a locked page cuts at the fold', async () => {
    const findings = await read(
      `<body style="margin:0;overflow:hidden">
         <button id="save" style="display:block;margin-top:890px;height:40px">Save</button>`,
    )

    expect(findings.map((finding) => finding.selector)).toEqual(['button#save'])
  }, 120_000)

  it.each([
    [
      'a button past a clip inside the page',
      `<div style="overflow-x:clip"><div style="display:flex;width:1000px">
         <button id="off" style="margin-left:900px;width:90px">Send</button>
       </div></div>`,
      'button#off',
      '190px',
    ],
    [
      'words a hidden parent cuts',
      `<div style="width:200px;overflow:hidden">
         <p id="off" style="margin:0;white-space:nowrap"><span style="display:inline-block;width:190px"></span>These words run on</p>
       </div>`,
      'p#off',
      'past the edge',
    ],
    [
      'a button a locked page cuts',
      `<body style="overflow-x:hidden">
         <button id="off" style="margin-left:750px;width:90px">Send</button>`,
      'button#off',
      '40px',
    ],
    [
      'the last button of a strip that itself runs off',
      `<div style="overflow-x:clip"><div style="width:900px;overflow-x:auto"><div style="width:1500px">
         <button id="off" style="margin-left:1400px;width:100px">Send</button>
       </div></div></div>`,
      'button#off',
      '100px',
    ],
  ])(
    'should report %s at the right edge',
    async (_case, html, selector, measured) => {
      const findings = await read(`<style>body{margin:0}</style>${html}`)

      expect(findings.map((finding) => finding.selector)).toEqual([selector])
      expect(findings[0]?.detail).toContain('nothing scrolls')
      expect(findings[0]?.measured).toContain(measured)
    },
    120_000,
  )

  it('should report words an element cuts with its own overflow', async () => {
    const findings = await read(
      `<style>body{margin:0}</style><h2 id="off" style="width:200px;overflow:hidden;white-space:nowrap">A heading far longer than the box it sits in</h2>`,
    )

    expect(findings).toMatchObject([
      {
        selector: 'h2#off',
        detail: expect.stringContaining('nothing scrolls'),
      },
    ])
  }, 120_000)

  it.each([
    [
      'an open menu in a clipped page',
      `<div style="position:relative;overflow-x:clip;height:200px">
         <div style="position:absolute;left:810px;width:200px"><a id="off" href="#">Home</a></div>
       </div>`,
    ],
    [
      'a fixed bar',
      `<div style="position:fixed;top:0;left:805px;width:200px"><a id="off" href="#">Buy</a></div>`,
    ],
  ])(
    'should say %s waits whole past the edge',
    async (_case, html) => {
      const findings = await read(`<style>body{margin:0}</style>${html}`)

      expect(findings).toMatchObject([
        {
          selector: 'a#off',
          detail: expect.stringContaining('waits whole past the right edge'),
        },
      ])
    },
    120_000,
  )

  it('should name what makes an unclipped page scroll sideways', async () => {
    const findings = await read(
      `<body style="margin:0"><button id="wide" style="width:950px">Send</button>`,
    )

    expect(findings).toMatchObject([
      {
        selector: 'button#wide',
        detail: expect.stringContaining('scrolls sideways'),
        measured: '150px of it is past the edge',
      },
    ])
  }, 120_000)

  it.each([
    [
      'links in a strip that scrolls',
      `<div style="overflow-x:auto"><div style="width:1500px">
         <a href="#" style="margin-left:1400px">Last</a>
       </div></div>`,
    ],
    [
      'a menu hidden from view',
      `<div style="overflow-x:clip"><nav style="visibility:hidden;margin-left:900px;width:200px">
         <a href="#">Home</a>
       </nav></div>`,
    ],
    [
      'a menu hidden from assistive technology',
      `<div style="overflow-x:clip"><nav aria-hidden="true" style="margin-left:900px;width:200px">
         <a href="#">Home</a>
       </nav></div>`,
    ],
    [
      'words nested in a wrapper only a screen reader gets',
      `<div style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap"><span>Hidden from sight</span></div>`,
    ],
    [
      'a picture with no text',
      `<div style="overflow-x:clip"><div style="width:1200px;height:80px;background:#ccc"></div></div>`,
    ],
    [
      'a line cut with an ellipsis',
      `<p style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">A long line of words that is <a href="#">cut on purpose</a></p>`,
    ],
  ])(
    'should leave out %s at the right edge',
    async (_case, html) => {
      expect(await read(`<style>body{margin:0}</style>${html}`)).toEqual([])
    },
    120_000,
  )

  it('should group the repeats of one container into one finding', async () => {
    const card =
      '<section class="card" style="padding:8px 8px 40px;border:1px solid">Text</section>'
    const findings = await read(card.repeat(300))

    expect(findings).toHaveLength(1)
    expect(findings[0]?.measured).toContain('300')
  }, 120_000)
})
