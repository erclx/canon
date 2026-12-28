import { describe, expect, it } from 'vitest'
import { carryMarkerLines, placeReelBlock, renderReelBlock } from '@/pr/body'
import { bodyDensity } from '@/labels/density'
import { UI_PASS_MARKER } from '@/pr/tick'

const PASS = `- [x] UI pass, 2 of 2 boxes passed at \`abc1234\` ${UI_PASS_MARKER}`
const MEMBERS = '- Fan-in members: `feat/a`, `feat/b`'

const body = (...lines: string[]): string => `${lines.join('\n')}\n`

describe('carryMarkerLines', () => {
  it('should pass a file through when the live body carries no marker line', () => {
    const file = body(
      '## Summary',
      '',
      '- x',
      '',
      '## Testing',
      '',
      '- [x] ran',
    )

    const result = carryMarkerLines(body('## Summary', '', '- old'), file)

    expect(result).toEqual({ kind: 'composed', body: file, carried: [] })
  })

  describe('the UI pass line', () => {
    const live = body(
      '## Summary',
      '',
      '- old',
      '',
      '## Testing',
      '',
      '- [x] ran',
      PASS,
      '',
      '## For the reviewer',
      '',
      '- look',
    )

    it('should carry a dropped line to the end of the file ## Testing', () => {
      const file = body(
        '## Summary',
        '',
        '- new',
        '',
        '## Testing',
        '',
        '- [x] ran',
        '- [x] ran again',
        '',
        '## For the reviewer',
        '',
        '- look',
      )

      const result = carryMarkerLines(live, file)

      expect(result).toEqual({
        kind: 'composed',
        body: body(
          '## Summary',
          '',
          '- new',
          '',
          '## Testing',
          '',
          '- [x] ran',
          '- [x] ran again',
          PASS,
          '',
          '## For the reviewer',
          '',
          '- look',
        ),
        carried: ['ui-pass'],
      })
    })

    it('should carry a dropped line above the fold a rewrite put its passed checks in', () => {
      const fold = [
        '<details>',
        '<summary>2 checks passed</summary>',
        '',
        '- [x] ran',
        '- [x] ran again',
        '',
        '</details>',
      ]
      const rest = ['', '## For the reviewer', '', '- look']

      const result = carryMarkerLines(
        live,
        body('## Testing', '', ...fold, ...rest),
      )

      expect(result).toEqual({
        kind: 'composed',
        body: body('## Testing', '', PASS, '', ...fold, ...rest),
        carried: ['ui-pass'],
      })
    })

    it('should create ## Testing ahead of ## For the reviewer, never at the top, when the file lacks it', () => {
      const file = body(
        '## Summary',
        '',
        '- new',
        '',
        '## For the reviewer',
        '',
        '- look',
      )

      const result = carryMarkerLines(live, file)

      expect(result.kind === 'composed' && result.body).toBe(
        body(
          '## Summary',
          '',
          '- new',
          '',
          '## Testing',
          '',
          PASS,
          '',
          '## For the reviewer',
          '',
          '- look',
        ),
      )
    })

    it('should accept a file carrying the live line unchanged', () => {
      const file = body('## Testing', '', PASS)

      const result = carryMarkerLines(live, file)

      expect(result).toEqual({ kind: 'composed', body: file, carried: [] })
    })

    it('should refuse a file whose line differs by one character', () => {
      const file = body('## Testing', '', PASS.replace('abc1234', 'abc1235'))

      const result = carryMarkerLines(live, file)

      expect(result).toEqual({
        kind: 'refused',
        reason: 'marker-edited',
        markers: ['ui-pass'],
      })
    })

    it('should refuse a file adding a line the live body lacks, since only a tick writes it', () => {
      const result = carryMarkerLines(
        body('## Summary'),
        body('## Testing', '', PASS),
      )

      expect(result).toEqual({
        kind: 'refused',
        reason: 'marker-edited',
        markers: ['ui-pass'],
      })
    })
  })

  describe('the member line', () => {
    const live = body(
      '## Summary',
      '',
      '- old',
      MEMBERS,
      '',
      '## Testing',
      '',
      '- [x] ran',
    )

    it('should carry a dropped line to the end of its live heading in the file', () => {
      const file = body(
        '## Summary',
        '',
        '- new',
        '',
        '## Testing',
        '',
        '- [x] ran',
      )

      const result = carryMarkerLines(live, file)

      expect(result).toEqual({
        kind: 'composed',
        body: body(
          '## Summary',
          '',
          '- new',
          MEMBERS,
          '',
          '## Testing',
          '',
          '- [x] ran',
        ),
        carried: ['fan-in-members'],
      })
    })

    it('should append the line at the end when the file lacks its live heading', () => {
      const file = body('## Testing', '', '- [x] ran')

      const result = carryMarkerLines(live, file)

      expect(result.kind === 'composed' && result.body).toBe(
        body('## Testing', '', '- [x] ran', '', MEMBERS),
      )
    })

    it('should accept a file carrying the live line unchanged', () => {
      const file = body('## Summary', '', MEMBERS)

      expect(carryMarkerLines(live, file)).toEqual({
        kind: 'composed',
        body: file,
        carried: [],
      })
    })

    it('should refuse a file naming another member', () => {
      const file = body('## Summary', '', '- Fan-in members: `feat/a`')

      expect(carryMarkerLines(live, file)).toEqual({
        kind: 'refused',
        reason: 'marker-edited',
        markers: ['fan-in-members'],
      })
    })

    it('should accept a file adding a member line the live body lacks, since the integrator writes it', () => {
      const file = body('## Summary', '', MEMBERS)

      expect(carryMarkerLines(body('## Summary'), file)).toEqual({
        kind: 'composed',
        body: file,
        carried: [],
      })
    })
  })

  it('should carry both lines at once', () => {
    const live = body('## Summary', '', MEMBERS, '', '## Testing', '', PASS)
    const file = body(
      '## Summary',
      '',
      '- new',
      '',
      '## Testing',
      '',
      '- [x] ran',
    )

    const result = carryMarkerLines(live, file)

    expect(result).toEqual({
      kind: 'composed',
      body: body(
        '## Summary',
        '',
        '- new',
        MEMBERS,
        '',
        '## Testing',
        '',
        '- [x] ran',
        PASS,
      ),
      carried: ['ui-pass', 'fan-in-members'],
    })
  })
})

