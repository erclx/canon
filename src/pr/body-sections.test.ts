import { describe, expect, it } from 'vitest'
import { ALLOWED_HEADINGS } from '@/labels/sections'
import { readClaim, sortSections } from '@/pr/body-sections'

const body = (...lines: string[]) => lines.join('\n')

describe('sortSections', () => {
  it('should show the four sections and name the two carrying the argument', () => {
    const sorted = sortSections(
      ALLOWED_HEADINGS.map((heading) => `${heading}\n\ntext\n`).join('\n'),
    )

    expect(sorted).toEqual({
      sections: [
        { heading: 'Key changes', text: 'text' },
        { heading: 'Outcome', text: 'text' },
        { heading: 'Testing', text: 'text' },
        { heading: 'For the reviewer', text: 'text' },
      ],
      heldBack: ['Summary', 'Technical context'],
    })
  })

  it.each([
    ['backticks', '```'],
    ['tildes', '~~~'],
    ['a longer run', '````'],
  ])('should keep a heading fenced in %s inside its section', (_, fence) => {
    const fenced = body(
      `${fence}markdown`,
      '## Verdicts',
      '## Technical context',
      fence,
      '',
      'after the fence',
    )

    const sorted = sortSections(
      body('## Outcome', '', fenced, '', '## Testing'),
    )

    expect(sorted).toEqual({
      sections: [
        { heading: 'Outcome', text: fenced },
        { heading: 'Testing', text: '' },
      ],
      heldBack: [],
    })
  })

  it('should not start a shown section from a heading quoted in a held one', () => {
    const sorted = sortSections(
      body('## Summary', '```', '## Testing', 'secret', '```', 'secret'),
    )

    expect(sorted).toEqual({ sections: [], heldBack: ['Summary'] })
  })

  it('should keep a subheading inside its section', () => {
    const sorted = sortSections(body('## Outcome', '### Performance claims'))

    expect(sorted.sections).toEqual([
      { heading: 'Outcome', text: '### Performance claims' },
    ])
  })

  it('should hold back and name a heading outside the closed list', () => {
    const sorted = sortSections(body('## Why', 'secret', '## Testing', 'ran'))

    expect(sorted).toEqual({
      sections: [{ heading: 'Testing', text: 'ran' }],
      heldBack: ['Why'],
    })
  })

  it('should hold back and name text above the first heading', () => {
    const sorted = sortSections(body('secret', '', '## Testing', 'ran'))

    expect(sorted).toEqual({
      sections: [{ heading: 'Testing', text: 'ran' }],
      heldBack: ['(text above the first heading)'],
    })
  })

  it('should read a body opening on a rule rather than take it for frontmatter', () => {
    const sorted = sortSections(
      body('---', '## Outcome', 'shape', '---', '## Testing', 'ran'),
    )

    expect(sorted).toEqual({
      sections: [
        { heading: 'Outcome', text: 'shape\n---' },
        { heading: 'Testing', text: 'ran' },
      ],
      heldBack: ['(text above the first heading)'],
    })
  })

  it('should sort headings in any order and case, naming them as the list does', () => {
    const sorted = sortSections(
      body('## TESTING', 'ran', '## technical Context', 'x', '## outcome', 'y'),
    )

    expect(sorted).toEqual({
      sections: [
        { heading: 'Testing', text: 'ran' },
        { heading: 'Outcome', text: 'y' },
      ],
      heldBack: ['Technical context'],
    })
  })

  it('should read a body stored with CRLF line endings', () => {
    const sorted = sortSections(
      '## Summary\r\n\r\nx\r\n## Testing\r\n\r\na\r\nb',
    )

    expect(sorted).toEqual({
      sections: [{ heading: 'Testing', text: 'a\nb' }],
      heldBack: ['Summary'],
    })
  })

  it('should return empty lists for an empty body', () => {
    expect(sortSections('')).toEqual({ sections: [], heldBack: [] })
  })
})

describe('readClaim', () => {
  it('should return the second sentence of the Summary alone', () => {
    const claim = readClaim(
      body(
        '## Summary',
        '',
        'Cache the read to cut startup. Startup drops from 1.2 s to',
        '0.4 s. It mattered because of secret.',
        '',
        'Closes #7',
        '',
        '## Technical context',
        'Secret. Secret again.',
      ),
    )

    expect(claim).toBe('Startup drops from 1.2 s to 0.4 s.')
  })

  it.each([
    ['a number', '41 ms drops to 12 ms.'],
    ['a lowercase code span', '`walk()` drops from 41 ms to 12 ms.'],
    ['a lowercase word', 'startup drops from 41 ms to 12 ms.'],
    ['a code span holding a full stop', '`a. b` drops to 12 ms.'],
    ['an abbreviation inside it', 'It takes 12 ms vs. 41 ms.'],
  ])('should return a headline sentence with %s', (_, headline) => {
    const claim = readClaim(
      body('## Summary', '', `Cache the \`x. y\` walk. ${headline} Secret.`),
    )

    expect(claim).toBe(headline)
  })

  it('should return null when the first paragraph holds one sentence', () => {
    const claim = readClaim(
      body('## Summary', '', 'Cache it.', '', 'Closes #7'),
    )

    expect(claim).toBeNull()
  })

  it('should return null for a body with no Summary', () => {
    expect(readClaim('## Testing\n\nOne. Two.')).toBeNull()
  })
})
