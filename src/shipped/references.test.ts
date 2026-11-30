import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import {
  isShippedCorpus,
  REFERENCE_MARKER,
  referencesIn,
  SHIPPED_CORPORA,
} from '@/shipped/references'

describe('referencesIn', () => {
  // No test in this block exercises a `docs/`-shaped token, and the `DOCS_PATH` describe owns one.
  let noDocsRoot: string

  beforeAll(() => {
    noDocsRoot = mkdtempSync(join(tmpdir(), 'canon-references-no-docs-'))
  })

  afterAll(() => {
    rmSync(noDocsRoot, { recursive: true, force: true })
  })

  it('should report a bare pull request number', () => {
    expect(
      referencesIn(
        'claude/skills/alpha/SKILL.md',
        'The poll told an operator the opposite of what the worker said in #1307.',
        noDocsRoot,
      ),
    ).toEqual([
      {
        file: 'claude/skills/alpha/SKILL.md',
        line: 1,
        kind: 'pull-request',
        text: '#1307',
      },
    ])
  })

  it('should report a bare commit sha', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        'Measured at `6c273324`.',
        noDocsRoot,
      ),
    ).toEqual([
      {
        file: 'docs/agents/alpha.md',
        line: 1,
        kind: 'commit',
        text: '6c273324',
      },
    ])
  })

  it('should report an all-digit sha, which requiring a letter would drop', () => {
    const found = referencesIn(
      'claude/skills/alpha/SKILL.md',
      'against `5653721`',
      noDocsRoot,
    )

    expect(found).toHaveLength(1)
    expect(found[0]?.kind).toBe('commit')
    expect(found[0]?.text).toBe('5653721')
  })

  it('should report a seven-digit measurement, which admitting an all-digit sha admits with it', () => {
    const found = referencesIn(
      'docs/agents/alpha.md',
      'The sweep read 2119000 paragraphs.',
      noDocsRoot,
    )

    expect(found).toHaveLength(1)
    expect(found[0]?.kind).toBe('commit')
  })

  it('should let the marker answer a seven-digit measurement, since no narrowing can', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        `The sweep read 2119000 paragraphs. <!-- ${REFERENCE_MARKER}: a count, not a commit -->`,
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should report a pull request number qualified with its own repository', () => {
    expect(
      referencesIn(
        'claude/skills/alpha/SKILL.md',
        'Measured on `erclx/canon#1299`.',
        noDocsRoot,
      ),
    ).toEqual([
      {
        file: 'claude/skills/alpha/SKILL.md',
        line: 1,
        kind: 'pull-request',
        text: 'erclx/canon#1299',
        selfCitation: true,
      },
    ])
  })

  it('should pass the qualified form a shipped body already carries', () => {
    expect(
      referencesIn(
        'claude/skills/session-worktree/SKILL.md',
        'Tracked upstream as `anthropics/claude-code#58345`, closed as not planned.',
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should report a sha qualified with its own repository', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        'A pass written against `erclx/canon@5653721`.',
        noDocsRoot,
      ),
    ).toEqual([
      {
        file: 'docs/agents/alpha.md',
        line: 1,
        kind: 'commit',
        text: 'erclx/canon@5653721',
        selfCitation: true,
      },
    ])
  })

  it('should pass a Tailwind arbitrary hex color, which an unbounded pattern reads as #316', () => {
    expect(
      referencesIn(
        'governance/rules/framework/tailwind.md',
        '- Use arbitrary values (`bg-[#316ff6]`) instead.',
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should pass a hex color long enough to reach the sha floor', () => {
    expect(
      referencesIn(
        'standards/design.md',
        'as in `` `#ffffff ? verify` ``',
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should pass a sha embedded in a path segment', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        'Written to `.canon/review/6c273324/report.md`.',
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should report every token on a line rather than the line once', () => {
    const found = referencesIn(
      'claude/skills/role-orchestrator/references/orchestrator-poll.md',
      'Measured on `#1299`, where a pass written against `5653721` landed stamped `a5ceb40`.',
      noDocsRoot,
    )

    expect(found.map((reference) => reference.text)).toEqual([
      '#1299',
      '5653721',
      'a5ceb40',
    ])
  })

  it('should mute a reference marked on its own line', () => {
    expect(
      referencesIn(
        'standards/publish.md',
        `Write \`#123\` there. <!-- ${REFERENCE_MARKER}: illustrates the form this section defines -->`,
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should mute a reference marked on the line above', () => {
    expect(
      referencesIn(
        'standards/diagrams.md',
        `<!-- ${REFERENCE_MARKER}: illustrates the verified field's format -->\nas in \`73e9a3f8 2026-08-02\`.`,
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should mute a same-repository illustration of a date-exclusion clause', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        `Runs on \`erclx/canon#632\` and \`erclx/canon#634\` landed 2026-08-02. <!-- ${REFERENCE_MARKER}: illustrates the input shape the rule reads -->`,
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should mute a same-repository illustration of a definition-versus-edit-target bullet', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        `A bullet can cite where something is defined while claiming an edit somewhere else, as \`erclx/canon#1274\` does. <!-- ${REFERENCE_MARKER}: illustrates the input shape the rule reads -->`,
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should ignore a bare marker token carrying no reason', () => {
    expect(
      referencesIn(
        'standards/publish.md',
        `Write \`#1234\` there. <!-- ${REFERENCE_MARKER} -->`,
        noDocsRoot,
      ),
    ).toHaveLength(1)
  })

  it('should report nothing in prose carrying no reference', () => {
    expect(
      referencesIn(
        'docs/agents/alpha.md',
        'The count reads low, and it errs.',
        noDocsRoot,
      ),
    ).toEqual([])
  })

  it('should carry the one-based line a reader clicks', () => {
    const found = referencesIn(
      'docs/agents/alpha.md',
      'first\nsecond\nsee `#5160`',
      noDocsRoot,
    )

    expect(found[0]?.line).toBe(3)
  })

  describe('hex colors', () => {
    const pullRequest = (file: string, line: number, text: string) => ({
      file,
      line,
      kind: 'pull-request',
      text,
    })

    it('should pass a digit-only hex color in a stylesheet declaration', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/assets/tokens.css',
          '  --text: #111111;',
          noDocsRoot,
        ),
      ).toEqual([])
    })

    it('should pass a digit-only hex color in a quoted markup attribute', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/assets/arrow.svg',
          '<path fill="#111" d="M0 0"/>',
          noDocsRoot,
        ),
      ).toEqual([])
    })

    it.each(['`#111`', '`#111111`', '`#11111111`'])(
      'should pass %s alone in a code span',
      (span) => {
        expect(
          referencesIn(
            'claude/skills/alpha/SKILL.md',
            `- The cursor is a ${span} arrow`,
            noDocsRoot,
          ),
        ).toEqual([])
      },
    )

    it('should report a pull request cited in a stylesheet comment', () => {
      const file = 'claude/skills/alpha/assets/tokens.css'

      expect(referencesIn(file, '/* see #3280 */', noDocsRoot)).toEqual([
        pullRequest(file, 1, '#3280'),
      ])
    })

    it('should report a comment citation while passing the color beside it', () => {
      const file = 'claude/skills/alpha/assets/tokens.css'

      expect(
        referencesIn(file, '  --text: #111111; /* see #3280 */', noDocsRoot),
      ).toEqual([pullRequest(file, 1, '#3280')])
    })

    it('should report a citation inside a stylesheet comment spanning lines', () => {
      const file = 'claude/skills/alpha/assets/tokens.css'

      expect(referencesIn(file, '/*\n  fixed in #111\n*/', noDocsRoot)).toEqual(
        [pullRequest(file, 2, '#111')],
      )
    })

    it.each(['tokens.scss', 'tokens.sass', 'tokens.less'])(
      'should report a citation in a line comment in %s while passing the color beside it',
      (name) => {
        const file = `claude/skills/alpha/assets/${name}`

        expect(
          referencesIn(file, '$text: #111111; // see #3280', noDocsRoot),
        ).toEqual([pullRequest(file, 1, '#3280')])
      },
    )

    it('should pass a color after a protocol-relative url in a css file, which has no line comment', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/assets/tokens.css',
          '  background: url(//cdn.test/a.png) #111111;',
          noDocsRoot,
        ),
      ).toEqual([])
    })

    it.each(['--x: #11111;', '--x: #1111111;'])(
      'should report %s, a digit run no CSS color takes',
      (declaration) => {
        const file = 'claude/skills/alpha/assets/tokens.css'

        expect(referencesIn(file, declaration, noDocsRoot)).toHaveLength(1)
      },
    )

    it('should report a four-digit number alone in a code span', () => {
      const file = 'claude/skills/alpha/SKILL.md'

      expect(referencesIn(file, 'Shipped in `#3280`.', noDocsRoot)).toEqual([
        pullRequest(file, 1, '#3280'),
      ])
    })

    it('should report a three-digit number in prose', () => {
      const file = 'claude/skills/alpha/SKILL.md'

      expect(referencesIn(file, 'Fixed in #111.', noDocsRoot)).toEqual([
        pullRequest(file, 1, '#111'),
      ])
    })

    it('should report a same-repository citation in a stylesheet', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/assets/tokens.css',
          '/* erclx/canon#3280 */',
          noDocsRoot,
        ),
      ).toEqual([
        {
          ...pullRequest(
            'claude/skills/alpha/assets/tokens.css',
            1,
            'erclx/canon#3280',
          ),
          selfCitation: true,
        },
      ])
    })
  })

  describe('DOCS_PATH', () => {
    let root: string

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'canon-references-'))
      const real = join(root, 'docs/agents/real.md')
      mkdirSync(dirname(real), { recursive: true })
      writeFileSync(real, 'placeholder\n')
    })

    afterEach(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it('should report a docs path that resolves against the checkout', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Read `docs/agents/real.md` for the reference shape.',
          root,
        ),
      ).toEqual([
        {
          file: 'claude/skills/alpha/SKILL.md',
          line: 1,
          kind: 'docs-path',
          text: 'docs/agents/real.md',
        },
      ])
    })

    it("should pass a docs path that names a target's own tree rather than this checkout's", () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Write the fixture to `docs/retry.md`.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a resolving docs path cited from inside the docs/ corpus itself', () => {
      expect(
        referencesIn(
          'docs/agents/rule-citations.md',
          'See `docs/agents/real.md` for the shape a citation takes.',
          root,
        ),
      ).toEqual([])
    })

    it('should mute a resolving docs path marked as deliberate', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `Read \`docs/agents/real.md\` for the reference shape. <!-- ${REFERENCE_MARKER}: illustrates the resolving form -->`,
          root,
        ),
      ).toEqual([])
    })

    it('should pass a bracketed docs path illustrating a placeholder shape', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Read `docs/<domain>.md` for the reference shape.',
          root,
        ),
      ).toEqual([])
    })
  })

  describe('STANDARDS_CALL', () => {
    it('should report a canon standards call in a shipped skill body', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Run `canon standards markdown` before the first edit.',
          noDocsRoot,
        ),
      ).toEqual([
        {
          file: 'claude/skills/alpha/SKILL.md',
          line: 1,
          kind: 'retired-verb',
          text: 'canon standards',
        },
      ])
    })

    it('should report a canon standards call in a governance rule', () => {
      expect(
        referencesIn(
          'governance/rules/alpha/100-alpha.md',
          '- Read `canon standards tasks` before writing a task.',
          noDocsRoot,
        ),
      ).toHaveLength(1)
    })

    it('should pass a page name sharing the prefix, which names a file rather than a call', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'See the canon standards-audit page history.',
          noDocsRoot,
        ),
      ).toEqual([])
    })

    it('should report a call inside the docs/ corpus', () => {
      expect(
        referencesIn(
          'docs/agents/alpha.md',
          'Run `canon standards markdown`.',
          noDocsRoot,
        ),
      ).toEqual([
        {
          file: 'docs/agents/alpha.md',
          line: 1,
          kind: 'retired-verb',
          text: 'canon standards',
        },
      ])
    })

    it('should mute a marked call in docs/ without muting a second one beside it', () => {
      expect(
        referencesIn(
          'docs/target/alpha.md',
          `\`canon standards\` is gone. <!-- ${REFERENCE_MARKER}: says the verb is gone -->\n\nRun \`canon standards markdown\`.`,
          noDocsRoot,
        ),
      ).toEqual([
        {
          file: 'docs/target/alpha.md',
          line: 3,
          kind: 'retired-verb',
          text: 'canon standards',
        },
      ])
    })

    it('should mute a call marked as deliberate', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `Run \`canon standards markdown\`. <!-- ${REFERENCE_MARKER}: names the retired verb on purpose -->`,
          noDocsRoot,
        ),
      ).toEqual([])
    })
  })

  describe('RULE_PATH', () => {
    let root: string

    beforeAll(() => {
      root = mkdtempSync(join(tmpdir(), 'canon-references-rule-'))
    })

    afterAll(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it('should report a rule path that resolves against the checkout', () => {
      expect(
        referencesIn(
          'claude/skills/design-pick/SKILL.md',
          "Write scratch to `.claude/rules/canon/canon/scratch.md`'s location.",
          root,
        ),
      ).toEqual([
        {
          file: 'claude/skills/design-pick/SKILL.md',
          line: 1,
          kind: 'rule-path',
          text: '.claude/rules/canon/canon/scratch.md',
        },
      ])
    })

    it('should pass a folder mention that names no rule file', () => {
      expect(
        referencesIn(
          'claude/skills/write-rule/SKILL.md',
          'Project rules live under `.claude/rules/project/`, beside index.md.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a rule path illustrating a placeholder shape', () => {
      expect(
        referencesIn(
          'claude/skills/write-rule/SKILL.md',
          'Repoint the citation at `.claude/rules/project/<subdir>/<slug>.md`.',
          root,
        ),
      ).toEqual([])
    })

    it("should pass a rule path cited from a skill's own REQUIREMENT.md, which a maintainer reads rather than a session", () => {
      expect(
        referencesIn(
          'claude/skills/task-create/REQUIREMENT.md',
          'See `.claude/rules/canon/canon/tasks.md` for the file shape.',
          root,
        ),
      ).toEqual([])
    })

    it('should mute a rule path marked as deliberate', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `See \`.claude/rules/canon/canon/scratch.md\` for the shape. <!-- ${REFERENCE_MARKER}: illustrates the bare form the rule bans -->`,
          root,
        ),
      ).toEqual([])
    })
  })

  describe('SOURCE_PATH', () => {
    const root = '/nonexistent-root'

    it('should report a concrete stack configs path in a skill body', () => {
      expect(
        referencesIn(
          'claude/skills/deploy-app/references/cloudflare.md',
          'Copy `tooling/base/configs/wrangler.toml` into place.',
          root,
        ),
      ).toEqual([
        {
          file: 'claude/skills/deploy-app/references/cloudflare.md',
          line: 1,
          kind: 'source-path',
          text: 'tooling/base/configs/wrangler.toml',
        },
      ])
    })

    it('should report a placeholder stack seeds path, which no target holds under any name', () => {
      expect(
        referencesIn(
          'claude/skills/plan-change/references/plan.md',
          'A counterpart under `tooling/<stack>/seeds/` ships with it.',
          root,
        ).map((reference) => [reference.kind, reference.text]),
      ).toEqual([['source-path', 'tooling/<stack>/seeds/']])
    })

    it('should report a brace group listing either folder', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Never cite `tooling/<stack>/{configs,seeds}/` here, nor `tooling/base/{seeds}/x`.',
          root,
        ).map((reference) => reference.text),
      ).toEqual(['tooling/<stack>/{configs,seeds}/', 'tooling/base/{seeds}/x'])
    })

    it('should pass a brace group listing neither folder', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Read `tooling/base/{manifest,reference}.toml`.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a stack manifest, a bare tooling mention, and a tooling verb', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Read `tooling/base/manifest.toml`, the `tooling/` category, and run `canon tooling sync`.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a path whose tooling segment belongs to another tree', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'See `foo/tooling/base/configs/x.json`.',
          root,
        ),
      ).toEqual([])
    })

    it("should pass a source path cited from a skill's own REQUIREMENT.md", () => {
      expect(
        referencesIn(
          'claude/skills/alpha/REQUIREMENT.md',
          'Seeds live in `tooling/base/seeds/`.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a source path outside claude/skills/', () => {
      expect(
        referencesIn(
          'docs/agents/alpha.md',
          'Seeds live in `tooling/base/seeds/`.',
          root,
        ),
      ).toEqual([])
      expect(
        referencesIn(
          'governance/rules/canon/alpha.md',
          'Seeds live in `tooling/base/seeds/`.',
          root,
        ),
      ).toEqual([])
    })

    it('should mute a source path marked on its own line', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `Seeds live in \`tooling/base/seeds/\`. <!-- ${REFERENCE_MARKER}: illustrates the banned form -->`,
          root,
        ),
      ).toEqual([])
    })

    it('should mute a source path marked on the line above', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `<!-- ${REFERENCE_MARKER}: illustrates the banned form -->\nSeeds live in \`tooling/base/seeds/\`.`,
          root,
        ),
      ).toEqual([])
    })
  })

  describe('PHASE_LABEL', () => {
    let root: string

    beforeAll(() => {
      root = mkdtempSync(join(tmpdir(), 'canon-references-phase-'))
    })

    afterAll(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it('should report a bare phase-label-shaped token', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Named the task `v28.1-trigger-escalation` for tracking.',
          root,
        ),
      ).toEqual([
        {
          file: 'claude/skills/alpha/SKILL.md',
          line: 1,
          kind: 'phase-label',
          text: 'v28.1',
        },
      ])
    })

    it('should pass a bare major version with no decimal group', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          'Inserting a half-step between two existing labels (a `v1.5` between `v1` and `v2`) is fine.',
          root,
        ),
      ).toEqual([
        {
          file: 'claude/skills/alpha/SKILL.md',
          line: 1,
          kind: 'phase-label',
          text: 'v1.5',
        },
      ])
    })

    it('should pass a three-group semver tag, which a two-group phase label never carries', () => {
      expect(
        referencesIn(
          'docs/agents/comments.md',
          'canon comments scan --since v0.5.0',
          root,
        ),
      ).toEqual([])
    })

    it('should mute a phase-label-shaped token marked as an illustration', () => {
      expect(
        referencesIn(
          'standards/versioning.md',
          `Inserting a half-step between two existing labels (a \`v1.5\` between \`v1\` and \`v2\`) is fine. <!-- ${REFERENCE_MARKER}: illustrates the renumbering rule's own format -->`,
          root,
        ),
      ).toEqual([])
    })
  })

  describe('DATED_STAMP', () => {
    let root: string

    beforeAll(() => {
      root = mkdtempSync(join(tmpdir(), 'canon-references-dated-'))
    })

    afterAll(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it.each([
      [
        'a measured-on date in a code span',
        'The mobile session opens at 360 wide, measured on `2026-11-08`, so resize first.',
        '2026-11-08',
      ],
      [
        'a checked-against line whose links sit between the verb and the date',
        'Checked against the [skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) page on `2026-11-19`.',
        '2026-11-19',
      ],
      [
        'a checked-against line keeping a version before a bare date',
        'Run it from the project root, checked against shadcn `4.23.0` on 2026-11-22.',
        '2026-11-22',
      ],
      ['a verified-on date', 'Verified on 2026-01-01.', '2026-01-01'],
      ['a tested-on date', 'tested on 2026-01-01', '2026-01-01'],
      ['a confirmed-on date', 'Confirmed on 2026-01-01.', '2026-01-01'],
    ])('should report %s', (_shape, line, date) => {
      expect(
        referencesIn('claude/skills/alpha/references/alpha.md', line, root),
      ).toEqual([
        {
          file: 'claude/skills/alpha/references/alpha.md',
          line: 1,
          kind: 'dated-stamp',
          text: date,
        },
      ])
    })

    it('should pass a finding label, which carries a date and no provenance verb', () => {
      expect(
        referencesIn(
          'claude/skills/task-create/references/tasks.md',
          '- Open each finding with a bold label naming its source and date, as in `- **planner, 2026-10-11:** <finding>`.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a bare date', () => {
      expect(
        referencesIn(
          'docs/agents/alpha.md',
          'The release cut on 2026-11-30.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a ledger row, where a read date is the provenance it holds', () => {
      expect(
        referencesIn(
          'governance/ledger/canon/git.md',
          '- Folded on 2026-11-28 into the routing bullet, checked on 2026-11-28.',
          root,
        ),
      ).toEqual([])
    })

    it('should pass a marked line', () => {
      expect(
        referencesIn(
          'claude/skills/alpha/SKILL.md',
          `Measured on 2026-11-08. <!-- ${REFERENCE_MARKER}: the date is the point -->`,
          root,
        ),
      ).toEqual([])
    })
  })
})

describe('isShippedCorpus', () => {
  it.each(SHIPPED_CORPORA)('should include %s', (corpus) => {
    expect(isShippedCorpus(`${corpus}/alpha.md`)).toBe(true)
  })

  it('should exclude a tree the files field negates', () => {
    expect(isShippedCorpus('scripts/eval/run.sh')).toBe(false)
  })

  it('should exclude the scenario tree, which sits under no corpus', () => {
    expect(isShippedCorpus('sandbox/claude/review.sh')).toBe(false)
  })

  it('should exclude a test file, which no tarball carries', () => {
    expect(isShippedCorpus('scripts/lib/worktree.test.ts')).toBe(false)
  })

  it('should exclude a corpus whose reader already holds this repository', () => {
    expect(isShippedCorpus('canon/context/development/gates.md')).toBe(false)
    expect(isShippedCorpus('internal/rules/claude/authoring-layout.md')).toBe(
      false,
    )
    expect(isShippedCorpus('wiki/claude/worktrees.md')).toBe(false)
    expect(isShippedCorpus('src/design/tokens.ts')).toBe(false)
  })

  it('should not match a corpus name as a bare prefix of another path', () => {
    expect(isShippedCorpus('docs-site/alpha.md')).toBe(false)
    expect(isShippedCorpus('standards-archive/alpha.md')).toBe(false)
  })
})
