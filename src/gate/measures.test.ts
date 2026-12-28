import { execaSync } from 'execa'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BASELINE_REL } from '@/audits/baseline'
import {
  BULLET_LEDGER_SKILLS,
  LEDGER_SKILLS,
  PRACTICE_SKILLS,
  skillLedgerPath,
} from '@/claude/skills-audit'
import { CLIENT_COMMAND_MARKER } from '@/gate/client-commands'
import { gitEnv } from '@/git/env'
import type { CommandResult, MeasureContext } from '@/gate/measures'
import {
  canonicalRecords,
  auditSet,
  auditsBaselineRel,
  clientCommandCitations,
  configFiles,
  designProse,
  deviceClasses,
  documentCeiling,
  folderEchoedNames,
  isFolderEchoedName,
  markdownBans,
  rawFieldFileReference,
  recordIdempotence,
  SANDBOX_ASSERTED_FLOOR,
  SANDBOX_UNDECLARED_CEILING,
  sandboxCoverage,
  shippedReferences,
  SKILL_DESCRIPTION_CAP,
  skillDescriptionTotal,
  skillFamily,
  skillPracticeShape,
  skillProvenance,
  unreferencedRules,
  visualPathGlobs,
} from '@/gate/measures'
import { cliRunner } from '@/gate/sequencer'
import { buildGovCatalog } from '@/gov/list'
import { REFERENCE_MARKER } from '@/shipped/references'

