import { describe, expect, it } from 'vitest'
import {
  driveLogStructure,
  groundworkStructure,
  intakeSpill,
  intakeStructure,
  planStructure,
  structureFindings,
} from '@/records/structure'

function criteria(text: string): string[] {
  return structureFindings(text).map((entry) => entry.criterion)
}

function bullets(count: number, prefix = ''): string[] {
  return Array.from({ length: count }, (_, i) => `- ${prefix}item ${i + 1}`)
}

describe('structureFindings', () => {
  it('should report S1 on a bold label standing alone as a section', () => {
    const text = [
      '# Feature: A',
      '',
      '**Files to touch:**',
      '',
      '- `a.ts`: x',
    ].join('\n')

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S1', line: 3 },
    ])
  })

  it('should not report S1 on an H2 section', () => {
    const text = [
      '# Feature: A',
      '',
      '## Files to touch',
      '',
      '- `a.ts`: x',
    ].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should report S1 on the bold section alone in a plan mixing spellings', () => {
    const text = [
      '# Feature: A',
      '',
      '## Summary',
      '',
      '- Goal: one',
      '',
      '**Risks:**',
      '',
      '- One risk',
    ].join('\n')

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S1', line: 7 },
    ])
  })

  it('should report S2 on a section past 5 plain bullets', () => {
    const text = ['## Risks', '', ...bullets(6)].join('\n')

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S2', line: 3 },
    ])
  })

  it('should not report S2 on a section of exactly 5 plain bullets', () => {
    const text = ['## Risks', '', ...bullets(5)].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should exempt a run of 7 labeled field bullets from S2', () => {
    const text = ['## Fields', '', ...bullets(7, '**Field:** ')].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should report S3 on an H3 opening straight onto bullets', () => {
    const text = ['## Files to touch', '', '### Area', '', '- `a.ts`: x'].join(
      '\n',
    )

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S3', line: 3 },
    ])
  })

  it('should not report S3 on an H3 opening with a lead sentence', () => {
    const text = [
      '## Files to touch',
      '',
      '### Area',
      '',
      'These share one reason.',
      '',
      '- `a.ts`: x',
    ].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should report S4 on a bullet past 200 characters', () => {
    const text = ['## Risks', '', `- ${'a'.repeat(201)}`].join('\n')

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S4', line: 3 },
    ])
  })

  it('should not report S4 on a bullet of exactly 200 characters', () => {
    const text = ['## Risks', '', `- ${'a'.repeat(200)}`].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should report S5 on an H4', () => {
    const text = ['## Risks', '', '#### Deep', '', 'Prose.'].join('\n')

    expect(criteria(text)).toEqual(['S5'])
  })

  it('should stay silent on a plan with no H3 and four bullets per section', () => {
    const text = [
      '# Feature: A',
      '',
      '## Summary',
      '',
      ...bullets(4),
      '',
      '## Risks',
      '',
      ...bullets(4),
    ].join('\n')

    expect(criteria(text)).toEqual([])
  })

  it('should number lines against the whole file when frontmatter leads it', () => {
    const text = ['---', 'title: A', '---', '', '**Risks:**'].join('\n')

    expect(structureFindings(text)).toMatchObject([
      { criterion: 'S1', line: 5 },
    ])
  })

  it('should read a section marker inside a fence as an example', () => {
    const text = ['## Example', '', '```markdown', '**Risks:**', '```'].join(
      '\n',
    )

    expect(criteria(text)).toEqual([])
  })

  it('should report every section of an old bold-label plan under S1 alone', () => {
    const text = [
      '# Feature: Old',
      '',
      '## Summary',
      '',
      '- Goal: one',
      '',
      '**Files to touch:**',
      '',
      '- `a.ts`: x',
      '',
      '**Verification:**',
      '',
      '- `bun test`',
    ].join('\n')

    expect(criteria(text)).toEqual(['S1', 'S1'])
  })
})

describe('intakeSpill', () => {
  it('should report a field ending on a colon with nested bullets', () => {
    const text = [
      '### 1. `review/` holds seven kinds',
      '',
      '- **Problem:** What each one is and who writes it:',
      '  - `branch/`: reports from review-branch.',
      '  - `feedback/`: reports about the toolkit.',
      '  - `memory/`: receipts.',
      '  - `evidence/`: screenshots.',
      '  - `design/`: previews.',
      '- **Fix:** Keep `review/` for reviews.',
      '- **Worth it:** Yes.',
      '- **You:**',
    ].join('\n')

    expect(intakeSpill(text)).toMatchObject([
      { criterion: 'intake-spill', line: 4 },
    ])
  })

  it('should name the field and the item the spill sits under', () => {
    const text = ['### 3a. Split', '', '- **Problem:** A:', '  - nested'].join(
      '\n',
    )

    expect(intakeSpill(text)[0].message).toContain(
      'the Problem field of item 3a',
    )
  })

  it('should report a paragraph trailing the last field', () => {
    const text = [
      '### 1. Item',
      '',
      '- **Problem:** One line.',
      '- **You:** ok',
      '',
      '**Earlier answers this reverses:** intake 40.',
    ].join('\n')

    expect(intakeSpill(text)).toMatchObject([{ line: 6 }])
  })

  it('should stay silent on an item whose every field sits on its line', () => {
    const text = [
      '### 1. Item',
      '',
      '- **Problem:** One line.',
      '- **Fix:** One change.',
      '- **Worth it:** Yes.',
      '- **You:**',
    ].join('\n')

    expect(intakeSpill(text)).toEqual([])
  })

  it('should leave prose under a non-item heading alone', () => {
    const text = ['## Cluster', '', 'Lead prose for the cluster.'].join('\n')

    expect(intakeSpill(text)).toEqual([])
  })
})

