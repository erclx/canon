import { describe, expect, it } from 'vitest'
import {
  FPS,
  LOG_VERSION,
  type LogEvent,
  START,
  type SentPoint,
  VIEWPORT,
  clipMismatch,
  clipSize,
  cursorAt,
  readTakeLog,
  startOf,
} from '@/take/log'

/**
 * Covers reading a log back off disk, which `canon take camera` does on a
 * file a person may have pointed at by mistake, such as the plan.
 */

function logSource(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: LOG_VERSION,
    viewport: VIEWPORT,
    fps: FPS,
    route: 'step',
    frames: 120,
    events: [],
    ...extra,
  })
}

describe('readTakeLog', () => {
  it('should read a log a take wrote', () => {
    const read = readTakeLog(logSource())

    expect(read).toMatchObject({
      kind: 'read',
      log: { route: 'step', frames: 120, events: [] },
    })
  })

  it('should read an older log carrying no clip', () => {
    const read = readTakeLog(logSource({ route: 'screencast' }))

    expect(read).toMatchObject({ kind: 'read', log: { route: 'screencast' } })
    expect(read).not.toHaveProperty('log.clip')
  })

  it('should refuse text that is not JSON', () => {
    expect(readTakeLog('{ not json')).toMatchObject({ kind: 'refused' })
  })

  it('should refuse a take plan read as a log', () => {
    const read = readTakeLog(JSON.stringify({ beats: [] }))

    expect(read).toMatchObject({
      kind: 'refused',
      detail: expect.stringContaining('frames'),
    })
  })
})

/** One event of each kind as `canon take` writes it, optional fields included. */
const FULL_EVENTS: readonly LogEvent[] = [
  {
    t: 600,
    kind: 'move',
    from: { x: 960, y: 540 },
    to: { x: 500, y: 320 },
    ms: 600,
    points: [{ t: 600, x: 960, y: 540 }],
    hold: 400,
  },
  {
    t: 1500,
    kind: 'click',
    at: { x: 500, y: 320 },
    box: { x: 400, y: 300, width: 200, height: 40 },
  },
  {
    t: 2400,
    kind: 'type',
    at: { x: 620, y: 360 },
    box: { x: 400, y: 300, width: 200, height: 40 },
    chars: 5,
    ms: 450,
  },
  {
    t: 3200,
    kind: 'key',
    keys: 'Control+K',
    ms: 120,
    focus: { x: 10, y: 10, width: 300, height: 40 },
  },
  { t: 3600, kind: 'scroll', at: { x: 500, y: 320 }, dx: 0, dy: 400, ms: 900 },
  {
    t: 5000,
    kind: 'drag',
    from: { x: 100, y: 100 },
    to: { x: 300, y: 100 },
    box: { x: 90, y: 90, width: 20, height: 20 },
    drop: { x: 290, y: 90, width: 20, height: 20 },
    ms: 800,
  },
]

/** The same kinds as an older or harness log writes them, every optional field left off. */
const BARE_EVENTS: readonly LogEvent[] = [
  {
    t: 600,
    kind: 'move',
    from: { x: 960, y: 540 },
    to: { x: 500, y: 320 },
    ms: 600,
  },
  { t: 1500, kind: 'click', at: { x: 500, y: 320 } },
  { t: 3200, kind: 'key', keys: 'Tab', ms: 120 },
  {
    t: 5000,
    kind: 'drag',
    from: { x: 100, y: 100 },
    to: { x: 300, y: 100 },
    ms: 800,
  },
]

const TYPE_WITHOUT_AT = {
  t: 2400,
  kind: 'type',
  box: { x: 400, y: 300, width: 200, height: 40 },
  chars: 5,
  ms: 450,
}

