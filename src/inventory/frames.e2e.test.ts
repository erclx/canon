import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveFrames } from '@/inventory/frames'
import { groupByTreatment } from '@/inventory/group'
import { findSubject } from '@/inventory/subjects'
import { walk } from '@/inventory/walk'

/**
 * Reads two board frame fixtures through the real walk, since the dark theme, a
 * pseudo-element's box, and a transition's duration exist nowhere else. It skips
 * without a browser binary, as the route walk's suite does.
 */

const FIXTURES = fileURLToPath(new URL('./fixtures/frames', import.meta.url))

const HERO = '01-hero/arm-1.html'
const CRAFT = '02-craft/arm-1.html'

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

async function read(subjectName: string) {
  const subject = findSubject(subjectName)
  const frames = resolveFrames([HERO, CRAFT], FIXTURES)
  if (!subject || frames.kind !== 'resolved') {
    throw new Error(`fixture setup failed for ${subjectName}`)
  }
  const result = await walk({
    targets: frames.frames,
    subject,
    query: '',
    frames: true,
  })
  if (result.status !== 'read') throw new Error(result.message)
  return { result, groups: groupByTreatment(result.readings) }
}

const valuesOf = (groups: readonly { treatment: string }[]): string[] =>
  groups.map((group) => group.treatment).sort()

describe.skipIf(!hasBrowser)('walk over board frames', () => {
  it('should read every frame light and then dark, under distinct labels', async () => {
    const { result } = await read('font-size')

    expect(result.targets.map((target) => target.location)).toEqual([
      HERO,
      `${HERO} (dark)`,
      CRAFT,
      `${CRAFT} (dark)`,
    ])
  }, 120_000)

  it('should count font size only where an element carries its own text', async () => {
    const { groups } = await read('font-size')

    expect(valuesOf(groups)).toEqual(['16px', '17px', '19px', '90px'])
  }, 120_000)

  it('should count a text input, which holds no text node, as carrying text', async () => {
    const { groups } = await read('color')

    const field = groups.find((group) => group.treatment === '#e6e6e6')
    expect(field?.samples).toEqual(['input', 'input'])
  }, 120_000)

  it('should read both themes, a pseudo-element, and skip transparent', async () => {
    const { groups } = await read('color')

    expect(valuesOf(groups)).toEqual([
      '#121211',
      '#121212',
      '#c2380e',
      '#e6e6e6',
      '#f2f2f0',
      '#ff6b42',
      '#ffffff',
    ])
    const accent = groups.find((group) => group.treatment === '#ff6b42')
    expect(accent?.samples).toEqual(['div.card::after'])
  }, 120_000)

  it('should read a pseudo-element radius beside the element radius', async () => {
    const { groups } = await read('radius')

    expect(valuesOf(groups)).toEqual(['12px', '2px'])
  }, 120_000)

  it('should write a computed shadow in the form the record normalizes to', async () => {
    const { groups } = await read('shadow')

    expect(valuesOf(groups)).toEqual(['rgba(0, 0, 0, 0.07) 0px 0px 0px 1px'])
  }, 120_000)

  it('should read transition durations in milliseconds', async () => {
    const { groups } = await read('duration')

    expect(valuesOf(groups)).toEqual(['120ms', '400ms'])
  }, 120_000)
})

const BOARD = fileURLToPath(new URL('./fixtures/board', import.meta.url))