const EVIDENCE = 'https://github.com/o/r/pull/7#issuecomment-99'
const FRAMES = 'https://github.com/o/r/blob/canon/frames/pr-7/abc1234'
const REEL = {
  link: `${FRAMES}/reel-1280.webp?raw=true`,
  head: 'abc1234',
  width: 1280,
}
const NARROW_REEL = {
  link: `${FRAMES}/reel-390.webp?raw=true`,
  head: 'abc1234',
  width: 390,
}
const TABLET_REEL = {
  link: `${FRAMES}/reel-768.webp?raw=true`,
  head: 'abc1234',
  width: 768,
}
const BLOCK = renderReelBlock([REEL], EVIDENCE)
const NEWER = renderReelBlock([{ ...REEL, head: 'def5678' }], EVIDENCE)

describe('renderReelBlock', () => {
  it('should play a lone reel over a link to Evidence', () => {
    expect(BLOCK).toBe(
      [
        '<!-- pr-reel:start -->',
        '',
        `<img src="${REEL.link}" width="960" alt="reel at 1280, filmed at abc1234">`,
        '',
        `[Screenshots and checks](${EVIDENCE})`,
        '',
        '<!-- pr-reel:end -->',
      ].join('\n'),
    )
  })

  it('should play the widest reel and fold the rest under their widths', () => {
    const [open = '', ...folds] = renderReelBlock(
      [NARROW_REEL, REEL, TABLET_REEL],
      EVIDENCE,
    ).split('<details>')

    expect(open).toContain(REEL.link)
    expect(folds).toEqual([
      expect.stringContaining('<summary>Reel at 768</summary>'),
      expect.stringContaining('<summary>Reel at 390</summary>'),
    ])
    expect(folds[0]).toContain(TABLET_REEL.link)
  })

  it('should play the phone reel when no wider one was filmed', () => {
    const block = renderReelBlock([NARROW_REEL], EVIDENCE)

    expect(block).toContain(NARROW_REEL.link)
    expect(block).not.toContain('<details>')
  })
})

