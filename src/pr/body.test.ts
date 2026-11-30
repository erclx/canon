import { describe, expect, it } from 'vitest'
import { carryMarkerLines } from '@/pr/body'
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
