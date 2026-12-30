import { describe, expect, it } from 'vitest'
import {
  type BoardFrame,
  type BoardPage,
  findBoardPage,
  readBoardPage,
} from '@/design/board'

function frame(name: string, overrides: Partial<BoardFrame> = {}): BoardFrame {
  return { name, hidden: false, top: 0, bottom: 900, ...overrides }
}

function page(
  name: string,
  frames: BoardFrame[],
  sectioned: string[] = [],
): BoardPage {
  return {
    name,
    frames,
    sections: [{ name: 'arm-1', frames: sectioned }],
  }
}

/** One page as `frameboard list --json` prints it, cut to the fields the reading takes. */
function listing(pageFields: Record<string, unknown> = {}): unknown {
  return {
    ok: true,
    data: {
      projects: [
        {
          name: 'pick-01-hero',
          pages: [
            {
              name: 'hero',
              layoutError: null,
              frames: [
                {
                  name: 'arm-1-1280',
                  hidden: false,
                  box: { x: 0, y: 240, width: 1280, height: 900 },
                },
              ],
              sections: [{ name: 'arm-1', frames: ['arm-1-1280'] }],
              ...pageFields,
            },
          ],
        },
      ],
    },
  }
}

describe('findBoardPage', () => {
  it('reads the page with its frames and sections', () => {
    expect(findBoardPage(listing(), 'pick-01-hero', 'hero')).toEqual({
      kind: 'page',
      page: {
        name: 'hero',
        frames: [{ name: 'arm-1-1280', hidden: false, top: 240, bottom: 1140 }],
        sections: [{ name: 'arm-1', frames: ['arm-1-1280'] }],
      },
    })
  })

  it.each([
    ['pick-01-hero', 'footer'],
    ['pick-02-hero', 'hero'],
  ])('reads %s/%s as absent', (project, name) => {
    expect(findBoardPage(listing(), project, name)).toEqual({ kind: 'absent' })
  })

  it.each([
    ['no sections field', { sections: undefined }],
    ['a frame with no hidden mark', { frames: [{ name: 'a', box: {} }] }],
    ['a frame with no box', { frames: [{ name: 'a', hidden: false }] }],
    ['a section with no frames', { sections: [{ name: 'arm-1' }] }],
    ['a layout Frameboard could not read', { layoutError: 'bad json' }],
  ])('reads a page with %s as unreadable', (_, fields) => {
    expect(findBoardPage(listing(fields), 'pick-01-hero', 'hero')).toEqual({
      kind: 'unreadable',
    })
  })

  it.each([[null], ['text'], [{ ok: true }], [{ data: { projects: {} } }]])(
    'reads the listing %j as unreadable',
    (value) => {
      expect(findBoardPage(value, 'pick-01-hero', 'hero')).toEqual({
        kind: 'unreadable',
      })
    },
  )

  it('reads a page beside one whose layout did not load', () => {
    const broken = { name: 'old', layoutError: 'bad json' }
    const listed = {
      data: {
        projects: [
          {
            name: 'pick-01-hero',
            pages: [broken, { name: 'hero', frames: [], sections: [] }],
          },
        ],
      },
    }

    expect(findBoardPage(listed, 'pick-01-hero', 'hero')).toMatchObject({
      kind: 'page',
    })
  })
})

