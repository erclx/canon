import { describe, expect, it } from 'vitest'

import {
  findEvidenceChecklist,
  readChecklistBoxes,
  renderEvidenceBody,
} from '@/pr/evidence'
import {
  countTicksAtHead,
  readUiPassHead,
  tickBoxes,
  tickCarryOf,
  uiPassLine,
  writeUiPassLine,
} from '@/pr/tick'

const HEAD = 'abcdef1234567890'

const CHECKLIST = [
  '- [ ] hero settles',
  '- [ ] nav wraps',
  '- [ ] calm (taste)',
].join('\n')

function bodyWith(checklist: string | undefined): string {
  return renderEvidenceBody([], 'o/r', 'aaaa000', HEAD, checklist)
}

function readBoxes(body: string) {
  return readChecklistBoxes(findEvidenceChecklist([{ body }]) ?? '')
}

describe('tickBoxes folding the checks', () => {
  const FOLD = [
    'Nothing needs your eyes. Every check passed at `abcdef1`.',
    '',
    '<details>',
    '<summary>Checks (2)</summary>',
    '',
    '<!-- pr-checklist:start -->',
    '- [x] hero settles · passed at `abcdef1`',
    '- [x] nav wraps · passed at `abcdef1`',
    '<!-- pr-checklist:end -->',
    '',
    '</details>',
  ].join('\n')
  const DRIVEN = '- [ ] hero settles\n- [ ] nav wraps'

  function tick(body: string, numbers: number[], head = HEAD): string {
    const result = tickBoxes(body, numbers, head)
    if (result.kind !== 'ticked') throw new Error('expected a tick')
    return result.body
  }

  it('should fold the list once the last box passes', () => {
    const partly = tick(bodyWith(DRIVEN), [1])
    const whole = tick(partly, [2])

    expect(partly).not.toContain('<details>')
    expect(whole).toContain(FOLD)
  })

  it('should keep the boxes readable and the fold single on a repeat at a later tip', () => {
    const later = tick(tick(bodyWith(DRIVEN), [1, 2]), [1, 2], '9999999888')

    expect(later.match(/<details>/g)).toHaveLength(1)
    expect(later).toContain('Every check passed at `9999999`.')
    expect(readBoxes(later).map((box) => box.stamp)).toEqual([
      '9999999',
      '9999999',
    ])
  })

  it('should keep the list open while a taste box waits on the operator', () => {
    expect(tick(bodyWith(CHECKLIST), [1, 2])).not.toContain('<details>')
  })

  it('should keep the list open while a driven box was only ticked by hand', () => {
    const byHand = bodyWith('- [x] hero settles\n- [ ] nav wraps')

    expect(tick(byHand, [2])).not.toContain('<details>')
  })

  it('should fold once the operator has ticked the taste box by hand', () => {
    const judged = bodyWith('- [ ] hero settles\n- [x] calm (taste)')

    expect(tick(judged, [1])).toContain('<summary>Checks (2)</summary>')
  })

  it('should open the list again when a box still names an older head', () => {
    const folded = tick(bodyWith(DRIVEN), [1, 2])

    const body = tick(folded, [1], '9999999888')

    expect(body).not.toContain('<details>')
    expect(body).not.toContain('Nothing needs your eyes')
  })
})

