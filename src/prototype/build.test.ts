import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildPrototype, findPlace } from '@/prototype/build'
import { fixtureBoard, type FixtureBoard, pageOf } from '@/prototype/fixture'
import { publishPrototype } from '@/prototype/publish'

let board: FixtureBoard

beforeEach(() => {
  board = fixtureBoard()
})

afterEach(() => {
  rmSync(board.root, { recursive: true, force: true })
})

function publish(folder: string, what = 'A change.'): void {
  const outcome = publishPrototype({
    folder,
    what,
    who: 'the operator',
    look: 'same',
    date: '2026-01-02',
  })
  if (outcome.kind !== 'published')
    throw new Error('the fixture did not publish')
}

function build(folder: string) {
  const read = findPlace(folder)
  if (read.kind === 'refused') throw new Error(read.message)
  return buildPrototype(read.place)
}

const frame = (page = 'prototype'): string =>
  readFileSync(join(board.project, page, 'prototype-1280.html'), 'utf8')

describe('findPlace', () => {
  it('should refuse a folder outside the assets of a project', () => {
    expect(findPlace(join(board.project, 'prototype'))).toMatchObject({
      reason: 'not-in-assets',
    })
  })

  it('should refuse a page that holds options and no prototype', () => {
    board.write('hero/arm-1-1280.html', '')

    expect(findPlace(join(board.project, 'assets', 'hero'))).toMatchObject({
      reason: 'no-prototype-frame',
    })
  })
})

describe('buildPrototype', () => {
  it('should build nothing before the first version', () => {
    expect(
      build(board.prototype('prototype', pageOf('<p>one</p>'))),
    ).toBeUndefined()
  })

  it('should show the newest version and none of the edits after it', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write('assets/prototype/page.html', pageOf('<p>draft</p>'))
    board.write('prototype/prototype-1280.html', 'stale')

    expect(build(folder)).toMatchObject({ version: 1 })
    expect(frame()).toContain('<p>one</p>')
    expect(readdirSync(join(folder, 'source'))).toEqual(['v01.html'])
  })

  it('should write the list an open page reads, newest first', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder, 'First.')
    board.write('assets/prototype/page.html', pageOf('<p>two</p>'))
    publish(folder, 'Second.')

    expect(
      JSON.parse(readFileSync(join(folder, 'versions.json'), 'utf8')),
    ).toEqual([
      { n: 2, date: '2026-01-02', what: 'Second.' },
      { n: 1, date: '2026-01-02', what: 'First.' },
    ])
  })

  it('should keep the last whole version when a publish stopped before its line', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write('assets/prototype/source/v02.html', pageOf('<p>lost</p>'))
    board.write('assets/prototype/v02.html', pageOf('<p>lost</p>'))

    expect(build(folder)).toMatchObject({ version: 1 })
  })

  it('should leave out a line whose saved page is gone', () => {
    const folder = board.prototype('prototype', pageOf('<p>one</p>'))
    publish(folder)
    board.write(
      'assets/prototype/versions.md',
      '- **1**, 2026-01-02: One.\n- **9**, 2026-01-03: Typed by hand.\n',
    )

    expect(build(folder)).toMatchObject({ version: 1 })
  })

  it('should carry a change whose words would end the script early', () => {
    const folder = board.prototype('prototype', pageOf(''))

    publish(folder, 'Drops </script> from the page.')

    expect(frame()).toContain('Drops \\u003c/script> from the page.')
  })

  it('should keep the closing tag whole after a letter that lowercases longer', () => {
    const page = pageOf('<p>\u0130\u0130\u0130</p>').replace(
      '</body>',
      '</BODY>',
    )
    const folder = board.prototype('prototype', page)

    publish(folder)

    expect(frame()).toContain('<p>\u0130\u0130\u0130</p>')
    expect(frame()).toMatch(/<\/script>\s*<\/BODY>/)
  })

  it('should add the scenarios of the page once it has some', () => {
    const folder = board.prototype('prototype', pageOf(''))
    publish(folder)
    board.write('assets/prototype/scenarios.js', 'window.SCENARIOS = []\n')

    build(folder)

    expect(frame()).toContain('window.SCENARIOS = []')
  })

  it('should put the shared styles on a section page and not on the main one', () => {
    const css = '<style>/* section: how *//* end: how */</style>'
    const markup = '<!-- section: how --><p>how</p><!-- end: how -->'
    const only = pageOf(markup, css).replace('<body>', '<body data-only="how">')
    const section = board.prototype('how-section', only)
    const main = board.prototype('prototype', pageOf(''))
    publish(section)
    publish(main)
    board.write('assets/prototype-shared.css', 'header{color:teal}')

    build(section)
    build(main)

    expect(frame('how-section')).toContain('header{color:teal}')
    expect(frame('prototype')).not.toContain('header{color:teal}')
  })
})