describe('readTakeLog over the events', () => {
  it('should read a stepped log carrying every kind with its optional fields', () => {
    const read = readTakeLog(
      logSource({
        clip: { width: 3840, height: 2160 },
        events: FULL_EVENTS,
      }),
    )

    expect(read).toMatchObject({ kind: 'read', log: { events: FULL_EVENTS } })
  })

  it('should read a screencast log whose events leave every optional field off', () => {
    const read = readTakeLog(
      logSource({ route: 'screencast', lag: 41.7, events: BARE_EVENTS }),
    )

    expect(read).toMatchObject({ kind: 'read', log: { events: BARE_EVENTS } })
  })

  it('should refuse a type event with no at, naming the event, its kind, and the field', () => {
    const read = readTakeLog(
      logSource({ events: [BARE_EVENTS[0], TYPE_WITHOUT_AT] }),
    )

    expect(read).toEqual({
      kind: 'refused',
      detail: expect.stringMatching(/event 1\b.*\btype\b.*\bat\b/),
    })
  })

  it.each(['hover', 'toString', 'constructor'])(
    'should refuse an event of kind %s, which no take writes, naming it',
    (kind) => {
      const read = readTakeLog(
        logSource({ events: [{ t: 0, kind, at: { x: 1, y: 1 } }] }),
      )

      expect(read).toEqual({
        kind: 'refused',
        detail: expect.stringContaining(`event 0 carries kind "${kind}"`),
      })
    },
  )

  it('should name the first bad event and count the rest on one line', () => {
    const read = readTakeLog(
      logSource({
        events: [
          BARE_EVENTS[0],
          TYPE_WITHOUT_AT,
          { t: 0, kind: 'click' },
          { t: 0, kind: 'key', ms: 10 },
        ],
      }),
    )

    expect(read).toEqual({
      kind: 'refused',
      detail: expect.stringMatching(/^[^\n]*event 1\b[^\n]*\b2 more\b[^\n]*$/),
    })
  })

  it.each([
    ['a move whose points are not a list', { ...BARE_EVENTS[0], points: 3 }],
    [
      'a click whose box has no size',
      { ...BARE_EVENTS[1], box: { x: 1, y: 1 } },
    ],
    ['an event with no time', { kind: 'click', at: { x: 1, y: 1 } }],
    ['an event that is not an object', 'click'],
    ['a point holding text', { t: 0, kind: 'click', at: { x: '1', y: 1 } }],
  ])('should refuse %s', (_label, event) => {
    const read = readTakeLog(logSource({ events: [event] }))

    expect(read).toEqual({
      kind: 'refused',
      detail: expect.stringMatching(/event 0\b/),
    })
  })

  it.each([
    ['a route no take films by', { route: 'harness' }, 'route'],
    ['no frame count', { frames: undefined }, 'frames'],
  ])(
    'should refuse a log carrying %s, naming the field',
    (_label, extra, field) => {
      const read = readTakeLog(logSource(extra))

      expect(read).toEqual({
        kind: 'refused',
        detail: expect.stringContaining(field),
      })
    },
  )
})

