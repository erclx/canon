import { describe, expect, it } from 'vitest'
import { DESIGN_BUDGET, measureDesignProse } from '@/design/budget'

const words = (count: number): string =>
  Array.from({ length: count }, (_, index) => `w${index}`).join(' ')

const rules = (count: number, length = 5): string =>
  Array.from({ length: count }, () => `- ${words(length)}`).join('\n')

const TABLE = [
  '| Role | Intent | Value |',
  '| ---- | ------ | ----- |',
  `| background | ${words(40)} | #000000 |`,
].join('\n')

const record = (sections: Record<string, string>, lead = ''): string =>
  [
    '# Design',
    lead,
    ...Object.entries(sections).map(([heading, body]) =>
      [`## ${heading}`, body].join('\n\n'),
    ),
  ].join('\n\n')

describe('measureDesignProse', () => {
  it('leaves frontmatter out of the lead count', () => {
    const source = [
      '---',
      'themes:',
      '  - ":root"',
      '  - ":root[data-theme=\'dark\']"',
      'reviewed: 2026-10-24',
      '---',
      record({}, words(DESIGN_BUDGET.leadWords)),
    ].join('\n')

    expect(measureDesignProse(source)).toEqual([])
  })

  it('passes a section holding a table and the rule cap', () => {
    const source = record({
      Color: `${rules(DESIGN_BUDGET.rules)}\n\n${TABLE}`,
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('fails a section holding one rule past the cap', () => {
    const source = record({ Color: rules(DESIGN_BUDGET.rules + 1) })

    expect(measureDesignProse(source)).toEqual([
      `Color holds ${DESIGN_BUDGET.rules + 1} rules against a cap of ${DESIGN_BUDGET.rules}`,
    ])
  })

  it('counts no Draw widths line in Layout as a rule', () => {
    const source = record({
      Layout: [
        rules(DESIGN_BUDGET.rules),
        '- Draw widths: 1280, the desktop frame',
      ].join('\n'),
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('counts no Draw widths line carrying an operator window as a rule', () => {
    const source = record({
      Layout: [
        rules(DESIGN_BUDGET.rules),
        '- Draw widths: 390, 768, 1280, operator window 1600x1200',
      ].join('\n'),
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('still counts a Draw widths line outside Layout as a rule', () => {
    const source = record({
      Shapes: [rules(DESIGN_BUDGET.rules), '- Draw widths: 1280'].join('\n'),
    })

    expect(measureDesignProse(source)).toEqual([
      `Shapes holds ${DESIGN_BUDGET.rules + 1} rules against a cap of ${DESIGN_BUDGET.rules}`,
    ])
  })

  it('passes a section holding a table and no rules', () => {
    expect(measureDesignProse(record({ Color: TABLE }))).toEqual([])
  })

  it('never counts a table row, however long its cells', () => {
    const source = record({ Borders: `${TABLE}\n${TABLE}\n${TABLE}` })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('passes a Behavior table holding more rows than the rule cap', () => {
    const behavior = [
      '| Surface | Behavior |',
      '| ------- | -------- |',
      ...Array.from(
        { length: DESIGN_BUDGET.rules + 2 },
        (_, index) => `| board | ${words(30)} ${index} |`,
      ),
    ].join('\n')

    expect(measureDesignProse(record({ Behavior: behavior }))).toEqual([])
  })

  it('excludes a row whose code span carries a pipe or a tag', () => {
    const row = `| \`a | b\` | ${words(30)} | #fff ? verify |`
    const source = record({ Color: `${TABLE}\n${row}` })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('never counts an HTML comment or a fenced block', () => {
    const fence = ['```plaintext', ...Array(5).fill(words(30)), '```']
    const source = record({
      Motion: ['<!-- a note the preview drops -->', ...fence].join('\n'),
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('never counts the lines inside a multi-line HTML comment', () => {
    const source = record({ Motion: ['<!--', words(30), '-->'].join('\n') })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('counts prose after a comment closes', () => {
    const source = record({
      Motion: ['<!--', words(3), '-->', '', words(30)].join('\n'),
    })

    expect(measureDesignProse(source)).toEqual([
      `Motion rule 1 holds 30 words against a cap of ${DESIGN_BUDGET.ruleWords}`,
    ])
  })

  it('passes a rule at the word cap', () => {
    const source = record({ Motion: rules(1, DESIGN_BUDGET.ruleWords) })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('fails a rule one word past the cap', () => {
    const source = record({ Motion: rules(1, DESIGN_BUDGET.ruleWords + 1) })

    expect(measureDesignProse(source)).toEqual([
      `Motion rule 1 holds ${DESIGN_BUDGET.ruleWords + 1} words against a cap of ${DESIGN_BUDGET.ruleWords}`,
    ])
  })

  it('reads a bullet wrapping over several lines as one rule', () => {
    const wrapped = `- ${words(15)}\n  ${words(15)}`
    const source = record({ Layout: wrapped })

    expect(measureDesignProse(source)).toEqual([
      `Layout rule 1 holds 30 words against a cap of ${DESIGN_BUDGET.ruleWords}`,
    ])
  })

  it('counts a nested bullet as a rule of its own', () => {
    const nested = `${rules(DESIGN_BUDGET.rules)}\n  - ${words(3)}`
    const source = record({ Iconography: nested })

    expect(measureDesignProse(source)).toEqual([
      `Iconography holds ${DESIGN_BUDGET.rules + 1} rules against a cap of ${DESIGN_BUDGET.rules}`,
    ])
  })

  it('counts a plain paragraph as a rule', () => {
    const source = record({ Motion: words(DESIGN_BUDGET.ruleWords + 1) })

    expect(measureDesignProse(source)).toEqual([
      `Motion rule 1 holds ${DESIGN_BUDGET.ruleWords + 1} words against a cap of ${DESIGN_BUDGET.ruleWords}`,
    ])
  })

  it('passes an Overview paragraph at the word cap', () => {
    const source = record({
      Overview: words(DESIGN_BUDGET.overviewWords),
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('fails an Overview paragraph one word past the cap', () => {
    const source = record({
      Overview: words(DESIGN_BUDGET.overviewWords + 1),
    })

    expect(measureDesignProse(source)).toEqual([
      `Overview holds ${DESIGN_BUDGET.overviewWords + 1} words against a cap of ${DESIGN_BUDGET.overviewWords}`,
    ])
  })

  it('fails an Overview of two paragraphs', () => {
    const source = record({ Overview: `${words(5)}\n\n${words(5)}` })

    expect(measureDesignProse(source)).toEqual([
      'Overview holds 2 paragraphs against a cap of 1',
    ])
  })

  it('caps a legacy Personality the way it caps Overview, under its own name', () => {
    const source = record({
      Personality: words(DESIGN_BUDGET.overviewWords + 1),
    })

    expect(measureDesignProse(source)).toEqual([
      `Personality holds ${DESIGN_BUDGET.overviewWords + 1} words against a cap of ${DESIGN_BUDGET.overviewWords}`,
    ])
  })

  it('passes a record carrying rules and no table within the caps', () => {
    const source = record({
      Overview: words(DESIGN_BUDGET.overviewWords),
      Colors: rules(DESIGN_BUDGET.rules, DESIGN_BUDGET.ruleWords),
      Typography: rules(DESIGN_BUDGET.rules),
      Spacing: rules(1),
    })

    expect(measureDesignProse(source)).toEqual([])
  })

  it('passes a lead at the word cap', () => {
    const source = record({}, words(DESIGN_BUDGET.leadWords))

    expect(measureDesignProse(source)).toEqual([])
  })

  it('fails a lead one word past the cap', () => {
    const source = record({}, words(DESIGN_BUDGET.leadWords + 1))

    expect(measureDesignProse(source)).toEqual([
      `The lead holds ${DESIGN_BUDGET.leadWords + 1} words against a cap of ${DESIGN_BUDGET.leadWords}`,
    ])
  })

  it('reads an empty record as nothing to count', () => {
    expect(measureDesignProse('')).toEqual([])
  })

  it('reads a record with no Overview as nothing to count there', () => {
    expect(measureDesignProse(record({ Color: TABLE }))).toEqual([])
  })
})