describe('tickBoxes', () => {
  it('should tick and stamp the named boxes only', () => {
    const result = tickBoxes(bodyWith(CHECKLIST), [2], HEAD)

    expect(result.kind).toBe('ticked')
    if (result.kind !== 'ticked') return
    expect(result.body).toContain('- [ ] hero settles\n')
    expect(result.body).toContain('- [x] nav wraps · passed at `abcdef1`\n')
  })

  it('should leave every line outside the named box as it was', () => {
    const body = bodyWith(CHECKLIST)
    const result = tickBoxes(body, [1], HEAD)

    expect(result.kind).toBe('ticked')
    if (result.kind !== 'ticked') return
    const changed = result.body
      .split('\n')
      .filter((line, index) => line !== body.split('\n')[index])
    expect(changed).toEqual(['- [x] hero settles · passed at `abcdef1`'])
  })

  it('should return the same body when a box is ticked twice at one head', () => {
    const once = tickBoxes(bodyWith(CHECKLIST), [1], HEAD)
    if (once.kind !== 'ticked') throw new Error('expected a tick')

    expect(tickBoxes(once.body, [1], HEAD)).toEqual(once)
  })

  it('should restamp a box ticked at an earlier head', () => {
    const once = tickBoxes(bodyWith(CHECKLIST), [1], '1111111aaaa')
    if (once.kind !== 'ticked') throw new Error('expected a tick')
    const again = tickBoxes(once.body, [1], HEAD)

    expect(again.kind === 'ticked' && again.body).toContain(
      '- [x] hero settles · passed at `abcdef1`',
    )
  })

  it('should refuse a box past the end of the checklist', () => {
    expect(tickBoxes(bodyWith(CHECKLIST), [4], HEAD)).toEqual({
      kind: 'refused',
      reason: 'no-box',
    })
  })

  it('should refuse a taste box named among passed ones', () => {
    expect(tickBoxes(bodyWith(CHECKLIST), [1, 3], HEAD)).toEqual({
      kind: 'refused',
      reason: 'taste-box',
    })
  })

  it('should refuse a body with no checklist', () => {
    expect(tickBoxes(bodyWith(undefined), [1], HEAD)).toEqual({
      kind: 'refused',
      reason: 'no-checklist',
    })
  })
})

describe('tickCarryOf', () => {
  it('should tick at the tip across a rebase that left the branch diff equal', () => {
    const decision = tickCarryOf({
      kind: 'carried',
      carriedFrom: HEAD,
      carriedAcross: 'rebase',
    })

    expect(decision).toEqual({
      kind: 'ticks',
      carriedFrom: HEAD,
      carriedAcross: 'rebase',
    })
  })

  it('should tick a head that is the tip with nothing carried', () => {
    expect(tickCarryOf({ kind: 'covered' })).toEqual({ kind: 'ticks' })
  })

  it('should owe a redrive on a rebase that changed a driven path', () => {
    const decision = tickCarryOf({
      kind: 'moved',
      drivenPaths: ['src/App.tsx'],
    })

    expect(decision).toEqual({
      kind: 'refused',
      reason: 'redrive-owed',
      drivenPaths: ['src/App.tsx'],
    })
  })

  it.each(['behind', 'failed'] as const)(
    'should refuse stale-head when the carry reads %s',
    (kind) => {
      expect(tickCarryOf({ kind })).toEqual({
        kind: 'refused',
        reason: 'stale-head',
      })
    },
  )
})

describe('countTicksAtHead', () => {
  it('should count only driven boxes stamped at the tip', () => {
    const first = tickBoxes(bodyWith(CHECKLIST), [1], '1111111aaaa')
    if (first.kind !== 'ticked') throw new Error('expected a tick')
    const both = tickBoxes(first.body, [2], HEAD)
    if (both.kind !== 'ticked') throw new Error('expected a tick')

    expect(countTicksAtHead(readBoxes(both.body), HEAD)).toBe(1)
  })

  it('should not count a tick nothing stamped', () => {
    const body = bodyWith(
      ['- [x] hero settles', '- [ ] nav wraps', '- [ ] calm (taste)'].join(
        '\n',
      ),
    )

    expect(countTicksAtHead(readBoxes(body), HEAD)).toBe(0)
  })

  it('should leave a taste box out of the count', () => {
    const body = bodyWith(
      [
        `- [x] hero settles · passed at \`abcdef1\``,
        `- [x] calm (taste) · passed at \`abcdef1\``,
      ].join('\n'),
    )

    expect(countTicksAtHead(readBoxes(body), HEAD)).toBe(1)
  })
})

const PASSED = {
  kind: 'passed',
  passed: 17,
  total: 17,
  taste: 1,
  head: HEAD,
} as const

const LINE_17 =
  '- [x] UI pass, 17 of 17 boxes passed at `abcdef1`, 1 taste box left to the operator <!-- pr-ui-pass -->'

