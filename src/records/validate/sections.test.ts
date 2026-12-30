import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { linesOutsideFences } from '@/markdown/scan'
import {
  hasStagedBatches,
  isRecordKind,
  readQuestions,
  recordDirs,
  recordsDir,
  preferredMarker,
  splitPlanSections,
} from '@/records/validate'
import { ROOT, conformingPlan, useRoot } from '@/records/validate/fixture'

useRoot()

describe('isRecordKind', () => {
  it('should accept every published kind and reject anything else', () => {
    expect(isRecordKind('plans')).toBe(true)
    expect(isRecordKind('groundwork')).toBe(true)
    expect(isRecordKind('intake')).toBe(true)
    expect(isRecordKind('sessions')).toBe(true)
    expect(isRecordKind('preferences')).toBe(true)
    expect(isRecordKind('teach')).toBe(false)
    expect(isRecordKind('standards')).toBe(false)
    expect(isRecordKind('review')).toBe(false)
    expect(isRecordKind('memory')).toBe(false)
  })
})

describe('recordsDir', () => {
  it('should read a record kind at the new root when it carries the folder', () => {
    mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })

    expect(recordsDir(ROOT, 'plans')).toBe(join(ROOT, '.canon', 'plans'))
  })

  it('should read a record kind at the old root when the new one is absent', () => {
    mkdirSync(join(ROOT, '.claude', 'plans'), { recursive: true })

    expect(recordsDir(ROOT, 'plans')).toBe(join(ROOT, '.claude', 'plans'))
  })

  it('should stand the creation default in for a record kind neither root carries', () => {
    expect(recordsDir(ROOT, 'plans')).toBe(join(ROOT, '.canon', 'plans'))
  })

  it('should name both record roots for a record kind', () => {
    expect(recordDirs(ROOT, 'plans')).toEqual([
      join(ROOT, '.canon', 'plans'),
      join(ROOT, '.claude', 'plans'),
    ])
  })
})

describe('splitPlanSections', () => {
  it('should key each section on its whole marker line', () => {
    const sections = splitPlanSections(conformingPlan())

    expect([...sections.keys()]).toEqual([
      'Summary',
      'Files to touch',
      'Verification',
      'Risks',
      'Review focus',
      'Questions',
    ])
  })

  it('should close Files to touch at the Verification label', () => {
    const sections = splitPlanSections(conformingPlan())

    expect(sections.get('Files to touch')).toEqual([
      '',
      '- `standards/plan.md`: the sections and the answer contract',
      '',
    ])
  })

  it('should key the heading and bold spellings to one section', () => {
    const bold = splitPlanSections('**Risks:**\n\n- one\n')
    const heading = splitPlanSections('## Risks\n\n- one\n')

    expect([...bold.keys()]).toEqual(['Risks'])
    expect([...heading.keys()]).toEqual(['Risks'])
  })

  it('should close a section on a label it does not recognize', () => {
    const sections = splitPlanSections(
      [
        '**Files to touch:**',
        '',
        '- `a.ts`: a reason',
        '',
        '**Decisions to record:**',
        '',
        '- a bullet that belongs to no section',
        '',
      ].join('\n'),
    )

    expect(sections.get('Files to touch')).toEqual([
      '',
      '- `a.ts`: a reason',
      '',
    ])
  })

  it('should open Reference images on its bold label and close the section above', () => {
    const sections = splitPlanSections(
      [
        '**Files to touch:**',
        '',
        '- `a.ts`: a reason',
        '',
        '**Reference images:**',
        '',
        '- `.canon/intake/01-drive/evidence/ref-01.png`: the empty state',
        '',
      ].join('\n'),
    )

    expect(sections.get('Files to touch')).toEqual([
      '',
      '- `a.ts`: a reason',
      '',
    ])
    expect(sections.get('Reference images')).toEqual([
      '',
      '- `.canon/intake/01-drive/evidence/ref-01.png`: the empty state',
      '',
    ])
  })

  it('should open Reference images on its heading', () => {
    const sections = splitPlanSections(
      [
        '## Reference images',
        '',
        '- `.canon/board/frames/empty.png`: the shaped frame',
        '',
      ].join('\n'),
    )

    expect(sections.get('Reference images')).toEqual([
      '',
      '- `.canon/board/frames/empty.png`: the shaped frame',
      '',
    ])
  })

  it('should not open a section on a deeper heading of the same name', () => {
    const sections = splitPlanSections(
      ['## Summary', '', '### Risks', '', '- nested', ''].join('\n'),
    )

    expect(sections.has('Risks')).toBe(false)
  })

  it('should not open a section on a bold phrase inside a bullet', () => {
    const sections = splitPlanSections(
      ['## Summary', '', '- carries a **Risks:** mention inline', ''].join(
        '\n',
      ),
    )

    expect(sections.has('Risks')).toBe(false)
  })
})

describe('linesOutsideFences', () => {
  it('should drop a fenced block and keep what surrounds it', () => {
    const kept = linesOutsideFences(
      ['before', '```markdown', '- `a.ts`', '```', 'after'].join('\n'),
    )

    expect(kept).toEqual(['before', 'after'])
  })

  it('should not close a longer fence on a shorter one inside it', () => {
    const kept = linesOutsideFences(
      ['````markdown', '```md', 'inner', '```', '````', 'after'].join('\n'),
    )

    expect(kept).toEqual(['after'])
  })
})

describe('preferredMarker', () => {
  it('should name every section as the H2 the template ships', () => {
    expect(preferredMarker('Summary')).toBe('## Summary')
    expect(preferredMarker('Files to touch')).toBe('## Files to touch')
  })
})

describe('readQuestions', () => {
  it('should collect a lettered sub-question as its own item', () => {
    const questions = readQuestions([
      '1. First',
      '   - Suggested: a',
      '   - Answer:',
      '1a. Second',
      '   - Suggested: b',
      '   - Answer:',
    ])

    expect(questions).toHaveLength(2)
    expect(questions[1].label).toBe('1a. Second')
  })
})

describe('hasStagedBatches', () => {
  it('should read a plain **Batch N** label as staged', () => {
    expect(hasStagedBatches('**Batch 1**\n\n**Files to touch:**\n')).toBe(true)
  })

  it('should read a colon-bearing **Batch N:** label as staged', () => {
    expect(hasStagedBatches('**Batch 1: The verb change**\n')).toBe(true)
  })

  it('should read a plan carrying no batch label as not staged', () => {
    expect(hasStagedBatches(conformingPlan())).toBe(false)
  })
})
