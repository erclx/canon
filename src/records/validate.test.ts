import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { linesOutsideFences } from '@/markdown/scan'
import {
  checkItems,
  checkPlan,
  checkPlanEvidence,
  type Finding,
  type FindingKind,
  hasStagedBatches,
  isRecordKind,
  type PathExists,
  readQuestions,
  type RecordKind,
  recordDirs,
  recordsDir,
  preferredMarker,
  splitPlanSections,
  validateRecords,
} from '@/records/validate'
import { tasksDir } from '@/tasks/archive'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-records-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

function conformingPlan(): string {
  return [
    '# Feature: A standard owns the plan format',
    '',
    'One paragraph on what is being built.',
    '',
    '## Summary',
    '',
    '- The goal',
    '',
    '**Files to touch:**',
    '',
    '- `standards/plan.md`: the sections and the answer contract',
    '',
    '**Verification:**',
    '',
    '- The validator reports both sections: `bun test src/records`',
    '',
    '**Risks:**',
    '',
    'None identified.',
    '',
    '**Review focus:**',
    '',
    'None identified.',
    '',
    '**Questions:**',
    '',
    '1. Which check reaches a gitignored folder?',
    '   - Suggested: a validate verb, since it reports without writing',
    '   - Evidence: `grep -n Answer standards/plan.md` finds the contract',
    '   - Answer:',
    '',
  ].join('\n')
}

const EVIDENCE_LINE =
  '   - Evidence: `grep -n Answer standards/plan.md` finds the contract'

function withEvidence(line: string): string {
  return conformingPlan().replace(EVIDENCE_LINE, line)
}

function counterpartPlan(): string {
  return conformingPlan().replace(
    '- `standards/plan.md`: the sections and the answer contract',
    '- `.github/workflows/ci.yml`: reads `package.json` for the version',
  )
}

async function seedPlan(name: string, body: string): Promise<void> {
  const dir = recordsDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, name), body)
}

async function seedFolder(
  kind: Exclude<RecordKind, 'plans'>,
  slug: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  const dir = join(recordsDir(ROOT, kind), slug)
  mkdirSync(dir, { recursive: true })

  await Promise.all(
    Object.entries(files).map(async ([name, body]) => {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      await writeFile(join(dir, name), body)
    }),
  )
}

function frontmatter(fields: string): string {
  return ['---', fields, '---', '', '# Heading', ''].join('\n')
}