describe('uiPassLine', () => {
  it('should tick a pass where every driven box passed and count taste apart', () => {
    expect(uiPassLine(PASSED)).toBe(LINE_17)
  })

  it('should leave a partial pass unchecked so a failed box never reads as done', () => {
    expect(uiPassLine({ ...PASSED, passed: 16 })).toBe(
      '- [ ] UI pass, 16 of 17 boxes passed at `abcdef1`, 1 taste box left to the operator <!-- pr-ui-pass -->',
    )
  })

  it('should say so when every box is a taste box rather than 0 of N passed', () => {
    expect(uiPassLine({ ...PASSED, passed: 0, total: 0, taste: 2 })).toBe(
      '- [ ] UI pass, no box a driver can run, 2 taste boxes left to the operator at `abcdef1` <!-- pr-ui-pass -->',
    )
  })

  it('should omit the taste clause when no box is a taste box', () => {
    expect(uiPassLine({ ...PASSED, taste: 0 })).toBe(
      '- [x] UI pass, 17 of 17 boxes passed at `abcdef1` <!-- pr-ui-pass -->',
    )
  })

  it('should name the new head on an unchecked reset', () => {
    expect(uiPassLine({ kind: 'reset', head: HEAD })).toBe(
      '- [ ] UI pass, not run at `abcdef1` <!-- pr-ui-pass -->',
    )
  })
})