describe('placeReelBlock', () => {
  const SUMMARY = ['## Summary', '', 'Add it.', '', 'Closes #4']
  const CHANGES = ['## Key changes', '', '- Add `src/a.ts`.']

  it('should make an Outcome after Summary when there is none', () => {
    expect(placeReelBlock(body(...SUMMARY, '', ...CHANGES), BLOCK)).toBe(
      body(...SUMMARY, '', '## Outcome', '', BLOCK, '', ...CHANGES),
    )
  })

  it('should end a body that holds a Summary alone', () => {
    expect(placeReelBlock(body(...SUMMARY), BLOCK)).toBe(
      body(...SUMMARY, '', '## Outcome', '', BLOCK),
    )
  })

  it('should go first in an Outcome of its own and keep the text below', () => {
    const outcome = 'The record gains a field.'

    expect(
      placeReelBlock(
        body(...SUMMARY, '', '## Outcome', '', outcome, '', ...CHANGES),
        BLOCK,
      ),
    ).toBe(
      body(
        ...SUMMARY,
        '',
        '## Outcome',
        '',
        BLOCK,
        '',
        outcome,
        '',
        ...CHANGES,
      ),
    )
  })

  it('should pass over a heading a fenced example quotes', () => {
    const fence = ['```markdown', '## Outcome', '```']
    const placed = placeReelBlock(
      body('## Summary', '', ...fence, '', ...CHANGES),
      BLOCK,
    )

    expect(placed).toBe(
      body(
        '## Summary',
        '',
        ...fence,
        '',
        '## Outcome',
        '',
        BLOCK,
        '',
        ...CHANGES,
      ),
    )
  })

  it('should replace the block where it stands and touch nothing else', () => {
    const text = (block: string): string =>
      body(...SUMMARY, '', '## Outcome', '', block, '', 'Text.', '', ...CHANGES)

    expect(placeReelBlock(text(BLOCK), NEWER)).toBe(text(NEWER))
  })

  it('should leave the text after a stray opening marker alone', () => {
    const live = body(
      ...SUMMARY,
      '',
      '## Outcome',
      '',
      '<!-- pr-reel:start -->',
      '',
      'Kept.',
      '',
      BLOCK,
    )

    expect(placeReelBlock(live, NEWER)).toBe(live.replace(BLOCK, NEWER))
  })

  it('should draw no density finding on the page', () => {
    const placed = placeReelBlock(
      body(...SUMMARY, '', ...CHANGES),
      renderReelBlock([REEL, NARROW_REEL], EVIDENCE),
    )

    expect(bodyDensity(placed)).toEqual([])
  })
})

describe('the reel block across a rewrite', () => {
  const file = body('## Summary', '', '- new', '', '## Key changes', '', '- y')
  const live = placeReelBlock(file.replace('- new', '- old'), BLOCK)

  it('should carry a block the file left out', () => {
    expect(carryMarkerLines(live, file)).toEqual({
      kind: 'composed',
      body: placeReelBlock(file, BLOCK),
      carried: ['reel'],
    })
  })

  it('should pass a file that copied the block unchanged', () => {
    const copied = placeReelBlock(file, BLOCK)

    expect(carryMarkerLines(live, copied)).toEqual({
      kind: 'composed',
      body: copied,
      carried: [],
    })
  })

  it.each([
    ['holds an older copy', live, placeReelBlock(file, NEWER)],
    ['writes one the live body lacks', file, placeReelBlock(file, BLOCK)],
    [
      'holds the block twice',
      live,
      `${placeReelBlock(file, BLOCK)}\n${BLOCK}\n`,
    ],
    [
      'cuts the closing marker off',
      live,
      placeReelBlock(file, BLOCK).replace('<!-- pr-reel:end -->', ''),
    ],
  ])('should refuse a file that %s', (_, liveBody, next) => {
    expect(carryMarkerLines(liveBody, next)).toEqual({
      kind: 'refused',
      reason: 'marker-edited',
      markers: ['reel'],
    })
  })

  it('should pass a file that quotes the markers in a fence', () => {
    const quoted = `${file}\n\`\`\`markdown\n<!-- pr-reel:start -->\n\`\`\`\n`

    expect(carryMarkerLines(file, quoted)).toMatchObject({ kind: 'composed' })
  })
})