/** Serves the board fixture the way a board does, with its sheet at the root. */
describe.skipIf(!hasBrowser)('walk over served frames', () => {
  let origin: string
  let stop: () => void

  beforeAll(() => {
    const server = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname } = new URL(request.url)
        try {
          const type = pathname.endsWith('.css') ? 'text/css' : 'text/html'
          return new Response(readFileSync(`${BOARD}${pathname}`), {
            headers: { 'content-type': type },
          })
        } catch {
          return new Response('no such frame', { status: 404 })
        }
      },
    })
    origin = `http://127.0.0.1:${server.port}`
    stop = () => server.stop(true)
  })

  afterAll(() => {
    stop()
  })

  async function readServed(
    subjectName: string,
    name: string,
    named: readonly string[] = [],
  ) {
    const subject = findSubject(subjectName)
    const frames = resolveFrames([`${origin}/frames/${name}`], BOARD)
    if (!subject || frames.kind !== 'resolved') {
      throw new Error(`fixture setup failed for ${subjectName}`)
    }
    return walk({
      targets: frames.frames,
      subject,
      query: '',
      frames: true,
      named,
    })
  }

  const treatments = (result: Awaited<ReturnType<typeof readServed>>) =>
    result.status === 'read' ? valuesOf(groupByTreatment(result.readings)) : []

  it('should read the colors of a sheet only the server reaches', async () => {
    const result = await readServed('color', 'landing/hero/arm-1-390.html')

    expect(treatments(result)).toEqual([
      '#121211',
      '#121212',
      '#f2f2f0',
      '#ffffff',
    ])
  }, 120_000)

  it('should read a frame at the width its name carries', async () => {
    const result = await readServed('font-size', 'landing/hero/arm-1-390.html')

    expect(treatments(result)).toEqual(['15px'])
  }, 120_000)

  it('should refuse a frame the server does not hold', async () => {
    const result = await readServed('color', 'landing/hero/gone.html')

    expect(result).toMatchObject({ status: 'failed', reason: 'frames-missing' })
  }, 120_000)

  it('should name each color a rendered element uses and nothing defines', async () => {
    const result = await readServed('color', 'landing/hero/names.html')

    expect(result).toMatchObject({
      undefined: [
        '--border-color-gone',
        '--border-width-gone',
        '--color-behind-alias',
        '--color-dark-only',
        '--color-gone',
        '--color-in-fallback',
        '--color-in-pseudo',
        '--color-in-transition',
        '--color-inline',
        '--color-nested',
      ],
      unreadable: [],
    })
  }, 120_000)

  it('should name no color on a frame whose sheet defines them all', async () => {
    const result = await readServed('color', 'landing/hero/arm-1-390.html')

    expect(result).toMatchObject({ undefined: [], unreadable: [] })
  }, 120_000)

  it('should name once a sheet of another origin the page cannot read', async () => {
    const other = Bun.serve({
      port: 0,
      fetch: () =>
        new Response('p { color: var(--color-gone) }', {
          headers: { 'content-type': 'text/css' },
        }),
    })
    const sheet = `http://127.0.0.1:${other.port}/font.css`
    const framed = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          `<!doctype html><link rel="stylesheet" href="${sheet}"><p>Copy</p>`,
          { headers: { 'content-type': 'text/html' } },
        ),
    })
    const subject = findSubject('color')
    if (!subject) throw new Error('no color subject')

    const result = await walk({
      targets: [{ label: 'arm', url: `http://127.0.0.1:${framed.port}/` }],
      subject,
      query: '',
      frames: true,
    })
    other.stop(true)
    framed.stop(true)

    expect(result).toMatchObject({ undefined: [], unreadable: [sheet] })
  }, 120_000)

  it('should compute each property the record names, in both themes', async () => {
    const result = await readServed('color', 'landing/hero/arm-1-390.html', [
      '--color-ink',
      '--color-nowhere',
      '--radius-card',
    ])

    expect(result).toMatchObject({
      computed: ['rgb(18, 18, 18)', 'rgb(242, 242, 240)'],
    })
  }, 120_000)

  it('should tell a radius from a shadow the record names beside it', async () => {
    const named = ['--radius-card', '--shadow-card']
    const frame = 'landing/hero/arm-1-390.html'
    const radius = await readServed('radius', frame, named)
    const shadow = await readServed('shadow', frame, named)

    expect(radius).toMatchObject({ computed: ['12px'] })
    expect(shadow).toMatchObject({
      computed: ['rgba(0, 0, 0, 0.1) 0px 1px 2px 0px'],
    })
  }, 120_000)

  it('should list how each role draws its text', async () => {
    const result = await readServed('text-style', 'landing/hero/text.html')

    expect(treatments(result)).toEqual([
      'button 16px 600',
      'code 13px 400',
      'field 17px 400',
      'footer link 12px 400',
      'h1 48px 600',
      'h2 30px 700',
      'header link 14px 400',
      'link 16px 400',
      'link 16px 400 underline',
      'text 16px 400',
    ])
  }, 120_000)
})