describe('readBoardPage loose frames', () => {
  it('lists the frames no section holds, in name order', () => {
    const reading = readBoardPage(
      page(
        'hero',
        [frame('arm-2-390'), frame('arm-1-1280'), frame('arm-2-1280')],
        ['arm-1-1280'],
      ),
    )

    expect(reading.loose).toEqual(['arm-2-1280', 'arm-2-390'])
    expect(reading.clean).toBe(false)
  })

  it.each([
    ['craft-caption-03'],
    ['craft-caption-03-2'],
    ['craft-caption'],
    ['page-note-640'],
    ['notes-640'],
    ['menus-live-1280'],
  ])('leaves out %s, which belongs to no group', (name) => {
    const reading = readBoardPage(
      page('craft', [frame(name), frame('craft-a-1280')], ['craft-a-1280']),
    )

    expect(reading).toMatchObject({ loose: [], clean: true })
  })

  it.each([['arm-delivery-1280'], ['footnotes-1280'], ['linear-app-notes']])(
    'lists %s, which only resembles an exempt name',
    (name) => {
      const reading = readBoardPage(
        page('craft', [frame(name), frame('craft-a-1280')], ['craft-a-1280']),
      )

      expect(reading.loose).toEqual([name])
    },
  )

  it('lists a states strip, which takes a section of its own', () => {
    const reading = readBoardPage(
      page(
        'craft',
        [frame('states-1-1280'), frame('craft-a-1280')],
        ['craft-a-1280'],
      ),
    )

    expect(reading).toMatchObject({ loose: ['states-1-1280'], clean: false })
  })

  it('leaves out a hidden frame', () => {
    const reading = readBoardPage(
      page(
        'craft',
        [frame('old-1280', { hidden: true }), frame('craft-a-1280')],
        ['craft-a-1280'],
      ),
    )

    expect(reading.loose).toEqual([])
  })

  it.each([
    ['alone', []],
    ['beside a page note', [frame('page-note-640')]],
  ])('lists nothing for one frame %s', (_, rest) => {
    const reading = readBoardPage(page('logo', [frame('logo-1280'), ...rest]))

    expect(reading).toMatchObject({ loose: [], clean: true })
  })

  it('lists one frame beside a caption, since a caption opens a round', () => {
    const reading = readBoardPage(
      page('craft', [frame('craft-caption-01'), frame('craft-a-1280')]),
    )

    expect(reading.loose).toEqual(['craft-a-1280'])
  })
})

describe('readBoardPage height', () => {
  it('measures from the top frame to the lowest edge', () => {
    const reading = readBoardPage(
      page(
        'hero',
        [
          frame('a-1280', { top: -100, bottom: 800 }),
          frame('b-1280', { top: 900, bottom: 1500 }),
        ],
        ['a-1280', 'b-1280'],
      ),
    )

    expect(reading.height).toBe(1600)
  })

  it.each([
    [16_000, false],
    [16_001, true],
  ])('reads a page %i tall as too tall: %s', (bottom, tooTall) => {
    const reading = readBoardPage(page('hero', [frame('a-1280', { bottom })]))

    expect(reading).toMatchObject({ tooTall, clean: !tooTall })
  })

  it('reads a page with no frame as zero tall and clean', () => {
    expect(readBoardPage(page('hero', []))).toMatchObject({
      height: 0,
      clean: true,
    })
  })
})

describe('readBoardPage topics', () => {
  function topicsOf(pageName: string, names: string[]) {
    return readBoardPage(
      page(
        pageName,
        names.map((n) => frame(n)),
        names,
      ),
    )
  }

  it('names both topics of an intake page answering two questions', () => {
    const reading = topicsOf('05-3-version-list', [
      'versions-caption-03',
      'versions-current-1280',
      'versions-days-1280',
      'menus-current-1280',
      'menus-folded-1280',
    ])

    expect(reading).toMatchObject({
      topics: ['menus', 'versions'],
      mixed: true,
      clean: false,
    })
  })

  it('names a second topic drawn with no caption or current state', () => {
    const reading = topicsOf('05-3-version-list', [
      'versions-caption-03',
      'versions-days-1280',
      'menus-folded-1280',
      'menus-grouped-1280',
    ])

    expect(reading.topics).toEqual(['menus', 'versions'])
  })

  it('reads a topic of several words as one topic', () => {
    const reading = topicsOf('02-1-multi-select-2', [
      'multi-select-caption-1',
      'multi-select-caption-1-2',
      'multi-select-current-1280',
      'multi-select-hover-check-1280',
    ])

    expect(reading).toMatchObject({ topics: ['multi-select'], mixed: false })
  })

  it('reads a topic holding the word current as one topic', () => {
    const reading = topicsOf('02-1-tab', [
      'show-current-user-caption-01',
      'show-current-user-current-1280',
      'show-current-user-badge-1280',
    ])

    expect(reading.topics).toEqual(['show-current-user'])
  })

  it('counts no topic for a frame the whole page shares', () => {
    const reading = topicsOf('05-3-version-list', [
      'versions-caption-03',
      'versions-days-1280',
      'page-note-640',
      'states-1-1280',
      'siblings-1',
      'menus-live-1280',
    ])

    expect(reading.topics).toEqual(['versions'])
  })

  it.each([['01-craft'], ['q3-pricing'], ['hero'], ['01-404-page']])(
    'leaves topics unread on %s, which is no intake page',
    (name) => {
      const reading = topicsOf(name, ['nav-a-1280', 'footer-b-1280'])

      expect(reading).toMatchObject({ topics: null, mixed: false, clean: true })
    },
  )
})