describe('driveLogStructure', () => {
  const lead = ['## 01. Finding', '', '`minor` · operator · developer', '']

  it('should exempt a long labeled field from S4', () => {
    const text = [...lead, `- **Saw:** ${'a'.repeat(300)}`].join('\n')

    expect(driveLogStructure(text)).toEqual([])
  })

  it('should still report S4 on a long bullet with no bold label', () => {
    const text = [...lead, `- Saw: ${'a'.repeat(300)}`].join('\n')

    expect(driveLogStructure(text)).toMatchObject([
      { criterion: 'S4', line: 5 },
    ])
  })

  it('should add no intake-spill entry under a field', () => {
    const text = [
      ...lead,
      '- **Saw:** the frame',
      '',
      'A trailing paragraph.',
    ].join('\n')

    expect(driveLogStructure(text)).toEqual([])
  })

  it('should still report S3 on an H3 with no lead', () => {
    const text = ['### Notes', '', '- one'].join('\n')

    expect(driveLogStructure(text).map((entry) => entry.criterion)).toEqual([
      'S3',
    ])
  })
})

describe('intakeStructure', () => {
  it('should exempt an item heading from S3 and a long field from S4', () => {
    const text = [
      '## Cluster',
      '',
      'Lead.',
      '',
      '### 1. Item',
      '',
      `- **Problem:** ${'a'.repeat(250)}`,
      '- **You:**',
    ].join('\n')

    expect(intakeStructure(text)).toEqual([])
  })

  it('should still report S2 on 6 plain bullets', () => {
    const text = ['## Notes', '', ...bullets(6)].join('\n')

    expect(intakeStructure(text).map((entry) => entry.criterion)).toEqual([
      'S2',
    ])
  })

  it('should still report S3 on an H3 that is not an item', () => {
    const text = ['### Notes', '', '- one'].join('\n')

    expect(intakeStructure(text).map((entry) => entry.criterion)).toEqual([
      'S3',
    ])
  })
})

describe('groundworkStructure', () => {
  const lead = ['## Open questions', '', '1. A question']

  it('should exempt a long nested bold lean from S4', () => {
    const text = [...lead, `   - **Leaning:** ${'a'.repeat(300)}`].join('\n')

    expect(groundworkStructure(text)).toEqual([])
  })

  it('should still report S4 on a long nested lean with no bold label', () => {
    const text = [...lead, `   - Leaning: ${'a'.repeat(300)}`].join('\n')

    expect(groundworkStructure(text).map((entry) => entry.criterion)).toEqual([
      'S4',
    ])
  })

  it('should still report S4 on a long bold bullet that is not a lean', () => {
    const text = [...lead, `   - **Evidence:** ${'a'.repeat(300)}`].join('\n')

    expect(groundworkStructure(text).map((entry) => entry.criterion)).toEqual([
      'S4',
    ])
  })

  it('should exempt a long bold falsifier from S4', () => {
    const text = [...lead, `   - **Overturned by:** ${'a'.repeat(300)}`].join(
      '\n',
    )

    expect(groundworkStructure(text)).toEqual([])
  })

  it('should exempt a method bullet whose command sits in a code span', () => {
    const text = `- **Method:** \`${'x'.repeat(250)}\`, 3 runs`

    expect(groundworkStructure(text)).toEqual([])
  })

  it('should still report S4 on a long plain bullet', () => {
    const text = [...lead, `- ${'a'.repeat(300)}`].join('\n')

    expect(groundworkStructure(text).map((entry) => entry.criterion)).toEqual([
      'S4',
    ])
  })
})

describe('planStructure', () => {
  const path = `src/${'deep/'.repeat(30)}file.ts`

  it('should pass a long path with a short reason', () => {
    expect(planStructure(`- \`${path}\`: add the filter`)).toEqual([])
  })

  it('should still report S4 on a long prose bullet', () => {
    expect(
      planStructure(`- ${'word '.repeat(50)}`).map((e) => e.criterion),
    ).toEqual(['S4'])
  })

  it('should pass a bullet that is all code span', () => {
    expect(planStructure(`- \`${'x'.repeat(250)}\``)).toEqual([])
  })

  it('should measure a bullet with an unclosed span whole', () => {
    expect(
      planStructure(`- \`${'x'.repeat(250)}`).map((e) => e.criterion),
    ).toEqual(['S4'])
  })

  it('should pair a double-backtick span by run length', () => {
    expect(planStructure(`- \`\`a \` ${'b'.repeat(250)}\`\`: short`)).toEqual(
      [],
    )
  })

  it('should hold a Suggested line to the limit on its prose', () => {
    expect(
      planStructure(`1. Q\n   - Suggested: ${'word '.repeat(50)}`).map(
        (e) => e.criterion,
      ),
    ).toEqual(['S4'])
  })

  it('should pass a run of 8 plain bullets', () => {
    expect(planStructure(['## Risks', '', ...bullets(8)].join('\n'))).toEqual(
      [],
    )
  })

  it('should report S2 naming 8 on a run of 9 plain bullets', () => {
    const [entry] = planStructure(['## Risks', '', ...bullets(9)].join('\n'))

    expect(entry).toMatchObject({ criterion: 'S2', line: 3 })
    expect(entry.message).toContain('more than 8')
  })
})