describe('isRecordKind', () => {
  it('should accept every published kind and reject anything else', () => {
    expect(isRecordKind('plans')).toBe(true)
    expect(isRecordKind('groundwork')).toBe(true)
    expect(isRecordKind('intake')).toBe(true)
    expect(isRecordKind('sessions')).toBe(true)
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

describe('checkPlan', () => {
  it('should report nothing on a conforming plan', () => {
    expect(checkPlan('feature-plan-standards.md', conformingPlan())).toEqual([])
  })

  it('should report a filename that is not feature-<slug>.md', () => {
    const findings = checkPlan('Plan For Standards.md', conformingPlan())

    expect(kinds(findings)).toEqual(['name-malformed'])
  })

  it('should report a missing required section', () => {
    const body = conformingPlan().replace(
      '**Risks:**\n\nNone identified.\n',
      '',
    )
    const findings = checkPlan('feature-a-b.md', body)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Risks')
  })

  it('should report a near-ceiling target through the document reader', () => {
    const long = Array.from({ length: 290 }, (_, i) => `line ${i}`).join('\n')
    const read = (rel: string) =>
      rel === 'standards/plan.md' ? long : undefined

    const findings = checkPlan(
      'feature-a-b.md',
      conformingPlan(),
      undefined,
      read,
    )

    expect(kinds(findings)).toEqual(['ceiling-unstated'])
    expect(findings[0].subject).toBe('standards/plan.md')
  })

  it('should report a missing Verification section', () => {
    const body = conformingPlan().replace(
      '**Verification:**\n\n- The validator reports both sections: `bun test src/records`\n\n',
      '',
    )
    const findings = checkPlan('feature-a-b.md', body)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Verification')
  })

  describe('Design references', () => {
    function uiPlan(designReferences: string[]): string {
      return conformingPlan()
        .replace(
          '- `standards/plan.md`: the sections and the answer contract',
          '- `src/app/button.tsx`: the pressed state',
        )
        .replace(
          '**Verification:**',
          [...designReferences, '**Verification:**'].join('\n'),
        )
    }

    it('should report a plan touching a rendered-surface file with no section', () => {
      const findings = checkPlan('feature-a-b.md', uiPlan([]))

      expect(kinds(findings)).toEqual(['section-missing'])
      expect(findings[0].subject).toBe('## Design references')
    })

    it('should pass a rendered-surface plan citing a reference folder', () => {
      const body = uiPlan([
        '**Design references:**',
        '',
        '- `canon/design/button/`: built against, the pressed state stays as drawn',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should pass an entry whose role is redrawn', () => {
      const body = uiPlan([
        '## Design references',
        '',
        '- `canon/design/button/`: redrawn, the pressed state gains a ring',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should pass one folder cited once per role', () => {
      const body = uiPlan([
        '## Design references',
        '',
        '- `canon/design/button/`: built against, the resting state',
        '- `canon/design/button/`: Redrawn, the pressed state gains a ring',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report an entry that opens on neither role', () => {
      const body = uiPlan([
        '## Design references',
        '',
        '- `canon/design/button/`: the pressed state',
        '',
      ])
      const findings = checkPlan('feature-a-b.md', body)

      expect(kinds(findings)).toEqual(['design-reference-unclassified'])
      expect(findings[0].subject).toContain('canon/design/button/')
    })

    it('should read the role on a wrapped entry', () => {
      const body = uiPlan([
        '## Design references',
        '',
        '- `canon/design/button/`:',
        '  redrawn, the pressed state gains a ring',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report nothing on a bullet naming no design folder', () => {
      const body = uiPlan([
        '## Design references',
        '',
        '- None identified.',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should pass a rendered-surface plan that writes None identified', () => {
      const body = uiPlan([
        '**Design references:**',
        '',
        'None identified.',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should not require the section on a plan touching no rendered-surface file', () => {
      expect(checkPlan('feature-a-b.md', conformingPlan())).toEqual([])
    })

    it('should not require the section for a rendered path named only in the reason', () => {
      const body = uiPlan([]).replace(
        '- `src/app/button.tsx`: the pressed state',
        '- `src/app/button.ts`: mirrors `src/app/button.tsx`',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should not require the section for a glob span ahead of the colon', () => {
      const body = uiPlan([]).replace(
        '- `src/app/button.tsx`: the pressed state',
        '- `**/*.astro`: the glob the check scans',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should still require the section for a rendered html path ahead of the colon', () => {
      const body = uiPlan([]).replace(
        '`src/app/button.tsx`',
        '`canon/design/foo.html`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'section-missing',
      ])
    })

    it('should require the section for a scss entry', () => {
      const body = uiPlan([]).replace('button.tsx', 'theme.scss')

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'section-missing',
      ])
    })

    it('should require the section for a stylesheet entry', () => {
      const body = uiPlan([]).replace('button.tsx', 'theme.css')

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'section-missing',
      ])
    })
  })

  it('should report a missing Review focus section', () => {
    const body = conformingPlan().replace(
      '**Review focus:**\n\nNone identified.\n\n',
      '',
    )
    const findings = checkPlan('feature-a-b.md', body)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Review focus')
  })

  it('should accept both new sections written as headings', () => {
    const body = conformingPlan()
      .replace('**Verification:**', '## Verification')
      .replace('**Review focus:**', '## Review focus')

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  describe('Callers', () => {
    const CALLERS = {
      root: '/nowhere',
      index: {
        lines: [
          {
            skill: 'review-ui',
            file: 'claude/skills/review-ui/SKILL.md',
            line: 3,
            text: 'canon pr drive-copy --stop',
          },
        ],
      },
    }

    function commandPlan(callers: string[]): string {
      return conformingPlan()
        .replace(
          '- `standards/plan.md`: the sections and the answer contract',
          '- `src/commands/pr/drive-copy.ts`: add the stop flag',
        )
        .replace(
          '**Verification:**',
          [...callers, '**Verification:**'].join('\n'),
        )
    }

    it('should report a calling skill the plan leaves unstated', () => {
      const findings = checkPlan(
        'feature-a-b.md',
        commandPlan([]),
        undefined,
        undefined,
        CALLERS,
      )

      expect(kinds(findings)).toEqual(['callers-unstated'])
      expect(findings[0].subject).toBe('claude/skills/review-ui')
    })

    it('should pass once a Callers bullet states the skill', () => {
      const body = commandPlan([
        '## Callers',
        '',
        '- `claude/skills/review-ui/SKILL.md`: here, close-out runs it',
        '',
      ])

      expect(
        checkPlan('feature-a-b.md', body, undefined, undefined, CALLERS),
      ).toEqual([])
    })

    it('should owe nothing where no callers root was read', () => {
      expect(checkPlan('feature-a-b.md', commandPlan([]))).toEqual([])
    })
  })

  describe('Counterparts', () => {
    const CONTEXT = { rootFiles: new Set(['package.json']) }

    function workflowPlan(counterparts: string[]): string {
      return conformingPlan()
        .replace(
          '- `standards/plan.md`: the sections and the answer contract',
          '- `.github/workflows/ci.yml`: bound the job with a timeout',
        )
        .replace(
          '**Verification:**',
          [...counterparts, '**Verification:**'].join('\n'),
        )
    }

    it('should report a counterpart-class path with no section', () => {
      const findings = checkPlan('feature-a-b.md', workflowPlan([]), CONTEXT)

      expect(kinds(findings)).toEqual(['counterpart-unstated'])
      expect(findings[0].subject).toBe('.github/workflows/ci.yml')
    })

    it('should report a bullet with a bare none as malformed', () => {
      const body = workflowPlan([
        '## Counterparts',
        '',
        '- `.github/workflows/ci.yml`: none',
        '',
      ])

      const findings = checkPlan('feature-a-b.md', body, CONTEXT)

      expect(kinds(findings)).toEqual(['counterpart-malformed'])
    })

    it('should pass a bold-label section whose verdict files a row', () => {
      const body = workflowPlan([
        '**Counterparts:**',
        '',
        '- `.github/workflows/ci.yml`: filed `v187.9`',
        '',
      ])

      expect(checkPlan('feature-a-b.md', body, CONTEXT)).toEqual([])
    })

    it('should report no counterpart finding when called with two arguments', () => {
      expect(checkPlan('feature-a-b.md', workflowPlan([]))).toEqual([])
    })
  })

  describe('Current behavior', () => {
    const section = [
      '## Current behavior',
      '',
      '- `canon indexes list --json`: lists every context entry',
      '',
    ].join('\n')

    it('should pass a plan carrying the section after Summary', () => {
      const body = conformingPlan().replace(
        '**Files to touch:**',
        `${section}\n**Files to touch:**`,
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should key the section so its bullets stay out of Summary', () => {
      const sections = splitPlanSections(
        ['## Summary', '', '- goal', '', section].join('\n'),
      )

      const bullets = (name: string) =>
        sections.get(name)?.filter((line) => line.trim() !== '')

      expect(bullets('Summary')).toEqual(['- goal'])
      expect(bullets('Current behavior')).toEqual([
        '- `canon indexes list --json`: lists every context entry',
      ])
    })
  })

  describe('Reference images', () => {
    it('should pass a plan carrying the section as a heading', () => {
      const body = conformingPlan().replace(
        '**Verification:**',
        [
          '## Reference images',
          '',
          '- `.canon/intake/01-drive/evidence/ref-01.png`: the empty state',
          '',
          '**Verification:**',
        ].join('\n'),
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })
  })

  it('should report a missing Feature heading', () => {
    const body = conformingPlan().replace(
      '# Feature: A standard owns the plan format',
      '# A standard owns the plan format',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual(['title-missing'])
  })

  it('should report a question carrying no suggestion', () => {
    const body = conformingPlan().replace(
      '   - Suggested: a validate verb, since it reports without writing\n',
      '',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
      'suggestion-missing',
    ])
  })

  it('should report a question carrying no answer slot', () => {
    const body = conformingPlan().replace('   - Answer:\n', '')

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
      'question-unanswerable',
    ])
  })

  describe('Evidence', () => {
    const PRESENT = new Set(['', 'src', 'src/real.ts', 'src/dir'])
    const exists = (rel: string) => PRESENT.has(rel)

    function evidenceKinds(line: string): FindingKind[] {
      return kinds(
        checkPlanEvidence('feature-a-b.md', withEvidence(line), exists),
      )
    }

    it('should leave a missing Evidence line out of the plan findings', () => {
      const body = conformingPlan().replace(`${EVIDENCE_LINE}\n`, '')

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report a question carrying no Evidence line', () => {
      const body = conformingPlan().replace(`${EVIDENCE_LINE}\n`, '')

      expect(kinds(checkPlanEvidence('feature-a-b.md', body))).toEqual([
        'evidence-missing',
      ])
    })

    it('should report a bare Evidence line', () => {
      expect(evidenceKinds('   - Evidence:')).toEqual(['evidence-missing'])
    })

    it('should report an Evidence line citing nothing in a code span', () => {
      expect(evidenceKinds('   - Evidence: I read the validator')).toEqual([
        'evidence-missing',
      ])
    })

    it('should report none given with no reason', () => {
      expect(evidenceKinds('   - Evidence: none')).toEqual(['evidence-missing'])
    })

    it('should accept none given with a reason', () => {
      expect(evidenceKinds('   - Evidence: none, preference')).toEqual([])
    })

    it('should report nothing on a plan whose questions read None identified', () => {
      const body = conformingPlan().replace(
        [
          '1. Which check reaches a gitignored folder?',
          '   - Suggested: a validate verb, since it reports without writing',
          EVIDENCE_LINE,
          '   - Answer:',
        ].join('\n'),
        'None identified.',
      )

      expect(checkPlanEvidence('feature-a-b.md', body, exists)).toEqual([])
    })

    it.each([
      ['a cited path', '`src/real.ts` reads it'],
      ['a line number', '`src/real.ts:363` reads it'],
      ['a line range', '`src/real.ts:12-20` reads it'],
      ['a line and column', '`src/real.ts:363:12` reads it'],
      ['a line anchor', '`src/real.ts#L12` reads it'],
      ['a revision prefix', '`e429d742:src/real.ts` reads it'],
      ['a folder', '`src/dir/` holds it'],
    ])('should resolve %s that exists', (_case, evidence) => {
      expect(evidenceKinds(`   - Evidence: ${evidence}`)).toEqual([])
    })

    it.each([
      ['a path under a present folder', '`src/gone.ts` reads it'],
      ['a bare filename', '`gone.md` says so'],
      ['a path with a line number', '`src/gone.ts:12` reads it'],
    ])('should report %s absent from the tree', (_case, evidence) => {
      expect(evidenceKinds(`   - Evidence: ${evidence}`)).toEqual([
        'evidence-unresolved',
      ])
    })

    it.each([
      ['a placeholder path', '`.canon/plans/feature-<slug>.md`'],
      ['a command with a path inside', '`bun --bun vitest run src/gone.ts`'],
      ['a symbol', '`checkQuestionContract`'],
      ['a member access', '`process.env`'],
      ['a URL', '`https://example.com/a.md`'],
      ['a slash command', '`/session-worktree`'],
      ['a plugin slash command', '`/canon:plan-change`'],
      ['an absolute path', '`/src/real.ts`'],
      ['a flag', '`--root=src/x`'],
      ['a remote branch', '`origin/main`'],
      ['a ref', '`refs/heads/main`'],
      ['an import alias', '`@/records/validate`'],
      ['a dollar alias', '`$lib/foo`'],
      ['a home alias', '`~/components/x`'],
      ['a hash alias', '`#app/x`'],
      ['a node import', '`node:fs/promises`'],
      ['a package subpath', '`vitest/config`'],
    ])('should never resolve %s', (_case, span) => {
      expect(evidenceKinds(`   - Evidence: ${span} shows it`)).toEqual([])
    })

    it('should leave a cited path unresolved when no root is read', () => {
      const body = withEvidence('   - Evidence: `src/gone.ts` reads it')

      expect(checkPlanEvidence('feature-a-b.md', body)).toEqual([])
    })
  })

  it('should accept None identified in place of the question list', () => {
    const body = conformingPlan().replace(
      [
        '1. Which check reaches a gitignored folder?',
        '   - Suggested: a validate verb, since it reports without writing',
        EVIDENCE_LINE,
        '   - Answer:',
      ].join('\n'),
      'None identified.',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should report a plan staging a batch as a plain **Batch N** label', () => {
    const body = conformingPlan().replace(
      '**Files to touch:**',
      '**Batch 1**\n\n**Files to touch:**',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual(['batch-unsplit'])
  })

  it('should report a plan staging a batch as a colon-bearing **Batch N:** label', () => {
    const body = conformingPlan().replace(
      '**Files to touch:**',
      '**Batch 1: The verb change**\n\n**Files to touch:**',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual(['batch-unsplit'])
  })

  it('should accept an entry naming two files before one shared reason', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      '- `a/SKILL.md` and `b/SKILL.md`: the same citation',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should accept a reason carrying the path rather than leading with it', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      '- Context assembly: the tier table in `canon/context/model.md`',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should accept a terse numeric annotation as a reason', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      '- `standards/plan.md`: 73',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should not report bullets under a label the plan invented', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      [
        '- `standards/plan.md`: the sections and the answer contract',
        '',
        '**Decisions to record:**',
        '',
        '- Two delivery paths, copy through the CLI and load through the plugin',
      ].join('\n'),
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should not report bullets inside a fenced example', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      [
        '- `standards/plan.md`: the sections and the answer contract',
        '',
        '```markdown',
        '- Outcome: what will be true when this is done',
        '- Silence is agreement',
        '```',
      ].join('\n'),
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should report an entry naming a file and saying nothing about it', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      '- `standards/plan.md`',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
      'entry-unreasoned',
    ])
  })

  it('should report a files-to-touch entry with no reason', () => {
    const body = conformingPlan().replace(
      '- `standards/plan.md`: the sections and the answer contract',
      '- `standards/plan.md`',
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
      'entry-unreasoned',
    ])
  })

  it('should report a blank-Answer Suggested line paraphrasing the operator call', () => {
    const body = conformingPlan().replace(
      '   - Suggested: a validate verb, since it reports without writing',
      "   - Suggested: needs operator's call, the phrasing this task measured",
    )

    expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
      'operator-call-phrasing',
    ])
  })

  it('should not report the canonical phrase over a blank Answer', () => {
    const body = conformingPlan().replace(
      '   - Suggested: a validate verb, since it reports without writing',
      '   - Suggested: needs your call, the phrasing already matches',
    )

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })

  it('should not report an ordinary suggestion naming neither operator nor call', () => {
    expect(checkPlan('feature-a-b.md', conformingPlan())).toEqual([])
  })

  describe('Sources', () => {
    const link = '[Docs](https://example.com/docs)'

    function withSources(...entries: string[]): string {
      return conformingPlan().replace(
        '**Questions:**',
        ['**Sources:**', '', ...entries, '', '**Questions:**'].join('\n'),
      )
    }

    it('should accept an entry with a link and a quoted passage', () => {
      const body = withSources(`- ${link}, backing the pick: "the exact words"`)

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should accept an unverified entry carrying no quote', () => {
      const body = withSources(`- ${link}, backing the pick. unverified`)

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report an entry with a link and no quote', () => {
      const body = withSources(`- ${link}, backing the pick`)

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'source-unquoted',
      ])
    })

    it('should report an entry carrying no link', () => {
      const body = withSources('- Recalled from memory: "a passage"')

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'source-unquoted',
      ])
    })

    it('should pass a plan with no Sources section', () => {
      expect(checkPlan('feature-a-b.md', conformingPlan())).toEqual([])
    })

    it('should close Sources at the next marker so a question is not read as a source', () => {
      const body = withSources(`- ${link}: "the exact words"`)

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should keep a question out of Sources when Sources closes the plan', () => {
      const body = `${conformingPlan()}\n**Sources:**\n\n- ${link}: "the exact words"\n`

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should read a nested bullet as part of the entry above it', () => {
      const body = withSources(`- ${link}, backing the pick`, '  - "the words"')

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should count a quoted passage wrapped across lines', () => {
      const body = withSources(`- ${link}: "the exact`, '  words wrapped"')

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })
  })

  describe('Verification load', () => {
    function withVerification(...entries: string[]): string {
      return conformingPlan().replace(
        '- The validator reports both sections: `bun test src/records`',
        entries.join('\n'),
      )
    }

    it('should report a bullet naming CPU hogs with no pin or bound', () => {
      const body = withVerification(
        '- The flake reproduces with 64 CPU hogs running: `bun test src/take`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'verification-load-unconfined',
      ])
    })

    it('should report a busy-loop bullet with no pin or bound', () => {
      const body = withVerification(
        '- Start 8 busy loops, then run `bun test src/take`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'verification-load-unconfined',
      ])
    })

    it('should pass the same bullet once it names taskset and timeout', () => {
      const body = withVerification(
        '- The flake reproduces with 4 CPU hogs pinned by `taskset -c 0-3` under `timeout 90`: `bun test src/take`',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should pass a bullet saying under CI load with no generator', () => {
      const body = withVerification(
        '- The suite stays green when it fails under CI load: `bun test src/take`',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report stress-ng launched with arguments', () => {
      const body = withVerification(
        '- Run `stress-ng --cpu 8` beside `bun test src/take`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'verification-load-unconfined',
      ])
    })

    it('should report hogs bounded by timeout alone as unpinned', () => {
      const body = withVerification(
        '- Run 64 hogs, `timeout 90`, then `bun test src/take`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'verification-load-unconfined',
      ])
    })

    it('should pass a bounded bullet that names macOS in place of a pin', () => {
      const body = withVerification(
        '- On macOS run 4 hogs under `gtimeout 90`, then `bun test src/take`',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should report hogs pinned by taskset alone as unbounded', () => {
      const body = withVerification(
        '- Run 4 hogs under `taskset -c 0-3`, then `bun test src/take`',
      )

      expect(kinds(checkPlan('feature-a-b.md', body))).toEqual([
        'verification-load-unconfined',
      ])
    })

    it.each([
      'The poller no longer spins in a busy loop: `bun test src/take`',
      'No hog or busy loop is started by any check: `bun test src/take`',
      'A handler that hogs the event loop yields: `bun test src/take`',
    ])('should pass a bullet only mentioning a generator: %s', (entry) => {
      const body = withVerification(`- ${entry}`)

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should read taskset on a wrapped line as part of the bullet', () => {
      const body = withVerification(
        '- Run 4 CPU hogs',
        '  pinned with `taskset -c 0-3` and `timeout 90`: `bun test src/take`',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })

    it('should ignore a generator named outside Verification', () => {
      const body = conformingPlan().replace(
        '- The goal',
        '- Goal: stop a plan writing 64 CPU hogs',
      )

      expect(checkPlan('feature-a-b.md', body)).toEqual([])
    })
  })

  it('should not report a paraphrase once the Answer is filled', () => {
    const body = conformingPlan()
      .replace(
        '   - Suggested: a validate verb, since it reports without writing',
        "   - Suggested: needs operator's call, the phrasing this task measured",
      )
      .replace('   - Answer:\n', '   - Answer: Take the verb.\n')

    expect(checkPlan('feature-a-b.md', body)).toEqual([])
  })
})

describe('checkItems', () => {
  const item = [
    '### 1. The format sits in three places',
    '',
    '- **Problem:** three surfaces state it',
    '- **Fix:** one standard owns it',
    '- **Worth it:** yes',
    '- **You:**',
    '',
  ].join('\n')

  it('should report nothing on an item carrying all four bullets', () => {
    expect(checkItems('dump', '01-standards.md', item)).toEqual([])
  })

  it('should name every missing bullet in one finding', () => {
    const body = item
      .replace('- **Fix:** one standard owns it\n', '')
      .replace('- **You:**\n', '')
    const findings = checkItems('dump', '01-standards.md', body)

    expect(kinds(findings)).toEqual(['item-incomplete'])
    expect(findings[0].message).toBe('states no Fix, no You.')
  })

  it('should report an open question carrying no suggestion', () => {
    const body = item.replace(
      '- **You:**',
      '- **Open:** which folder\n- **You:**',
    )

    expect(kinds(checkItems('dump', '01-standards.md', body))).toEqual([
      'suggestion-missing',
    ])
  })
})

describe('Context read', () => {
  function withContextRead(body: string): string {
    return conformingPlan().replace(
      '**Files to touch:**',
      `## Context read\n\n${body}\n\n**Files to touch:**`,
    )
  }

  const everyPath: PathExists = () => true
  const onlyContext: PathExists = (rel) =>
    rel === 'canon' ||
    rel === 'canon/context/features/take.md' ||
    rel === 'docs' ||
    rel === 'docs/take.md'

  it('should report a missing section where the project carries context entries', () => {
    const findings = checkPlan(
      'feature-a-b.md',
      conformingPlan(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      everyPath,
    )

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Context read')
  })

  it('should ask nothing of a plan where the project carries no context entries', () => {
    expect(checkPlan('feature-a-b.md', conformingPlan())).toEqual([])
  })

  it('should accept None identified in place of the entries', () => {
    const findings = checkPlan(
      'feature-a-b.md',
      withContextRead('None identified.'),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      everyPath,
    )

    expect(findings).toEqual([])
  })

  it('should report a cited entry that does not exist', () => {
    const findings = checkPlan(
      'feature-a-b.md',
      withContextRead(
        '- `canon/context/features/gone.md`: settled the refusal order',
      ),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onlyContext,
    )

    expect(kinds(findings)).toEqual(['context-unresolved'])
    expect(findings[0].subject).toBe('canon/context/features/gone.md')
  })

  it('should drop a heading anchor before testing the cited entry', () => {
    const findings = checkPlan(
      'feature-a-b.md',
      withContextRead(
        '- `canon/context/features/take.md#begin-frame`: settled the timed list',
      ),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onlyContext,
    )

    expect(findings).toEqual([])
  })

  it('should pass a cited docs page that exists', () => {
    const findings = checkPlan(
      'feature-a-b.md',
      withContextRead('- `docs/take.md`: promises the frame order to a user'),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onlyContext,
    )

    expect(findings).toEqual([])
  })
})

describe('validateRecords', () => {
  it('should refuse when the folder does not exist', async () => {
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.reason).toBe('no-folder')
  })

  it('should report a clean folder of conforming plans', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({ ok: true, records: 1, findings: [] })
  })

  describe('Context read', () => {
    it('should require the section where the project carries canon/context', async () => {
      mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
      await seedPlan('feature-a-b.md', conformingPlan())

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
    })

    it('should require the section where the project carries .claude/context alone', async () => {
      mkdirSync(join(ROOT, '.claude', 'context'), { recursive: true })
      await seedPlan('feature-a-b.md', conformingPlan())

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
    })

    it('should resolve a cited entry against the root it validates', async () => {
      mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
      await writeFile(join(ROOT, 'canon', 'context', 'take.md'), '# Take\n')
      await seedPlan(
        'feature-a-b.md',
        conformingPlan().replace(
          '**Files to touch:**',
          '## Context read\n\n- `canon/context/take.md`: settled the order\n\n**Files to touch:**',
        ),
      )

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })
  })

  describe('Deferred', () => {
    function deferringPlan(stem: string): string {
      return conformingPlan().replace(
        '**Verification:**',
        `## Deferred\n\n- \`${stem}\`: the resize grips\n\n**Verification:**`,
      )
    }

    it('should report a deferral no task on the board carries', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-unfiled-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && kinds(outcome.findings)).toEqual([
        'deferral-unfiled',
      ])
    })

    it('should pass a deferral to a filed task', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await writeFile(join(tasksDir(ROOT), 'v9.9-filed-row.md'), '# Task\n')
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-filed-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })

    it('should read no finding off a plan with no Deferred section', async () => {
      mkdirSync(tasksDir(ROOT), { recursive: true })
      await seedPlan('feature-a-b.md', conformingPlan())

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })

    it('should skip the check where no tasks folder exists', async () => {
      await seedPlan('feature-a-b.md', deferringPlan('v9.9-unfiled-row'))

      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome.ok && outcome.findings).toEqual([])
    })
  })

  it('should resolve a cited path against the root it validates', async () => {
    mkdirSync(join(ROOT, 'src'), { recursive: true })
    await writeFile(join(ROOT, 'src/real.ts'), '')
    await seedPlan(
      'feature-a-b.md',
      withEvidence(
        '   - Evidence: `src/real.ts` reads it, and `src/gone.ts` does not exist',
      ),
    )

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.evidence?.map((found) => found.kind)).toEqual([
      'evidence-unresolved',
    ])
    expect(outcome.evidence?.[0].message).toContain('src/gone.ts')
  })

  it('should report a missing Evidence line under evidence and never findings', async () => {
    await seedPlan(
      'feature-a-b.md',
      conformingPlan().replace(`${EVIDENCE_LINE}\n`, ''),
    )

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({
      ok: true,
      findings: [],
      evidence: [{ kind: 'evidence-missing', record: 'feature-a-b.md' }],
    })
  })

  it('should report a counterpart-class plan in a project keeping stacks', async () => {
    mkdirSync(join(ROOT, 'tooling/base'), { recursive: true })
    await writeFile(join(ROOT, 'tooling/base/manifest.toml'), '')
    await writeFile(join(ROOT, 'package.json'), '{}')
    await seedPlan('feature-a-b.md', counterpartPlan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings.map((found) => found.subject)).toEqual([
      '.github/workflows/ci.yml',
      'package.json',
    ])
  })

  it('should report no counterpart finding in a project with no tooling stack', async () => {
    await writeFile(join(ROOT, 'package.json'), '{}')
    await seedPlan('feature-a-b.md', counterpartPlan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).toMatchObject({ ok: true, findings: [] })
  })

  it('should validate an old bold-label plan and report S1 under structure alone', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.structure.map((entry) => entry.criterion)).toEqual([
      'S1',
      'S1',
      'S1',
      'S1',
      'S1',
    ])
    expect(outcome.structure[0]).toMatchObject({
      record: 'feature-plan-standards.md',
      subject: 'feature-plan-standards.md',
      line: 9,
    })
  })

  describe('measured-run placement', () => {
    function withVerification(...entries: string[]): string {
      return `# Feature: x\n\nBody.\n\n## Summary\n\n- a\n\n## Files to touch\n\n- \`a.ts\`: b\n\n## Verification\n\n${entries.join('\n')}\n\n## Risks\n\nNone identified.\n\n## Review focus\n\nNone identified.\n\n## Questions\n\n1. Which check reaches a gitignored folder?\n   - Suggested: a validate verb, since it reports without writing\n   - Evidence: \`grep -n Answer a.ts\` finds it\n   - Answer:\n`
    }

    async function measuredRuns(...entries: string[]) {
      await seedPlan('feature-a-b.md', withVerification(...entries))
      const outcome = await validateRecords(ROOT, 'plans')
      if (!outcome.ok) throw new Error('refused')
      return outcome
    }

    it('should report a measured-run bullet that names no place and leave findings empty', async () => {
      const outcome = await measuredRuns(
        '- Score the p95 latency of the scan: `bun run bench`',
      )

      expect(outcome.structure).toMatchObject([
        { criterion: 'measured-run-unplaced', line: 15 },
      ])
      expect(outcome.findings).toEqual([])
    })

    it.each(['test', 'CI', 'operator'])(
      'should pass a measured-run bullet placed on `%s`',
      async (place) => {
        const outcome = await measuredRuns(
          `- Score the p95 latency of the scan on \`${place}\`: \`bun run bench\``,
        )

        expect(outcome.structure).toEqual([])
      },
    )

    it('should not read a time limit as a measured-run', async () => {
      const outcome = await measuredRuns(
        '- The suite ends inside its `timeout` of 30 seconds: `bun run test`',
      )

      expect(outcome.structure).toEqual([])
    })

    it.each([
      'A test that timed out at 5 seconds reports the cause: `bun run test`',
      'The run hits its timeout of 30 seconds and reports it: `bun run test`',
    ])(
      'should not read a time limit in prose as a measured-run: %s',
      async (entry) => {
        const outcome = await measuredRuns(`- ${entry}`)

        expect(outcome.structure).toEqual([])
      },
    )

    it('should read a measured-run word only in Verification', async () => {
      await seedPlan(
        'feature-a-b.md',
        withVerification('- Plain: `bun run test`').replace(
          '- a\n',
          '- the latency of the scan\n',
        ),
      )
      const outcome = await validateRecords(ROOT, 'plans')

      expect(outcome).toMatchObject({ ok: true, structure: [] })
    })

    it('should judge a nested measured-run bullet on its own line', async () => {
      const outcome = await measuredRuns(
        '- Placed on `CI`: `bun run check`',
        '  - Median frame time of the redraw: `bun run bench`',
      )

      expect(outcome.structure).toMatchObject([
        { criterion: 'measured-run-unplaced', line: 16 },
      ])
    })
  })

  it('should read only the plan a record names, by its stem', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    await seedPlan('feature-broken.md', '# Broken\n')
    const outcome = await validateRecords(ROOT, 'plans', 'feature-broken')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.records).toBe(1)
    expect(outcome.structure).toEqual([])
    expect(
      outcome.findings.every((f) => f.record === 'feature-broken.md'),
    ).toBe(true)
  })

  it('should refuse a record the folder does not hold', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans', 'feature-absent')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should read the numbered files of a track and never its evidence', async () => {
    await seedFolder('groundwork', 'skew', {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': [
        '---',
        'title: State',
        'description: One line',
        '---',
        '',
        '**Measured:**',
        '',
      ].join('\n'),
    })
    mkdirSync(join(recordsDir(ROOT, 'groundwork'), 'skew', 'evidence'))
    await writeFile(
      join(recordsDir(ROOT, 'groundwork'), 'skew', 'evidence', 'rewrite.md'),
      '**Files to touch:**\n',
    )
    const outcome = await validateRecords(ROOT, 'groundwork', 'skew')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.structure).toMatchObject([
      { criterion: 'S1', record: 'skew', subject: '01-current-state.md' },
    ])
  })

  it('should report an intake field spilling past its line', async () => {
    await seedFolder('intake', 'dump', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-cluster.md': [
        '---',
        'title: Cluster',
        'description: One line',
        '---',
        '',
        '### 1. Item',
        '',
        '- **Problem:** Each kind:',
        '  - one',
        '- **Fix:** one change',
        '- **Worth it:** Yes.',
        '- **You:**',
        '',
      ].join('\n'),
    })
    const outcome = await validateRecords(ROOT, 'intake', 'dump')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toEqual([])
    expect(outcome.structure).toMatchObject([
      { criterion: 'intake-spill', subject: '01-cluster.md', line: 9 },
    ])
  })

  describe('intake bundles', () => {
    const overview = (row: string): string =>
      [
        '---',
        'title: Dump',
        'description: One line',
        'date: 2026-08-04',
        '---',
        '',
        '# Dump',
        '',
        '## Ready',
        '',
        row,
        '',
      ].join('\n')

    const cluster = (fixes: readonly string[]): string =>
      [
        '---',
        'title: Cluster',
        'description: One line',
        '---',
        '',
        ...fixes.flatMap((fix, index) => [
          `### ${index + 1}. Item`,
          '',
          '- **Problem:** a defect',
          `- **Fix:** ${fix}`,
          '- **Worth it:** Yes.',
          '- **You:**',
          '',
        ]),
      ].join('\n')

    it('should report a bundle sharing a folder and no file', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: `01-web.md` items 1 and 2, sharing `web/`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/b.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toMatchObject([
        { kind: 'bundle-unshared', record: 'dump' },
      ])
      expect(outcome.structure).toEqual([])
    })

    it('should report nothing for a bundle whose items cite the file', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: `01-web.md` items 1 and 2, sharing `web/a.ts`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/a.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome).toMatchObject({ findings: [], structure: [] })
    })

    it('should report an unresolvable row under structure and leave findings empty', async () => {
      await seedFolder('intake', 'dump', {
        '00-overview.md': overview(
          '- Bundle web: every item in the cluster, sharing `web/a.ts`',
        ),
        '01-web.md': cluster(['edit `web/a.ts`', 'edit `web/a.ts`']),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'dump')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toEqual([])
      expect(outcome.structure).toMatchObject([
        { criterion: 'bundle-unresolved', subject: '00-overview.md', line: 11 },
      ])
    })
  })

  it('should carry the record name on every plan finding', async () => {
    await seedPlan('feature-broken.md', '# Broken\n')
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(
      outcome.findings.every((f) => f.record === 'feature-broken.md'),
    ).toBe(true)
  })

  it('should report a groundwork track missing its README and state file', async () => {
    await seedFolder('groundwork', 'skew', {
      '02-topic.md': frontmatter('title: Topic\ndescription: One line'),
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(kinds(outcome.findings)).toEqual(['index-missing', 'state-missing'])
  })

  const track = (extra: Record<string, string>) =>
    seedFolder('groundwork', 'skew', {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': frontmatter('title: State\ndescription: One line'),
      ...extra,
    })
  const decision = frontmatter('title: Decision\ndescription: One line')
  const handoff = frontmatter('title: Handoff\ndescription: One line')

  it('should report nothing on a track closed on its decision alone', async () => {
    await track({ '06-decision.md': decision })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      records: 1,
      findings: [],
    })
  })

  it('should report nothing on a legacy track closed with a handoff', async () => {
    await track({ '06-decision.md': decision, '07-next-session.md': handoff })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      records: 1,
      findings: [],
    })
  })

  it('should report a track holding a handoff with no decision', async () => {
    await track({ '07-next-session.md': handoff })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toMatchObject([
      { kind: 'closing-partial', subject: '06-' },
    ])
  })

  it('should report a pause note left beside a decision', async () => {
    await track({ '06-decision.md': decision, '99-next-session.md': handoff })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings).toMatchObject([
      { kind: 'closing-partial', subject: '99-next-session.md' },
    ])
  })

  it('should report nothing on a live track holding a pause note', async () => {
    await track({ '99-next-session.md': handoff })

    expect(await validateRecords(ROOT, 'groundwork')).toMatchObject({
      ok: true,
      findings: [],
    })
  })

  it('should report an index file carrying no opening date', async () => {
    await seedFolder('groundwork', 'skew', {
      'README.md': frontmatter('title: Skew\ndescription: One line'),
      '01-current-state.md': frontmatter('title: State\ndescription: One line'),
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(kinds(outcome.findings)).toEqual(['date-malformed'])
  })

  it('should report a file missing frontmatter fields', async () => {
    await seedFolder('groundwork', 'skew', {
      'README.md': frontmatter(
        'title: Skew\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-current-state.md': '# State\n',
    })
    const outcome = await validateRecords(ROOT, 'groundwork')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'frontmatter-incomplete',
      message: 'carries no title and no description.',
    })
  })

  it('should skip the item check on the intake handoff file', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '99-next-session.md': [
        '---',
        'title: Handoff',
        'description: One line',
        '---',
        '',
        '### A heading that is not an item',
        '',
      ].join('\n'),
    })

    expect(await validateRecords(ROOT, 'intake')).toMatchObject({
      ok: true,
      findings: [],
    })
  })

  it('should report an intake item whose frontmatter will not parse', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '05-groundwork.md': frontmatter(
        'title: Groundwork\ndescription: Demo: a colon',
      ),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'frontmatter-incomplete',
      record: 'overview',
    })
  })

  it('should report a malformed item inside an intake cluster', async () => {
    await seedFolder('intake', 'overview', {
      '00-overview.md': frontmatter(
        'title: Dump\ndescription: One line\ndate: 2026-08-04',
      ),
      '01-standards.md': [
        '---',
        'title: Standards',
        'description: One line',
        '---',
        '',
        '### 1. The format sits in three places',
        '',
        '- **Problem:** three surfaces state it',
        '',
      ].join('\n'),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.findings[0]).toMatchObject({
      kind: 'item-incomplete',
      record: 'overview',
    })
  })

  describe('drive log', () => {
    const overview = frontmatter(
      'title: Drive\ndescription: One line\ndate: 2026-10-27',
    )

    function driveLog(...finding: string[]): string {
      return [
        '# Drive log',
        '',
        '| Setup  | Value     |',
        '| ------ | --------- |',
        '| Commit | `5898e3f` |',
        '',
        '## 01. Layers click leaves a half-hidden frame in place',
        '',
        '`minor` · operator · developer',
        '',
        ...finding,
        '',
      ].join('\n')
    }

    it('should report no structure entry on a long labeled field', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(`- **Saw:** ${'a'.repeat(300)}`),
      })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })

    it('should report a long unlabeled drive log bullet under its subject', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(`- Saw: ${'a'.repeat(300)}`),
      })
      const outcome = await validateRecords(ROOT, 'intake', 'drive')

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.findings).toEqual([])
      expect(outcome.structure).toMatchObject([
        {
          criterion: 'S4',
          record: 'drive',
          subject: 'evidence/drive-log.md',
          line: 11,
        },
      ])
    })

    it('should report nothing on a log in the finding shape', async () => {
      await seedFolder('intake', 'drive', {
        '00-overview.md': overview,
        'evidence/drive-log.md': driveLog(
          '- **Did:** clicked the frame in Layers',
          '- **Saw:** the view stayed put, with 64% of the frame under the panel edge',
          '- **Cause:** from code, the reveal acts only when the box is wholly outside the view',
          '- **Evidence:** `evidence/01-partial-no-pan.png`',
          '- **Decision (operator):** center the frame unless it is wholly visible',
        ),
      })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })

    it('should read an intake folder with no drive log as before', async () => {
      await seedFolder('intake', 'drive', { '00-overview.md': overview })

      expect(await validateRecords(ROOT, 'intake', 'drive')).toMatchObject({
        ok: true,
        findings: [],
        structure: [],
      })
    })
  })

  it('should count folders rather than the files inside them', async () => {
    await seedFolder('intake', 'first', {
      '00-overview.md': frontmatter(
        'title: One\ndescription: One line\ndate: 2026-08-04',
      ),
    })
    await seedFolder('intake', 'second', {
      '00-overview.md': frontmatter(
        'title: Two\ndescription: One line\ndate: 2026-08-04',
      ),
    })
    const outcome = await validateRecords(ROOT, 'intake')

    expect(outcome).toMatchObject({ ok: true, records: 2, findings: [] })
  })
})