describe('writeUiPassLine', () => {
  const BODY = [
    '## Summary',
    '',
    '- did it',
    '',
    '## Testing',
    '',
    '- [x] bun test passes, 4 tests',
    '',
    '## For the reviewer',
    '',
    '- look here',
    '',
  ].join('\n')

  it('should insert the line at the end of Testing', () => {
    expect(writeUiPassLine(BODY, PASSED)).toBe(
      BODY.replace(
        '- [x] bun test passes, 4 tests\n',
        `- [x] bun test passes, 4 tests\n${LINE_17}\n`,
      ),
    )
  })

  it('should rewrite the marked line in place on a second tick', () => {
    const once = writeUiPassLine(BODY, { ...PASSED, passed: 16 })
    const twice = writeUiPassLine(once, PASSED)

    expect(twice).toBe(writeUiPassLine(BODY, PASSED))
    expect(twice.split('pr-ui-pass').length - 1).toBe(1)
  })

  it('should keep a hand edit made between two ticks', () => {
    const once = writeUiPassLine(BODY, PASSED)
    const edited = once.replace('- did it', '- did it, then more')

    expect(writeUiPassLine(edited, { kind: 'reset', head: HEAD })).toContain(
      '- did it, then more',
    )
  })

  it('should restore a deleted line at the end of Testing', () => {
    const deleted = writeUiPassLine(BODY, PASSED).replace(`${LINE_17}\n`, '')

    expect(writeUiPassLine(deleted, PASSED)).toBe(writeUiPassLine(BODY, PASSED))
  })

  it('should create Testing before For the reviewer when absent', () => {
    const body = [
      '## Summary',
      '',
      '- did it',
      '',
      '## For the reviewer',
      '',
      '- look',
      '',
    ].join('\n')

    expect(writeUiPassLine(body, PASSED)).toBe(
      [
        '## Summary',
        '',
        '- did it',
        '',
        '## Testing',
        '',
        LINE_17,
        '',
        '## For the reviewer',
        '',
        '- look',
        '',
      ].join('\n'),
    )
  })

  it('should create Testing ahead of a Key changes section that ends the body', () => {
    const keyChanges = '## Key changes\n\n- Add `src/a.ts`.\n'

    expect(
      writeUiPassLine(`## Summary\n\n- did it\n\n${keyChanges}`, PASSED),
    ).toBe(
      `## Summary\n\n- did it\n\n## Testing\n\n${LINE_17}\n\n${keyChanges}`,
    )
  })

  it('should append Testing when Key changes sits above a later section', () => {
    const body =
      '## Summary\n\n- did it\n\n## Key changes\n\n- Add it.\n\n## Technical context\n\nWhy.\n'

    expect(writeUiPassLine(body, PASSED)).toBe(
      `${body}\n## Testing\n\n${LINE_17}\n`,
    )
  })

  it('should append Testing when absent and no later section exists', () => {
    expect(writeUiPassLine('## Summary\n\n- did it\n', PASSED)).toBe(
      `## Summary\n\n- did it\n\n## Testing\n\n${LINE_17}\n`,
    )
  })

  it('should insert into a Testing section that ends the document', () => {
    expect(writeUiPassLine('## Testing\n\n- [x] ran it\n', PASSED)).toBe(
      `## Testing\n\n- [x] ran it\n${LINE_17}\n`,
    )
  })

  describe('over a body whose code block quotes a heading', () => {
    const quote = (heading: string): string =>
      `\`\`\`markdown\n${heading}\n\`\`\`\n`
    const SUMMARY = '## Summary\n\n- did it\n'
    const KEY_CHANGES = '## Key changes\n\n- Add it.\n'
    const MADE = `## Testing\n\n${LINE_17}\n`

    it('should pass over a Testing heading quoted above the real one', () => {
      const body = `${SUMMARY}\n## Outcome\n\n${quote('## Testing')}\n## Testing\n\n- [x] ran it\n`

      expect(writeUiPassLine(body, PASSED)).toBe(`${body}${LINE_17}\n`)
    })

    it('should end Testing past a section heading quoted inside it', () => {
      const testing = `## Testing\n\n- [x] ran it\n\n${quote('## Outcome')}`

      expect(writeUiPassLine(`${testing}\n${KEY_CHANGES}`, PASSED)).toBe(
        `${testing}${LINE_17}\n\n${KEY_CHANGES}`,
      )
    })

    it('should not create Testing at a quoted For the reviewer', () => {
      const body = `${SUMMARY}\n${quote('## For the reviewer')}`

      expect(writeUiPassLine(body, PASSED)).toBe(`${body}\n${MADE}`)
    })

    it('should create Testing ahead of a Key changes that quotes a heading', () => {
      const changes = `${KEY_CHANGES}\n${quote('## Outcome')}`

      expect(writeUiPassLine(`${SUMMARY}\n${changes}`, PASSED)).toBe(
        `${SUMMARY}\n${MADE}\n${changes}`,
      )
    })

    it('should create Testing when the only one is quoted', () => {
      const body = `${SUMMARY}\n## Outcome\n\n${quote('## Testing')}`

      expect(writeUiPassLine(body, PASSED)).toBe(`${body}\n${MADE}`)
    })
  })

  describe('over a Testing section that folds its passed checks', () => {
    const FOLD = [
      '<details>',
      '<summary>2 checks passed</summary>',
      '',
      '- [x] unit tests pass, 4 tests',
      '- [x] types pass',
      '',
      '</details>',
    ]
    const testing = (...lines: string[]): string =>
      [
        '## Testing',
        '',
        ...lines,
        '',
        '## Key changes',
        '',
        '- Add it.',
        '',
      ].join('\n')

    it('should insert the line after the open boxes and above the fold', () => {
      const open = '- [ ] phone check (operator, needs a phone)'

      expect(writeUiPassLine(testing(open, '', ...FOLD), PASSED)).toBe(
        testing(open, LINE_17, '', ...FOLD),
      )
    })

    it('should part the line from a fold that sits straight under the boxes', () => {
      const open = '- [ ] phone check (operator, needs a phone)'

      expect(writeUiPassLine(testing(open, ...FOLD), PASSED)).toBe(
        testing(open, LINE_17, '', ...FOLD),
      )
    })

    it('should keep a box whole when it wraps onto a second line', () => {
      const open = ['- [ ] phone check (operator,', '  needs a phone)']

      expect(writeUiPassLine(testing(...open, '', ...FOLD), PASSED)).toBe(
        testing(...open, LINE_17, '', ...FOLD),
      )
    })

    it('should open the section with the line when the fold is all it holds', () => {
      expect(writeUiPassLine(testing(...FOLD), PASSED)).toBe(
        testing(LINE_17, '', ...FOLD),
      )
    })

    it('should open the section with the line ahead of a declined run', () => {
      const declined = 'Not run: `npm run eval`, declined by the operator.'

      expect(writeUiPassLine(testing(declined, '', ...FOLD), PASSED)).toBe(
        testing(LINE_17, '', declined, '', ...FOLD),
      )
    })

    it('should move a line out of the fold when a push resets it', () => {
      const folded = FOLD.toSpliced(4, 0, LINE_17)

      const reset = writeUiPassLine(testing(...folded), {
        kind: 'reset',
        head: HEAD,
      })

      expect(reset).toBe(
        testing(uiPassLine({ kind: 'reset', head: HEAD }), '', ...FOLD),
      )
    })

    it('should move up a line an older tick left straight under the fold', () => {
      expect(writeUiPassLine(testing(...FOLD, LINE_17), PASSED)).toBe(
        testing(LINE_17, '', ...FOLD),
      )
    })

    it('should leave one blank line where a line stood alone', () => {
      const declined = 'Not run: `npm run eval`, declined by the operator.'

      expect(
        writeUiPassLine(testing(...FOLD, '', LINE_17, '', declined), PASSED),
      ).toBe(testing(LINE_17, '', ...FOLD, '', declined))
    })

    it('should rewrite a line already above the fold where it stands', () => {
      const body = testing(LINE_17, '- [ ] phone check', '', ...FOLD)

      expect(writeUiPassLine(body, PASSED)).toBe(body)
    })

    it('should keep the reason indented under the last box with its box', () => {
      const open = ['- [ ] phone check', '', '  It needs a phone.']

      expect(writeUiPassLine(testing(...open, '', ...FOLD), PASSED)).toBe(
        testing(...open, LINE_17, '', ...FOLD),
      )
    })

    it('should step past a fold indented under a box to the checks fold', () => {
      const open = [
        '- [ ] phone check',
        '',
        '  <details>',
        '  <summary>Steps</summary>',
        '',
        '  Open the app.',
        '',
        '  </details>',
      ]

      expect(writeUiPassLine(testing(...open, '', ...FOLD), PASSED)).toBe(
        testing(...open, LINE_17, '', ...FOLD),
      )
    })

    it.each([
      ['under Outcome', [LINE_17]],
      ['inside a fenced example', ['```markdown', LINE_17, '```']],
    ])('should move a line written %s down into Testing', (_, placed) => {
      const outcome = (...lines: string[]): string =>
        ['## Outcome', '', '- shows it', ...lines, '', ''].join('\n')

      expect(
        writeUiPassLine(`${outcome(...placed)}${testing(...FOLD)}`, PASSED),
      ).toBe(
        `${outcome(...placed.filter((row) => row !== LINE_17))}${testing(LINE_17, '', ...FOLD)}`,
      )
    })

    it('should not read a fold a fenced example quotes as the section folding', () => {
      const example = ['- [x] prints it', '', '```html', ...FOLD, '```']

      expect(writeUiPassLine(testing(...example), PASSED)).toBe(
        testing(...example, LINE_17),
      )
    })

    it('should not read a box a fenced example quotes as an open one', () => {
      const lines = ['```markdown', '- [ ] a box', '```', '', ...FOLD]

      expect(writeUiPassLine(testing(...lines), PASSED)).toBe(
        testing(LINE_17, '', ...lines),
      )
    })

    it('should ignore a fold in a later section', () => {
      const body = `## Testing\n\n- [x] ran it\n\n## Key changes\n\n${FOLD.join('\n')}\n`

      expect(writeUiPassLine(body, PASSED)).toBe(
        body.replace('- [x] ran it\n', `- [x] ran it\n${LINE_17}\n`),
      )
    })
  })
})

describe('readUiPassHead', () => {
  it('should read the head the marked line names', () => {
    expect(readUiPassHead(`x\n${LINE_17}\n`)).toBe('abcdef1')
  })

  it('should read nothing from a body with no marked line', () => {
    expect(readUiPassHead('## Testing\n\n- [x] ran it\n')).toBeUndefined()
  })
})
