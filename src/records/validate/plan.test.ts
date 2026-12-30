import { describe, expect, it } from 'vitest'
import {
  checkItems,
  checkPlan,
  checkPlanEvidence,
  type FindingKind,
  splitPlanSections,
} from '@/records/validate'
import {
  kinds,
  conformingPlan,
  EVIDENCE_LINE,
  withEvidence,
  useRoot,
} from '@/records/validate/fixture'

useRoot()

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

    it.each([
      [
        'built against',
        ['- `canon/design/button/`: built against, the resting state'],
      ],
      [
        'redrawn',
        ['- `canon/design/button/`: redrawn, the pressed state gains a ring'],
      ],
      ['no role', ['- `canon/design/button/`: the pressed state']],
      [
        'a wrapped reason',
        ['- `canon/design/button/`:', '  the pressed state'],
      ],
      ['no reason', ['- `canon/design/button/dark.html`']],
    ])(
      'should point an entry citing the design folder with %s at the board',
      (_form, entry) => {
        const body = uiPlan(['## Design references', '', ...entry, ''])
        const findings = checkPlan('feature-a-b.md', body)

        expect(kinds(findings)).toEqual(['design-folder-cited'])
        expect(findings[0].message).toContain(
          '.canon/board/<project>/<page>/<frame>.html',
        )
      },
    )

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
        '`src/app/foo.html`',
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
    const PRESENT = new Set([
      '',
      'src',
      'src/real.ts',
      'src/dir',
      'src/records',
    ])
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

    it.each([
      [
        'a quoted help page in place of a link',
        '- `gh pr view --help`, backing the pick: "the exact words"',
      ],
      ['none with a reason', '- `gh`: none, the plan only names it'],
    ])('should accept %s', (_case, entry) => {
      expect(checkPlan('feature-a-b.md', withSources(entry))).toEqual([])
    })

    it.each([
      ['none with no reason', '- `gh`: none'],
      ['a help page with no quote', '- `gh pr view --help`, backing the pick'],
      ['a command that is no help page', '- `gh pr view`: "the exact words"'],
    ])('should report %s', (_case, entry) => {
      expect(kinds(checkPlan('feature-a-b.md', withSources(entry)))).toEqual([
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