describe('auditsBaselineRel', () => {
  it('should agree with the path audits/baseline.ts writes when the project has not moved', () => {
    const root = mkdtempSync(join(tmpdir(), 'canon-measures-'))
    try {
      expect(auditsBaselineRel(root)).toBe(BASELINE_REL)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('auditSet', () => {
  it('should invoke audits run scoped to tracked and per-machine, excluding upstream', async () => {
    const seen: string[][] = []

    await auditSet({
      root: '/nowhere',
      ci: false,
      run: async () => {
        throw new Error('auditSet reads the CLI and nothing else')
      },
      cli: async (argv) => {
        seen.push([...argv])
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({
            summary: { grown: 0, facts: 0, unmeasured: 0 },
          })}\n`,
          stderr: '',
          all: '',
        }
      },
    })

    expect(seen).toEqual([
      [
        'audits',
        'run',
        '--corpus',
        'tracked',
        '--corpus',
        'per-machine',
        '--json',
      ],
    ])
  })
})

describe('recordIdempotence', () => {
  const refuse = () => {
    throw new Error('recordIdempotence reads the CLI and nothing else')
  }

  const context = (result: Partial<CommandResult>): MeasureContext => ({
    root: '/nowhere',
    ci: false,
    run: refuse,
    cli: async () => ({
      exitCode: 0,
      stdout: '',
      stderr: '',
      all: '',
      ...result,
    }),
  })

  // A readable tree, where exit `2` is a plan drawn and left unwritten.
  const planned = (
    moves: readonly unknown[],
    rewritten: number,
    paths: readonly unknown[] = [],
  ): Partial<CommandResult> => ({
    exitCode: moves.length === 0 && rewritten === 0 ? 0 : 2,
    stdout: `${JSON.stringify({ moves, rewritten, paths })}\n`,
  })

  const cited = [
    { path: 'canon/context/development/scratch.md', rewritten: 1 },
    { path: 'canon/context/sandbox.md', rewritten: 1 },
  ]

  it('passes where the records have moved and a re-run would rewrite nothing', async () => {
    const report = await recordIdempotence(context(planned([], 0)))

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('rewrites nothing')
  })

  it('fails where the records have moved and a citation still names the old root', async () => {
    const report = await recordIdempotence(context(planned([], 2)))

    expect(report.failure).toContain('2 citation(s) still name the old root')
    expect(report.failure).toContain('canon-keep-record-root')
  })

  it('fails where only a covered ignore line is left to drop', async () => {
    const report = await recordIdempotence(
      context({
        exitCode: 2,
        stdout: '{"moves":[],"rewritten":0,"dropped":1,"paths":[]}\n',
      }),
    )

    expect(report.failure).toContain('1 citation(s) still name the old root')
    expect(report.failure).toContain('rewrite or drop')
  })

  it('names each file the sweep would rewrite, so the count is actionable', async () => {
    const report = await recordIdempotence(context(planned([], 2, cited)))

    expect(report.emissions.map((emission) => emission.text)).toEqual([
      'canon/context/development/scratch.md (1)',
      'canon/context/sandbox.md (1)',
    ])
  })

  it('keeps the finding where the payload names no path to list', async () => {
    const report = await recordIdempotence(
      context({ exitCode: 2, stdout: '{"moves":[],"rewritten":2}\n' }),
    )

    expect(report.failure).toContain('2 citation(s)')
    expect(report.emissions).toEqual([])
  })

  it('reports without failing where the folders have yet to move', async () => {
    const move = { from: '.claude/memory', to: '.canon/memory' }

    const report = await recordIdempotence(context(planned([move], 14)))

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('1 record folder(s)')
    expect(report.emissions[0]?.text).toContain('14 citation(s)')
  })

  it('reads a refusal exit as unmeasured rather than as a pass', async () => {
    const report = await recordIdempotence(context({ exitCode: 1 }))

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('exit 1')
  })

  it('reads a payload carrying no plan as unmeasured', async () => {
    const report = await recordIdempotence(
      context({ exitCode: 2, stdout: 'not a record\n' }),
    )

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('carried no plan')
  })
})

describe('shippedReferences', () => {
  let root: string

  const refuse = () => {
    throw new Error('shippedReferences runs no command')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (path: string, content: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-shipped-references-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reads a corpus carrying no reference as a pass', async () => {
    write('claude/skills/alpha/SKILL.md', 'The count reads low.\n')
    write(
      'docs/agents/alpha.md',
      'Qualified as `anthropics/claude-code#58345`.\n',
    )

    const report = await shippedReferences(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('No unresolvable reference')
  })

  it('fails on a same-repository citation whether or not it is qualified', async () => {
    write('docs/agents/alpha.md', 'Measured on `erclx/canon#1299`.\n')

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain('erclx/canon#1299')
    expect(report.emissions[0]?.text).toContain("this repository's own history")
  })

  it('fails on a bare reference and names the file and line', async () => {
    write('claude/skills/alpha/SKILL.md', 'first\nsee #1307 for the poll\n')

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain(
      'claude/skills/alpha/SKILL.md:2',
    )
    expect(report.emissions[0]?.text).toContain('#1307')
  })

  it('emits every hit before failing, so one push repairs the whole set', async () => {
    write('claude/skills/alpha/SKILL.md', 'on `#1299` against `5653721`\n')
    write('docs/agents/alpha.md', 'measured at `6c273324`\n')

    const report = await shippedReferences(context())

    expect(report.failure).toContain('3 references')
    expect(report.emissions).toHaveLength(3)
  })

  it('fails on a dated stamp and names the ledger or the commit as its home', async () => {
    write(
      'tooling/web/reference.md',
      'Run it from the project root, checked against shadcn `4.23.0` on 2026-11-22.\n',
    )

    const report = await shippedReferences(context())

    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain('tooling/web/reference.md:1')
    expect(report.emissions[0]?.text).toContain('2026-11-22')
    expect(report.failure).toContain('ledger row or the commit')
  })

  it('reads a tree carrying none of the corpora as unmeasured', async () => {
    write('src/design/tokens.ts', "const ink = '#191512'\n")

    const report = await shippedReferences(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions).toEqual([])
    expect(report.unmeasured).toContain('no shipped file was read')
  })

  it('passes over a tree the files field negates', async () => {
    write('sandbox/claude/review.sh', '# see #1307\n')
    write('scripts/lib/ui.sh', 'resolve the root\n')

    const report = await shippedReferences(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('No unresolvable reference')
  })

  it('reaches a seed behind a dotted segment, which is half of what tooling ships', async () => {
    write('tooling/base/seeds/.claude/context/ci.md', 'landed in #1250\n')

    const report = await shippedReferences(context())

    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain(
      'tooling/base/seeds/.claude/context/ci.md:1',
    )
  })

  it('passes over a marked illustration', async () => {
    write(
      'standards/publish.md',
      `Write \`#123\` there. <!-- ${REFERENCE_MARKER}: illustrates the form this section defines -->\n`,
    )

    const report = await shippedReferences(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails on a docs path that resolves against the checkout, threading root through', async () => {
    write('docs/agents/real.md', 'placeholder\n')
    write(
      'claude/skills/alpha/SKILL.md',
      'Read `docs/agents/real.md` for the reference shape.\n',
    )

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions[0]?.text).toContain('docs/agents/real.md')
    expect(report.emissions[0]?.text).toContain('registry install')
  })

  it("passes a docs path that names a target's own tree rather than this checkout's", async () => {
    write(
      'claude/skills/alpha/SKILL.md',
      'Write the fixture to `docs/retry.md`.\n',
    )

    const report = await shippedReferences(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails on a bare phase-label-shaped token', async () => {
    write(
      'claude/skills/alpha/SKILL.md',
      'Named the task `v28.1-trigger-escalation` for tracking.\n',
    )

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions[0]?.text).toContain('v28.1')
    expect(report.emissions[0]?.text).toContain('no target holds')
  })

  it('fails on a bare rule path cited from a skill body', async () => {
    write(
      'claude/skills/alpha/SKILL.md',
      "Write scratch to `.claude/rules/canon/core/055-scratch.md`'s location.\n",
    )

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain(
      'claude/skills/alpha/SKILL.md:1',
    )
    expect(report.emissions[0]?.text).toContain(
      '.claude/rules/canon/core/055-scratch.md',
    )
    expect(report.emissions[0]?.text).toContain('canon gov sync')
  })

  it('fails on a stack source path cited from a skill body', async () => {
    write(
      'claude/skills/alpha/SKILL.md',
      'Copy `tooling/base/configs/wrangler.toml` into place.\n',
    )

    const report = await shippedReferences(context())

    expect(report.failure).toContain('One reference')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain(
      'claude/skills/alpha/SKILL.md:1 carries tooling/base/configs/wrangler.toml',
    )
    expect(report.emissions[0]?.text).toContain('stack source tree')
  })
})

describe('clientCommandCitations', () => {
  let root: string

  const refuse = () => {
    throw new Error('clientCommandCitations runs no command')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const git = (...args: string[]): string =>
    execaSync('git', ['-C', root, ...args], {
      env: gitEnv(),
      extendEnv: false,
    }).stdout

  const commit = (path: string, content: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
    git('add', '--all')
    git('commit', '-m', `add ${path}`)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-client-commands-'))
    git('init', '--initial-branch=main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    commit('README.md', 'seed\n')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a tree quoting the canonical form', async () => {
    commit(
      'docs/agents/worktrees.md',
      'Removal there goes through `claude rm <id>`.\n',
    )

    const report = await clientCommandCitations(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('No client command')
  })

  it('fails on a wrong argument and names the file and line', async () => {
    commit(
      'src/commands/worktrees.ts',
      // canon-allow-client-command: fixture for a wrong argument, not a real citation
      "first\ngoes through: claude rm '${name}'\n",
    )

    const report = await clientCommandCitations(context())

    expect(report.failure).toContain('One tracked citation')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain('src/commands/worktrees.ts:2')
  })

  it('passes a marked line carrying the wrong argument on purpose', async () => {
    commit(
      'src/commands/worktrees.ts',
      `goes through: claude rm '\${name}' <!-- ${CLIENT_COMMAND_MARKER}: illustrates the wrong form on purpose -->\n`,
    )

    const report = await clientCommandCitations(context())

    expect(report.failure).toBeUndefined()
  })

  it('reports the shipped table left empty as a failure rather than a clean tree', async () => {
    // canon-allow-client-command: fixture for a wrong argument, not a real citation
    commit('src/commands/worktrees.ts', "goes through: claude rm '${name}'\n")

    const report = await clientCommandCitations(context(), [])

    expect(report.failure).toContain('table is empty')
  })
})

describe('sandboxCoverage', () => {
  const context = (
    scenario: Partial<CommandResult>,
    skills?: Partial<CommandResult>,
  ): MeasureContext => ({
    root: '/nowhere',
    ci: false,
    run: () => {
      throw new Error('sandboxCoverage reads the CLI and nothing else')
    },
    cli: async (argv) => {
      const base = { exitCode: 0, stdout: '', stderr: '', all: '' }
      return argv.includes('--skills')
        ? { ...base, ...skills }
        : { ...base, ...scenario }
    },
  })

  const scenarioReport = (
    total: number,
    armed: number,
  ): Partial<CommandResult> => ({
    stdout: `${JSON.stringify({ totalScenarios: total, armedScenarios: armed })}\n`,
  })

  const skillCensus = (
    totalSkills: number,
    asserted: number,
  ): Partial<CommandResult> => ({
    stdout: `${JSON.stringify({ totalSkills, asserted })}\n`,
  })

  const cleanScenario = scenarioReport(77, 77 - SANDBOX_UNDECLARED_CEILING)

  it('passes at or above both the undeclared ceiling and the asserted floor', async () => {
    const report = await sandboxCoverage(
      context(cleanScenario, skillCensus(78, SANDBOX_ASSERTED_FLOOR)),
    )

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
    expect(report.emissions).toHaveLength(2)
  })

  it('fails on a scenario-coverage failure exactly as today', async () => {
    const report = await sandboxCoverage(
      context(scenarioReport(77, 77 - SANDBOX_UNDECLARED_CEILING - 1)),
    )

    expect(report.failure).toContain('over the ceiling')
  })

  it('fails when the skills call reports asserted under the floor', async () => {
    const report = await sandboxCoverage(
      context(cleanScenario, skillCensus(78, SANDBOX_ASSERTED_FLOOR - 1)),
    )

    expect(report.failure).toContain('under the floor')
    expect(report.failure).toContain(String(SANDBOX_ASSERTED_FLOOR))
  })

  it('reads an unmeasured result when the skills call exits non-zero', async () => {
    const report = await sandboxCoverage(
      context(cleanScenario, { exitCode: 1 }),
    )

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('exit 1')
  })
})

describe('visualPathGlobs', () => {
  let root: string

  const refuse = () => {
    throw new Error('visualPathGlobs runs no command')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (path: string, content: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }

  const deploy = (paths: readonly string[]): string =>
    [
      'on:',
      '  push:',
      '    paths:',
      ...paths.map((path) => `      - '${path}'`),
    ].join('\n')

  const visual = (paths: readonly string[]): string =>
    [
      'on:',
      '  pull_request:',
      '    paths:',
      ...paths.map((path) => `      - '${path}'`),
    ].join('\n')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-visual-path-globs-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reports unmeasured when deploy-site.yml is absent', async () => {
    write('.github/workflows/pr-visual-checks.yml', visual(['web/**']))

    const report = await visualPathGlobs(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('is absent')
  })

  it('reports unmeasured when pr-visual-checks.yml is absent', async () => {
    write('.github/workflows/deploy-site.yml', deploy(['web/**']))

    const report = await visualPathGlobs(context())

    expect(report.unmeasured).toContain('is absent')
  })

  it('passes when the two glob lists agree', async () => {
    const paths = ['web/**', 'assets/**']
    write('.github/workflows/deploy-site.yml', deploy(paths))
    write('.github/workflows/pr-visual-checks.yml', visual(paths))

    const report = await visualPathGlobs(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('agree')
  })

  it('fails when a glob was added to one file and not the other', async () => {
    write(
      '.github/workflows/deploy-site.yml',
      deploy(['web/**', 'assets/**', 'src/design/**']),
    )
    write(
      '.github/workflows/pr-visual-checks.yml',
      visual(['web/**', 'assets/**']),
    )

    const report = await visualPathGlobs(context())

    expect(report.failure).toContain('carry different path globs')
    expect(report.emissions.map((e) => e.text).join('\n')).toContain(
      'src/design/**',
    )
  })

  it('passes when the visual workflow adds only a declared visual-only glob', async () => {
    const shared = ['web/**', 'assets/**']
    write('.github/workflows/deploy-site.yml', deploy(shared))
    write(
      '.github/workflows/pr-visual-checks.yml',
      visual([...shared, 'tooling/web/configs/e2e/**']),
    )

    const report = await visualPathGlobs(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('agree')
    expect(report.emissions[0]?.text).toContain('tooling/web/configs/e2e/**')
  })

  it('fails when the visual workflow adds an undeclared visual-only glob', async () => {
    const shared = ['web/**', 'assets/**']
    write('.github/workflows/deploy-site.yml', deploy(shared))
    write(
      '.github/workflows/pr-visual-checks.yml',
      visual([...shared, 'tooling/**']),
    )

    const report = await visualPathGlobs(context())

    expect(report.failure).toContain('carry different path globs')
  })

  it('fails when the deploy workflow carries a declared visual-only glob', async () => {
    const shared = ['web/**', 'assets/**']
    write(
      '.github/workflows/deploy-site.yml',
      deploy([...shared, 'tooling/web/configs/e2e/**']),
    )
    write('.github/workflows/pr-visual-checks.yml', visual(shared))

    const report = await visualPathGlobs(context())

    expect(report.failure).toContain('carry different path globs')
  })

  it('fails when both workflows carry a declared visual-only glob', async () => {
    const paths = ['web/**', 'assets/**', 'tooling/web/configs/e2e/**']
    write('.github/workflows/deploy-site.yml', deploy(paths))
    write('.github/workflows/pr-visual-checks.yml', visual(paths))

    const report = await visualPathGlobs(context())

    expect(report.failure).toContain('carry different path globs')
    expect(report.emissions.map((e) => e.text).join('\n')).toContain(
      'tooling/web/configs/e2e/**',
    )
  })
})

describe('canonicalRecords', () => {
  let root: string

  const refuse = () => {
    throw new Error('canonicalRecords reads the record and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-requirements-record-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a project carrying no record, with an info line', async () => {
    const report = await canonicalRecords(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
    expect(report.emissions.map((e) => e.text)).toEqual([
      'No requirements record to measure',
    ])
  })

  it('passes a requirements record stating no word cap', async () => {
    writeRequirements(`${words(900)}\n`)

    const report = await canonicalRecords(context())

    expect(report.failure).toBeUndefined()
  })

  const words = (count: number): string =>
    Array.from({ length: count }, () => 'word').join(' ')

  const writeRequirements = (source: string): void => {
    mkdirSync(join(root, 'canon'), { recursive: true })
    writeFileSync(join(root, 'canon', 'REQUIREMENTS.md'), source)
  }

  it('fails a requirements record past the word cap it states', async () => {
    writeRequirements(`At most 5 words. ${words(3)}\n`)

    const report = await canonicalRecords(context())

    expect(report.failure).toContain('7 words against a cap of 5')
  })

  it('passes a requirements record at the word cap it states', async () => {
    writeRequirements(`At most 5 words. ${words(1)}\n`)

    const report = await canonicalRecords(context())

    expect(report.failure).toBeUndefined()
  })
})

describe('configFiles', () => {
  let root: string

  const refuse = () => {
    throw new Error('configFiles reads the config and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (name: string, source: string): void => {
    mkdirSync(join(root, 'canon', 'config'), { recursive: true })
    writeFileSync(join(root, 'canon', 'config', name), source)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-config-files-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a tree holding no config folder', async () => {
    const report = await configFiles(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it.each([
    ['a file that does not parse', 'context.toml', 'roots = [\n'],
    ['an unknown key', 'app.toml', '[painted]\nreelinputs = ["bun.lock"]\n'],
    ['a wrong type', 'app.toml', '[drive]\nlaunch = 3\n'],
  ])('fails %s, naming the file', async (_label, name, source) => {
    write(name, source)

    const report = await configFiles(context())

    expect(report.failure).toContain(`canon/config/${name}`)
  })

  it('points an app.toml finding at the app config page', async () => {
    write('app.toml', '[drive]\nlaunch = 3\n')

    const report = await configFiles(context())

    expect(report.failure).toContain('Every key: canon docs app-config')
    expect(report.failure).not.toContain('canon docs config')
  })

  it('points a finding in another file at the config page', async () => {
    write('context.toml', 'roots = 3\n')

    const report = await configFiles(context())

    expect(report.failure).toContain('Every key: canon docs config')
    expect(report.failure).not.toContain('canon docs app-config')
  })

  it('warns on an unknown file and still passes', async () => {
    write('nope.toml', 'a = 1\n')

    const report = await configFiles(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions).toContainEqual({
      kind: 'warn',
      text: expect.stringContaining('canon/config/nope.toml'),
    })
  })

  it('warns on an unmoved old file and still passes', async () => {
    write('local.toml', 'health = ["/api/health"]\n')

    const report = await configFiles(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions).toContainEqual({
      kind: 'warn',
      text: expect.stringContaining('canon migrate app-config'),
    })
  })
})

describe('deviceClasses', () => {
  let root: string

  const refuse = () => {
    throw new Error('deviceClasses reads the config and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (rel: string, source: string): void => {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), source)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-device-classes-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a tree holding no config', async () => {
    const report = await deviceClasses(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('passes a table the reader accepts beside other tables in app.toml', async () => {
    write(
      'canon/config/app.toml',
      '[drive]\nlaunch = "bun run dev"\n\n[device-classes]\ndefault = ["desktop"]\nwhy = "A canvas"\n',
    )

    const report = await deviceClasses(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails a bad class name and names the field and app.toml', async () => {
    write(
      'canon/config/app.toml',
      '[device-classes]\ndefault = ["watch"]\nwhy = "A canvas"\n',
    )

    const report = await deviceClasses(context())

    expect(report.failure).toContain(
      'device-classes.default in canon/config/app.toml',
    )
  })

  it('fails a bad class name in device-classes.toml, naming that file', async () => {
    write(
      'canon/config/device-classes.toml',
      '[device-classes]\ndefault = ["watch"]\nwhy = "A canvas"\n',
    )

    const report = await deviceClasses(context())

    expect(report.failure).toContain(
      'device-classes.default in canon/config/device-classes.toml',
    )
  })

  it('fails a Device classes: line left in the record, naming the config', async () => {
    write(
      'canon/DESIGN.md',
      '# Design\n\n## Layout\n\n- Device classes: desktop\n',
    )

    const report = await deviceClasses(context())

    expect(report.failure).toContain('canon/config/app.toml')
  })

  it('passes a record carrying no Device classes: line', async () => {
    write(
      'canon/DESIGN.md',
      '# Design\n\n## Layout\n\n- Draw widths: 390, 768, 1280\n',
    )

    const report = await deviceClasses(context())

    expect(report.failure).toBeUndefined()
  })
})

describe('designProse', () => {
  let root: string

  const refuse = () => {
    throw new Error('designProse reads the record and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (rel: string, source: string): void => {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), source)
  }

  const WITHIN = '# Design\n\n## Personality\n\nCalm and plain.\n'
  const OVER = '# Design\n\n## Motion\n\n- a\n- b\n- c\n- d\n'

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-design-prose-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a record within the budget', async () => {
    write('canon/DESIGN.md', WITHIN)

    const report = await designProse(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails a record over the budget and names it', async () => {
    write('canon/DESIGN.md', OVER)

    const report = await designProse(context())

    expect(report.failure).toContain(
      'Motion holds 4 rules against a cap of 3 in canon/DESIGN.md',
    )
  })

  it('passes a tree holding no design record', async () => {
    const report = await designProse(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('leaves the worked example to the record-examples stage', async () => {
    write('canon/DESIGN.md', WITHIN)
    write('examples/project/DESIGN.md', OVER)

    const report = await designProse(context())

    expect(report.failure).toBeUndefined()
  })

  it('reports unmeasured on a record it cannot read', async () => {
    mkdirSync(join(root, 'canon', 'DESIGN.md'), { recursive: true })

    const report = await designProse(context())

    expect(report.unmeasured).toContain('canon/DESIGN.md')
  })
})

describe('skillProvenance', () => {
  let root: string

  const refuse = () => {
    throw new Error('skillProvenance reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const writeSkill = (body: string): void => {
    const dir = join(root, 'claude', 'skills', 'git-commit')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: git-commit\ndescription: Commits.\n---\n\n# Git commit\n\n${body}`,
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-skill-provenance-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a corpus carrying no date', async () => {
    writeSkill('State the current rule.\n')

    const report = await skillProvenance(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('fails a body carrying a date in prose, naming the path and line', async () => {
    writeSkill('A worker lost its branch on 2026-08-27.\n')

    const report = await skillProvenance(context())

    expect(report.failure).toContain(
      `${join('claude', 'skills', 'git-commit', 'SKILL.md')} line 8: 2026-08-27`,
    )
  })

  it('passes a date inside a fenced block', async () => {
    writeSkill('```yaml\ncreated: 2026-08-27\n```\n')

    const report = await skillProvenance(context())

    expect(report.failure).toBeUndefined()
  })

  it('reports a project carrying no skill corpus as unmeasured', async () => {
    const report = await skillProvenance(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('no skill corpus')
  })
})

describe('skillPracticeShape', () => {
  let root: string

  const refuse = () => {
    throw new Error('skillPracticeShape reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const CLOSED =
    '## Excuses and rebuttals\n\n## Red flags\n\n## Before handing over\n'

  const writePracticeSkill = (body: string, rel: string): void => {
    const dir = join(root, rel)
    mkdirSync(join(dir, 'references'), { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${basename(rel)}\ndescription: Applies a practice.\n---\n\n# Practice\n\n${body}`,
    )
    writeFileSync(
      join(dir, 'references', 'adopted.md'),
      '# Adopted\n\n[A source](https://example.com) states it.\n',
    )
  }

  // A conforming fixture for every listed skill but the one varied.
  const writeListedExcept = (omitted?: string): void => {
    for (const rel of LEDGER_SKILLS.filter((rel) => rel !== omitted)) {
      writePracticeSkill(CLOSED, rel)
      const scope = BULLET_LEDGER_SKILLS[rel]
      for (const file of scope?.exempt ?? []) {
        writeFileSync(join(root, rel, file), '# Reference\n')
      }
      if (scope?.body) {
        const ledger = join(root, skillLedgerPath(basename(rel), 'SKILL.md'))
        mkdirSync(dirname(ledger), { recursive: true })
        writeFileSync(ledger, '# Ledger\n')
      }
    }
  }

  const [varied = ''] = PRACTICE_SKILLS

  const ledgerOnly =
    LEDGER_SKILLS.find((rel) => !PRACTICE_SKILLS.includes(rel)) ?? ''

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-skill-practice-shape-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes every listed skill carrying every closing section', async () => {
    writeListedExcept()

    const report = await skillPracticeShape(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('fails a listed skill the shipped corpus lacks, naming it', async () => {
    writeListedExcept(varied)

    const report = await skillPracticeShape(context())

    expect(report.failure).toContain(`${varied} missing skill`)
  })

  it('fails a listed skill missing a section, naming the skill and section', async () => {
    writeListedExcept(varied)
    writePracticeSkill('## Excuses and rebuttals\n\n## Red flags\n', varied)

    const report = await skillPracticeShape(context())

    expect(report.failure).toContain(
      `${varied} missing section: Before handing over`,
    )
  })

  it('fails a ledger-listed skill missing its ledger, naming the ledger list', async () => {
    writeListedExcept(ledgerOnly)
    mkdirSync(join(root, ledgerOnly), { recursive: true })
    writeFileSync(
      join(root, ledgerOnly, 'SKILL.md'),
      `---\nname: ${basename(ledgerOnly)}\ndescription: Applies a practice.\n---\n\n# Practice\n`,
    )

    const report = await skillPracticeShape(context())

    expect(report.failure).toContain(`${ledgerOnly} missing ledger`)
    expect(report.failure).toContain('ledger list')
  })

  it('reports a project carrying no skill corpus as unmeasured', async () => {
    const report = await skillPracticeShape(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('no skill corpus')
  })
})

describe('skillDescriptionTotal', () => {
  let root: string

  const refuse = () => {
    throw new Error('skillDescriptionTotal reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const writeSkill = (name: string, frontmatter: string): void => {
    const dir = join(root, 'claude', 'skills', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\n${frontmatter}---\n\n# Skill\n`,
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-skill-descriptions-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reports the total of every shipped description under the ceiling', async () => {
    writeSkill('git-commit', 'description: Commits.\n')
    writeSkill('git-pr', 'description: Opens a PR.\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('19 description characters')
  })

  const writeSkills = (count: number, length: number): void => {
    for (let index = 0; index < count; index += 1) {
      writeSkill(`skill-${index}`, `description: ${'a'.repeat(length)}\n`)
    }
  }

  it('passes a description exactly at the cap', async () => {
    writeSkill(
      'git-commit',
      `description: ${'a'.repeat(SKILL_DESCRIPTION_CAP)}\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails a description one character past the cap, naming the skill', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)
    writeSkill('git-pr', 'description: Opens a PR.\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('git-commit (301)')
    expect(report.failure).not.toContain('git-pr')
  })

  it('names every description past the cap, longest first', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)
    writeSkill('git-pr', `description: ${'b'.repeat(450)}\n`)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('git-pr (450), git-commit (301)')
  })

  it('points a cap failure at the frontmatter reference', async () => {
    writeSkill('git-commit', `description: ${'a'.repeat(301)}\n`)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain(
      'claude/skills/write-skill/references/skill-frontmatter.md',
    )
  })

  it('passes a total exactly at the ceiling', async () => {
    writeSkills(80, 300)

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
  })

  it('fails one character past the ceiling', async () => {
    writeSkills(80, 300)
    writeSkill('git-pr', 'description: b\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('24001 description characters')
  })

  it('leaves a user-only skill out of the total and the count', async () => {
    writeSkills(80, 300)
    writeSkill(
      'prompt-one-off',
      `description: ${'b'.repeat(200)}\ndisable-model-invocation: true\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain(
      '24000 description characters across 80 shipped skills Claude can start',
    )
  })

  it('holds a user-only skill to the cap', async () => {
    writeSkill(
      'prompt-one-off',
      `description: ${'b'.repeat(301)}\ndisable-model-invocation: true\n`,
    )

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain('prompt-one-off (301)')
  })

  it('names the three longest skills and leaves the shortest out', async () => {
    writeSkills(80, 299)
    writeSkill('git-commit', `description: ${'a'.repeat(300)}\n`)
    writeSkill('git-pr', `description: ${'b'.repeat(300)}\n`)
    writeSkill('git-ship', `description: ${'c'.repeat(300)}\n`)
    writeSkill('git-branch', 'description: d\n')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toContain(
      'git-commit (300), git-pr (300), git-ship (300)',
    )
    expect(report.failure).not.toContain('git-branch')
  })

  it('counts a skill with no description as zero', async () => {
    writeSkill('git-commit', 'description: Commits.\n')
    writeSkill('git-pr', '')

    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('8 description characters')
  })

  it('reports a project carrying no shipped corpus as unmeasured', async () => {
    const report = await skillDescriptionTotal(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('claude/skills')
  })
})

describe('skillFamily', () => {
  let root: string

  const refuse = () => {
    throw new Error('skillFamily reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const writeSkill = (corpus: string, name: string, metadata: string): void => {
    const dir = join(root, corpus, 'skills', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Does a thing.\n${metadata}---\n\n# Skill\n`,
    )
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-skill-family-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('passes a shipped skill declaring a vocabulary key', async () => {
    writeSkill('claude', 'git-commit', 'metadata:\n  family: ship\n')

    const report = await skillFamily(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('fails a shipped skill declaring no family, naming it', async () => {
    writeSkill('claude', 'git-commit', '')

    const report = await skillFamily(context())

    expect(report.failure).toContain(
      `${join('claude', 'skills', 'git-commit')} frontmatter declares no metadata.family`,
    )
  })

  it('fails a shipped skill declaring an unknown family, naming the value', async () => {
    writeSkill('claude', 'git-commit', 'metadata:\n  family: shipping\n')

    const report = await skillFamily(context())

    expect(report.failure).toContain('unknown family: shipping')
  })

  it('passes an internal skill declaring no family', async () => {
    writeSkill('claude', 'git-commit', 'metadata:\n  family: ship\n')
    writeSkill('.claude', 'internal-scripts', '')

    const report = await skillFamily(context())

    expect(report.failure).toBeUndefined()
  })

  it('reports a project carrying no shipped corpus as unmeasured', async () => {
    writeSkill('.claude', 'internal-scripts', '')

    const report = await skillFamily(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toContain('no skill corpus')
  })
})

describe('documentCeiling', () => {
  let root: string

  const refuse = () => {
    throw new Error('documentCeiling reads the corpus and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const git = (...args: string[]): string =>
    execaSync('git', ['-C', root, ...args], {
      env: gitEnv(),
      extendEnv: false,
    }).stdout

  const write = (path: string, lineCount: number, head = ''): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    const body = Array.from(
      { length: lineCount },
      (_, index) => `Line ${index + 1}.`,
    ).join('\n')
    writeFileSync(full, `${head}${body}\n`)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-document-ceiling-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  describe('in a repository', () => {
    beforeEach(() => {
      git('init', '--initial-branch=main')
    })

    it('reports only the count where every document sits under the ceiling', async () => {
      write('claude/skills/a/references/guide.md', 300)
      write('docs/guide.md', 200)

      const report = await documentCeiling(context())

      expect(report.failure).toBeUndefined()
      expect(report.emissions).toEqual([
        {
          kind: 'info',
          text: 'No document past the 300-line ceiling or the 200-line docs/ cap across 2 markdown files',
        },
      ])
    })

    it('fails on a consumer doc past the docs cap, naming the cap it broke', async () => {
      write('docs/guide.md', 201)

      const report = await documentCeiling(context())

      expect(report.failure).toContain(
        'docs/guide.md 201 rendered lines past 200',
      )
    })

    it('fails on a document past the ceiling, naming it and its height', async () => {
      write('claude/skills/a/references/guide.md', 301)

      const report = await documentCeiling(context())

      expect(report.failure).toContain(
        'claude/skills/a/references/guide.md 301 rendered lines past 300',
      )
    })

    it('names every document past the ceiling, longest first', async () => {
      write('notes/a.md', 310)
      write('notes/b.md', 340)

      const report = await documentCeiling(context())

      expect(report.failure).toMatch(
        /notes\/b\.md 340 rendered lines.*notes\/a\.md 310 rendered lines/,
      )
    })

    it('fails on the document past the ceiling and leaves the exempt one unnamed', async () => {
      write('docs/guide.md', 301)
      write(
        'scripts/record.md',
        400,
        '<!-- canon-length-exempt: a verbatim run record -->\n\n',
      )

      const report = await documentCeiling(context())

      expect(report.failure).not.toContain('scripts/record.md')
    })

    it('leaves no warning beside the failure', async () => {
      write('docs/guide.md', 301)

      const report = await documentCeiling(context())

      expect(report.emissions).toEqual([])
    })

    it('holds a docs folder under a subfolder gate root to the ceiling, as the repository root reads it', async () => {
      write('pkg/docs/a.md', 250)

      const report = await documentCeiling({
        ...context(),
        root: join(root, 'pkg'),
      })

      expect(report.failure).toBeUndefined()
    })

    it('holds a consumer doc to the docs cap when the gate root is a symlink', async () => {
      write('docs/guide.md', 201)
      const link = `${root}-link`
      symlinkSync(root, link)

      try {
        const report = await documentCeiling({ ...context(), root: link })

        expect(report.failure).toContain(
          'docs/guide.md 201 rendered lines past 200',
        )
      } finally {
        rmSync(link, { force: true })
      }
    })

    it('passes a tree whose only long document is exempt, counting it', async () => {
      write(
        'scripts/record.md',
        400,
        '<!-- canon-length-exempt: a verbatim run record -->\n\n',
      )

      const report = await documentCeiling(context())

      expect(report).toEqual({
        emissions: [
          {
            kind: 'info',
            text: 'No document past the 300-line ceiling or the 200-line docs/ cap across 1 markdown file, 1 exempt',
          },
        ],
      })
    })
  })

  it('reads a tree git cannot list as unmeasured', async () => {
    write('docs/guide.md', 400)

    const report = await documentCeiling(context())

    expect(report.unmeasured).toBeDefined()
  })
})

describe('isFolderEchoedName', () => {
  it('should flag a stem opening with its folder and a dash', () => {
    expect(isFolderEchoedName('docs/target/target-sync.md')).toBe(true)
  })

  it('should flag a stem equal to its folder', () => {
    expect(isFolderEchoedName('a/b/b.md')).toBe(true)
  })

  it('should read the stem up to the first dot, flagging a test file', () => {
    expect(isFolderEchoedName('x/foo/foo.test.ts')).toBe(true)
  })

  it('should flag a config file named for its folder', () => {
    expect(isFolderEchoedName('x/foo/foo.config.json')).toBe(true)
  })

  it('should pass the default hooks path at the plugin root', () => {
    expect(isFolderEchoedName('claude/hooks/hooks.json')).toBe(false)
  })

  it('should pass the default hooks path at a bundle plugin root', () => {
    expect(isFolderEchoedName('plugins/canon-media/hooks/hooks.json')).toBe(
      false,
    )
  })

  it('should flag hooks/hooks.json outside a plugin root', () => {
    expect(isFolderEchoedName('src/hooks/hooks.json')).toBe(true)
  })

  it('should still flag another file named for a hooks folder', () => {
    expect(isFolderEchoedName('claude/hooks/hooks-extra.json')).toBe(true)
  })

  it('should pass a consumer path a replay snapshot copies verbatim', () => {
    expect(
      isFolderEchoedName(
        'sandbox/fixtures/replay/frameboard/canon/config/config.json.fixture',
      ),
    ).toBe(false)
  })

  it('should still flag the same name in another scenario fixture', () => {
    expect(
      isFolderEchoedName(
        'sandbox/fixtures/git/commit/small/create/canon/config/config.json.fixture',
      ),
    ).toBe(true)
  })

  it('should pass a stem that only shares a prefix with its folder', () => {
    expect(isFolderEchoedName('x/foo/food.md')).toBe(false)
  })

  it('should pass a page named for what it covers', () => {
    expect(isFolderEchoedName('docs/target/sync.md')).toBe(false)
  })

  it('should pass a root file, which has no folder to echo', () => {
    expect(isFolderEchoedName('index.md')).toBe(false)
  })

  it('should pass a singular stem under a plural folder', () => {
    expect(isFolderEchoedName('standards/standard.md')).toBe(false)
  })

  it('should read the immediate parent only', () => {
    expect(isFolderEchoedName('rules/canon/canon/worktrees.md')).toBe(false)
  })

  it('should pass the context-model entry, whose domain name is the model', () => {
    expect(isFolderEchoedName('canon/context/context-model.md')).toBe(false)
  })

  it('should pass the stamp, whose path every canon release reads', () => {
    expect(isFolderEchoedName('canon/config/config.json')).toBe(false)
  })

  it('should still flag another entry prefixed with the context folder', () => {
    expect(isFolderEchoedName('canon/context/context-notes.md')).toBe(true)
  })
})

describe('folderEchoedNames', () => {
  let root: string

  const refuse = () => {
    throw new Error('folderEchoedNames reads the file list and runs nothing')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const git = (...args: string[]): string =>
    execaSync('git', ['-C', root, ...args], {
      env: gitEnv(),
      extendEnv: false,
    }).stdout

  const commit = (path: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, 'seed\n')
    git('add', '--all')
    git('commit', '-m', `add ${path}`)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-folder-echo-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  describe('in a repository', () => {
    beforeEach(() => {
      git('init', '--initial-branch=main')
      git('config', 'user.email', 'test@example.com')
      git('config', 'user.name', 'Test')
    })

    it('should pass a tree with no folder-echoed name, counting the files', async () => {
      commit('docs/target/sync.md')

      const report = await folderEchoedNames(context())

      expect(report.failure).toBeUndefined()
      expect(report.emissions[0]?.text).toContain('1 tracked file')
    })

    it('should fail on a folder-echoed name and name the path', async () => {
      commit('docs/target/target-sync.md')

      const report = await folderEchoedNames(context())

      expect(report.failure).toContain('docs/target/target-sync.md')
    })
  })

  it('should read a tree git cannot list as unmeasured', async () => {
    writeFileSync(join(root, 'stray.md'), 'seed\n')

    const report = await folderEchoedNames(context())

    expect(report.unmeasured).toBeDefined()
  })
})

describe('rawFieldFileReference', () => {
  let root: string

  const refuse = () => {
    throw new Error('rawFieldFileReference runs no command')
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: refuse,
    cli: refuse,
  })

  const write = (path: string, content: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-raw-field-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('fails on a -f body=@ file reference and names the file and line', async () => {
    write(
      'claude/skills/alpha/SKILL.md',
      'first\ngh api -X PATCH repos/o/r/issues/comments/1 -f body=@x/body.md\n',
    )

    const report = await rawFieldFileReference(context())

    expect(report.failure).toContain('One raw-field')
    expect(report.emissions).toHaveLength(1)
    expect(report.emissions[0]?.text).toContain(
      'claude/skills/alpha/SKILL.md:2',
    )
    expect(report.emissions[0]?.text).toContain('-F')
  })

  it('fails on a --raw-field file reference', async () => {
    write('docs/agents/alpha.md', 'gh api x --raw-field body=@x/body.md\n')

    const report = await rawFieldFileReference(context())

    expect(report.failure).toContain('One raw-field')
  })

  it('passes a -F body=@ file reference', async () => {
    write('claude/skills/alpha/SKILL.md', 'gh api x -F body=@x/body.md\n')

    const report = await rawFieldFileReference(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions[0]?.text).toContain('No raw-field')
  })

  it('passes a -f body with a literal string', async () => {
    write('claude/skills/alpha/SKILL.md', 'gh api x -f body="literal text"\n')

    const report = await rawFieldFileReference(context())

    expect(report.failure).toBeUndefined()
  })

  it('reads a tree carrying none of the corpora as unmeasured', async () => {
    write('src/alpha.ts', 'gh api x -f body=@x\n')

    const report = await rawFieldFileReference(context())

    expect(report.failure).toBeUndefined()
    expect(report.emissions).toEqual([])
    expect(report.unmeasured).toContain('no shipped file was read')
  })
})

describe('unreferencedRules', () => {
  let toolkit: string

  const seed = (rel: string, body: string): void => {
    const path = join(toolkit, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, body)
  }

  const DETECT_REACT = '["react"]\ndeps = ["react"]\nfiles = []\n'

  /** Answers `gov list --json` from a fixture toolkit rather than this one. */
  const measureFixture = () =>
    unreferencedRules({
      root: toolkit,
      ci: false,
      run: async () => {
        throw new Error('unreferencedRules reads the CLI and nothing else')
      },
      cli: async () => ({
        exitCode: 0,
        stdout: `${JSON.stringify(buildGovCatalog(toolkit))}\n`,
        stderr: '',
        all: '',
      }),
    })

  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-gate-unreferenced-'))
    seed('governance/rules/core/000-a.md', '# a\n')
    seed('governance/rules/framework/react.md', '# react\n')
    seed('governance/stacks/base.toml', 'rules = ["core"]\n')
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
  })

  it('should pass when every rule no stack reaches carries evidence', async () => {
    seed('governance/detect.toml', DETECT_REACT)

    const report = await measureFixture()

    expect(report.failure).toBeUndefined()
  })

  it('should fail when an opt-in rule has no detect.toml table', async () => {
    seed('governance/detect.toml', '')

    const report = await measureFixture()

    expect(report.failure).toBe('An opt-in rule has no route to a project')
    expect(report.emissions[0]?.text).toContain('react')
  })

  it('should fail when a detect.toml key names a retired rule', async () => {
    seed(
      'governance/detect.toml',
      `${DETECT_REACT}["999-retired"]\ndeps = []\nfiles = []\n`,
    )

    const report = await measureFixture()

    expect(report.failure).toBe('An opt-in rule has no route to a project')
    expect(report.emissions[0]?.text).toContain('999-retired')
  })
})

describe('markdownBans', () => {
  let root: string

  const git = (...args: string[]): string =>
    execaSync('git', ['-C', root, ...args], {
      env: gitEnv(),
      extendEnv: false,
    }).stdout

  const write = (path: string, body: string): void => {
    const full = join(root, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, body)
  }

  const context = (): MeasureContext => ({
    root,
    ci: false,
    run: async () => {
      throw new Error('this measure runs the audit alone')
    },
    cli: cliRunner(root),
  })

  const items = (count: number): string =>
    Array.from({ length: count }, (_, i) => `- item ${i}`).join('\n')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-markdown-stage-'))
    git('init', '--initial-branch=main')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should fail a density finding on a path the audit gates', async () => {
    write('package.json', JSON.stringify({ name: '@erclx/canon' }))
    write('canon/context/a.md', `# A\n\n${items(6)}\n`)
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toContain('density limit')
  })

  it('should pass a density finding on a path no prefix gates yet', async () => {
    write('package.json', JSON.stringify({ name: '@erclx/canon' }))
    write('canon/context/a.md', `# A\n\n${'a'.repeat(400)}\n`)
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('should pass a bullet run outside a canon checkout', async () => {
    write('package.json', JSON.stringify({ name: 'target' }))
    write('canon/context/a.md', `# A\n\n${items(6)}\n`)
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('should leave a banned character in the changelog unread', async () => {
    write('package.json', JSON.stringify({ name: 'target' }))
    write('README.md', '# Target\n\nA plain line.\n')
    write('CHANGELOG.md', '# Changelog\n\nA release — with a dash.\n')
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })

  it('should still fail the same banned character outside the changelog', async () => {
    write('package.json', JSON.stringify({ name: 'target' }))
    write('README.md', '# Target\n\nA release — with a dash.\n')
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toContain('banned character')
  })

  it('should pass a project whose only markdown is the changelog', async () => {
    write('package.json', JSON.stringify({ name: 'target' }))
    write('CHANGELOG.md', '# Changelog\n\nA release — with a dash.\n')
    git('add', '-A')

    const report = await markdownBans(context())

    expect(report.failure).toBeUndefined()
    expect(report.unmeasured).toBeUndefined()
  })
})