describe('validating session maps', () => {
  async function seedBoard(files: Readonly<Record<string, string>>) {
    const dir = recordsDir(ROOT, 'sessions')
    mkdirSync(dir, { recursive: true })
    await Promise.all(
      Object.entries(files).map(([name, body]) =>
        writeFile(join(dir, name), body),
      ),
    )
  }

  function mapOf(words: number): string {
    const body = Array.from({ length: words }, () => 'word').join(' ')
    return `---\ntitle: Session map\ndescription: x\n---\n\n# Session map\n\n${body}\n`
  }

  it('should read session maps from the task board', () => {
    expect(recordsDir(ROOT, 'sessions')).toBe(join(ROOT, '.canon', 'tasks'))
  })

  it('should report a map over the cap without a finding', async () => {
    await seedBoard({
      'session-orchestrator.md': mapOf(639),
      'v1.2-a-task.md': mapOf(900),
      'session.md': mapOf(900),
    })
    const outcome = await validateRecords(ROOT, 'sessions')

    expect(outcome).toEqual({
      ok: true,
      kind: 'sessions',
      records: 1,
      findings: [],
      structure: [],
      length: [
        { record: 'session-orchestrator.md', words: 639, cap: 350, over: true },
      ],
    })
  })

  it('should narrow to the map a stem names', async () => {
    await seedBoard({
      'session-orchestrator.md': mapOf(10),
      'session-worker.md': mapOf(20),
    })
    const outcome = await validateRecords(ROOT, 'sessions', 'session-worker')

    expect(outcome).toMatchObject({
      ok: true,
      length: [
        { record: 'session-worker.md', words: 20, cap: 350, over: false },
      ],
    })
  })

  it('should refuse a stem with no map', async () => {
    await seedBoard({ 'session-orchestrator.md': mapOf(10) })
    const outcome = await validateRecords(ROOT, 'sessions', 'session-absent')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-record' })
  })

  it('should refuse a project with no task board', async () => {
    const outcome = await validateRecords(ROOT, 'sessions')

    expect(outcome).toMatchObject({ ok: false, reason: 'no-folder' })
  })

  it('should carry no length on another kind', async () => {
    await seedPlan('feature-plan-standards.md', conformingPlan())
    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome).not.toHaveProperty('length')
  })
})