describe('cursorAt', () => {
  const FROM = { x: 100, y: 100 }
  const TO = { x: 400, y: 100 }

  function sentMove(points: readonly SentPoint[]): LogEvent {
    return { t: 1000, kind: 'move', from: FROM, to: TO, ms: 300, points }
  }

  it('should draw a point the page was sent at the time it was sent', () => {
    const move = sentMove([
      { t: 1000, x: 130, y: 100 },
      { t: 1100, x: 250, y: 100 },
      { t: 1200, x: 400, y: 100 },
    ])

    expect(cursorAt([move], 1100)).toEqual({ x: 250, y: 100 })
  })

  it('should hold the last sent point until the next one is sent', () => {
    const move = sentMove([
      { t: 1000, x: 130, y: 100 },
      { t: 1100, x: 250, y: 100 },
      { t: 1200, x: 400, y: 100 },
    ])

    expect(cursorAt([move], 1100)).toEqual({ x: 250, y: 100 })
    expect(cursorAt([move], 1150)).toEqual({ x: 250, y: 100 })
  })

  it('should hold the last sent point once the glide has ended', () => {
    const move = sentMove([
      { t: 1000, x: 130, y: 100 },
      { t: 1200, x: 400, y: 100 },
    ])

    expect(cursorAt([move], 5000)).toEqual({ x: 400, y: 100 })
  })

  it('should draw a point stamped a rounding error past the frame it was sent in', () => {
    // A stage clock summing frame lengths lands past a reader's frame time.
    const move = sentMove([
      { t: 1000, x: 130, y: 100 },
      { t: 1733.3333333333335, x: 250, y: 100 },
    ])

    expect(cursorAt([move], 1733.333333333333)).toEqual({ x: 250, y: 100 })
  })

  it('should hold a point a slow page skipped frames after', () => {
    const move = sentMove([
      { t: 1000, x: 160, y: 100 },
      { t: 1250, x: 400, y: 100 },
    ])

    expect(cursorAt([move], 1125)).toEqual({ x: 160, y: 100 })
  })

  it('should read the eased path off a move an older log wrote with no points', () => {
    const move: LogEvent = {
      t: 1000,
      kind: 'move',
      from: FROM,
      to: TO,
      ms: 300,
    }

    expect(cursorAt([move], 1000)).toEqual(FROM)
    expect(cursorAt([move], 1150)).toEqual({ x: 250, y: 100 })
    expect(cursorAt([move], 1300)).toEqual(TO)
  })

  it('should rest at the start point before the first move', () => {
    const move = sentMove([{ t: 1000, x: 130, y: 100 }])

    expect(cursorAt([move], 500)).toEqual(START)
  })

  it("should rest at a smaller window's center when given its start", () => {
    const move = sentMove([{ t: 1000, x: 130, y: 100 }])

    expect(cursorAt([move], 500, startOf({ width: 800, height: 600 }))).toEqual(
      { x: 400, y: 300 },
    )
  })
})

describe('startOf', () => {
  it('should place the default window start at 960, 540', () => {
    expect(startOf({ width: 1920, height: 1080 })).toEqual({ x: 960, y: 540 })
  })

  it("should place a smaller window's start at its own center", () => {
    expect(startOf({ width: 800, height: 600 })).toEqual({ x: 400, y: 300 })
  })
})

describe('clipSize', () => {
  const NARROW = { width: 800, height: 600 }

  it('should film a stepped window at twice its size by default', () => {
    expect(clipSize('step', NARROW)).toEqual({ width: 1600, height: 1200 })
  })

  it('should film a stepped window at its size at device scale 1', () => {
    expect(clipSize('step', NARROW, 1)).toEqual({ width: 800, height: 600 })
  })

  it('should film a screencast at the window whatever the scale', () => {
    expect(clipSize('screencast', NARROW, 2)).toEqual({
      width: 800,
      height: 600,
    })
  })

  it('should keep the default window at the sizes filmed before', () => {
    expect(clipSize('step', VIEWPORT)).toEqual({ width: 3840, height: 2160 })
    expect(clipSize('screencast', VIEWPORT)).toEqual({
      width: 1920,
      height: 1080,
    })
  })
})

describe('clipMismatch', () => {
  it('should report nothing when the clip matches its route', () => {
    expect(
      clipMismatch(
        { width: 3840, height: 2160 },
        { width: 3840, height: 2160 },
      ),
    ).toBeUndefined()
  })

  it('should name both sizes when the clip came out smaller', () => {
    expect(
      clipMismatch({ width: 1920, height: 1080 }, { width: 800, height: 600 }),
    ).toBe('the clip measured 800x600, not the 1920x1080 its route films at')
  })

  it('should report a clip larger on one side only', () => {
    expect(
      clipMismatch(
        { width: 1920, height: 1080 },
        { width: 1920, height: 1200 },
      ),
    ).toContain('1920x1200')
  })
})
