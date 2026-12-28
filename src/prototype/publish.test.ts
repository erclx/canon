import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixtureBoard, type FixtureBoard, pageOf } from '@/prototype/fixture'
import { type PublishRequest, publishPrototype } from '@/prototype/publish'
import { readVersions } from '@/prototype/versions'

let board: FixtureBoard

beforeEach(() => {
  board = fixtureBoard()
})

afterEach(() => {
  rmSync(board.root, { recursive: true, force: true })
})

function publish(folder: string, change: Partial<PublishRequest> = {}) {
  return publishPrototype({
    folder,
    what: 'A change.',
    who: 'the operator',
    look: 'same',
    date: '2026-01-02',
    ...change,
  })
}

const read = (folder: string, name: string): string =>
  readFileSync(join(folder, name), 'utf8')

describe('publishPrototype', () => {
  it('should save the page as written and as shown, and list it', () => {
    const page = pageOf('<img src="../assets/robot.webp">')
    const folder = board.prototype('prototype', page)

    expect(publish(folder)).toMatchObject({ kind: 'published', version: 1 })
    expect(read(folder, 'source/v01.html')).toBe(page)
    expect(read(folder, 'v01.html')).toContain('src="../robot.webp"')
    expect(readVersions(folder)).toEqual([
      {
        n: 1,
        date: '2026-01-02',
        what: 'A change.',
        who: 'the operator',
        look: 'same',
      },
    ])
  })

  it('should put the page on every prototype frame and leave its options alone', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    board.write('prototype/arm-1-1280.html', 'an option')

    publish(folder)

    const frame = (name: string) => read(board.project, `prototype/${name}`)
    expect(frame('prototype-1280.html')).toContain('<p>one</p>')
    expect(frame('prototype-390.html')).toBe(frame('prototype-1280.html'))
    expect(frame('arm-1-1280.html')).toBe('an option')
  })

  it('should save nothing when the page is as the last version left it', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)

    expect(publish(folder)).toMatchObject({ kind: 'unchanged', version: 1 })
    expect(readdirSync(join(folder, 'source'))).toEqual(['v01.html'])
  })

  it('should put the version on the board when publishing again after a failed write', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write('assets/prototype/page.html', pageOf('<p>two</p>'))
    const frame = join(board.project, 'prototype', 'prototype-390.html')
    rmSync(frame)
    mkdirSync(frame)
    expect(() => publish(folder)).toThrow()
    rmSync(frame, { recursive: true })
    board.write('prototype/prototype-390.html', 'stale')

    expect(publish(folder)).toMatchObject({ kind: 'unchanged', version: 2 })
    expect(readFileSync(frame, 'utf8')).toContain('<p>two</p>')
    expect(read(folder, 'versions.json')).toContain('"n":2')
  })

  it('should point a picture path a template literal opens at the saved copy', () => {
    const script = '<script>show(`../assets/robot.webp`)</script>'
    const folder = board.prototype('prototype', pageOf(script))

    publish(folder)

    expect(read(folder, 'v01.html')).toContain('show(`../robot.webp`)')
  })

  it('should give an old version put back a new number and keep the rest', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write('assets/prototype/page.html', pageOf('<p>two</p>'))
    publish(folder)
    board.write('assets/prototype/page.html', read(folder, 'source/v01.html'))

    expect(publish(folder, { look: 'asked' })).toMatchObject({ version: 3 })
    expect(readdirSync(join(folder, 'source')).sort()).toEqual([
      'v01.html',
      'v02.html',
      'v03.html',
    ])
  })

  it('should pass over a number whose page a stopped publish left, and report it', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write('assets/prototype/source/v02.html', pageOf('<p>lost</p>'))
    board.write('assets/prototype/page.html', pageOf('<p>two</p>'))

    expect(publish(folder)).toMatchObject({ version: 3, unlisted: [2] })
  })
})

describe('publishPrototype on a look', () => {
  it('should keep the frame of the picked option in the list', () => {
    const folder = board.prototype('prototype', pageOf(''))
    board.write('hero-section/arm-2-1280.html', '')

    publish(folder, { look: 'hero-section/arm-2-1280.html' })

    expect(readVersions(folder)[0]?.look).toBe('hero-section/arm-2-1280')
  })

  it('should find a frame another project of the board holds', () => {
    const folder = board.prototype('prototype', pageOf(''))
    board.write('../pick-02-other/bar/arm-1-390.html', '')

    expect(
      publish(folder, { look: 'pick-02-other/bar/arm-1-390' }),
    ).toMatchObject({ kind: 'published' })
  })

  it.each([
    ['no look', undefined, 'look-missing'],
    ['a blank look', ' ', 'look-missing'],
    ['a word it does not know', 'new', 'look-unknown'],
    ['a path out of the board', '../../etc/passwd', 'look-unknown'],
    ['a frame the board has not', 'prototype/arm-9-1280', 'look-frame-missing'],
  ])('should refuse %s and save nothing', (_name, look, reason) => {
    const folder = board.prototype('prototype', pageOf(''))

    expect(publish(folder, { look })).toMatchObject({ kind: 'refused', reason })
    expect(existsSync(join(folder, 'source'))).toBe(false)
  })
})

describe('publishPrototype on a section', () => {
  const section = (css: string, extra = ''): string =>
    pageOf(
      `<!-- section: how --><section id="how"></section><!-- end: how -->${extra}`,
      `<style>/* section: how */${css}/* end: how */</style>`,
    ).replace('<body>', '<body data-only="how">')

  it('should publish one whose styles are all under its id', () => {
    const folder = board.prototype('how-section', section('#how .a{top:0}'))

    expect(publish(folder)).toMatchObject({ kind: 'published' })
  })

  it('should name the first style that is not, and save nothing', () => {
    const folder = board.prototype('how-section', section('.setup{top:0}'))

    expect(publish(folder)).toMatchObject({
      kind: 'refused',
      reason: 'section-style-outside',
      message: expect.stringContaining('.setup'),
    })
    expect(existsSync(join(folder, 'source'))).toBe(false)
  })

  it('should refuse a second copy of the section', () => {
    const again =
      '<!-- section: how --><section id="how"></section><!-- end: how -->'
    const folder = board.prototype('how-section', section('', again))

    expect(publish(folder)).toMatchObject({ reason: 'section-repeated' })
  })
})
