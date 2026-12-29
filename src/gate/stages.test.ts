import { execaSync } from 'execa'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordExamples } from '@/gate/examples'
import { fileLength } from '@/gate/file-length'
import {
  commentBodyBlocks,
  commentFileShare,
  commentHeadBlocks,
  commentHistory,
  shippedCommentCaps,
} from '@/gate/comment-caps'
import { clientCommandCitations, designProse } from '@/gate/measures'
import {
  cliRunner,
  commandRunner,
  hasChanged,
  runStage,
} from '@/gate/sequencer'
import {
  contextAuditArgv,
  type Stage,
  STAGES,
  type StageScope,
  stagesFor,
} from '@/gate/stages'
import { gitEnv } from '@/git/env'

function scopeOf(id: string): StageScope {
  const stage = STAGES.find((candidate) => candidate.id === id)
  if (stage?.scope === undefined) throw new Error(`no scope on stage ${id}`)
  return stage.scope
}

describe('the format stage', () => {
  it('should leave no stage that runs the formatter in write mode', () => {
    const writers = STAGES.filter((stage) =>
      stage.checks.some(
        (check) =>
          check.kind === 'command' && check.argv.join(' ') === 'bun run format',
      ),
    )

    expect(writers).toEqual([])
  })

  it('should tell a failed format check to run the formatter', () => {
    const stage = STAGES.find((candidate) => candidate.id === 'format-check')

    const check = stage?.checks[0]

    expect(check?.kind === 'command' ? check.failure : '').toContain(
      'bun run format',
    )
  })
})

describe('the lint stage', () => {
  it('should run the read-only lint script', () => {
    const stage = STAGES.find((candidate) => candidate.id === 'lint')

    const check = stage?.checks[0]

    expect(check?.kind === 'command' ? check.argv : []).toEqual([
      'bun',
      'run',
      'check:lint',
    ])
  })

  it('should carry no scope, so no changed-file set can skip it', () => {
    const stage = STAGES.find((candidate) => candidate.id === 'lint')

    expect(stage).toBeDefined()
    expect(stage?.scope).toBeUndefined()
  })
})

describe('the shell stage scope', () => {
  it('should fire on a husky hook, which carries no extension to match', () => {
    const scope = scopeOf('shell')

    expect(scope.test('.husky/post-merge')).toBe(true)
    expect(scope.test('.husky/pre-push')).toBe(true)
  })

  it('should still fire on a script named .sh and on the manifest', () => {
    const scope = scopeOf('shell')

    expect(scope.test('scripts/core/check-skill-paths.sh')).toBe(true)
    expect(scope.test('package.json')).toBe(true)
  })

  it('should not fire on a path that only mentions husky', () => {
    const scope = scopeOf('shell')

    expect(scope.test('docs/agents/husky.md')).toBe(false)
    expect(scope.test('src/husky/run.ts')).toBe(false)
  })
})

describe('the consumer replay stage scope', () => {
  it('should fire on what a sync ships or reads and on a snapshot', () => {
    const scope = scopeOf('consumer-replay')

    expect(scope.test('src/sync/run.ts')).toBe(true)
    expect(scope.test('governance/rules/canon/git.md')).toBe(true)
    expect(scope.test('tooling/base/configs/.oxfmtrc.json')).toBe(true)
    expect(scope.test('governance/renames.toml')).toBe(true)
    expect(scope.test('governance/stacks/node.toml')).toBe(true)
    expect(
      scope.test('sandbox/fixtures/replay/tidecount/CLAUDE.md.fixture'),
    ).toBe(true)
  })

  it('should skip a docs-only change and another scenario fixture', () => {
    const scope = scopeOf('consumer-replay')

    expect(scope.test('docs/agents/commands.md')).toBe(false)
    expect(scope.test('governance/ledger/skills/code-craft/SKILL.md')).toBe(
      false,
    )
    expect(scope.test('canon/context/development/sandbox.md')).toBe(false)
    expect(
      scope.test('sandbox/fixtures/git/commit/small/create/a.ts.fixture'),
    ).toBe(false)
  })
})

describe('the tests stage', () => {
  let root: string

  const write = (...paths: string[]): void => {
    for (const path of paths) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), '')
    }
  }

  function testsStage() {
    const stage = stagesFor(root).find((candidate) => candidate.id === 'tests')
    const check = stage?.checks[0]
    if (stage === undefined || check?.kind !== 'command') {
      throw new Error('no tests command')
    }
    return { stage, check }
  }

  const manyTests = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `src/many/m${index}.test.ts`)

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-tests-stage-'))
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: '@erclx/canon' }),
    )
    execaSync('git', ['-C', root, 'init', '-q'], {
      env: gitEnv(),
      extendEnv: false,
    })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should run without the gh login, the way CI runs it', () => {
    expect(testsStage().stage.isolate).toEqual({
      unset: ['GH_TOKEN', 'GITHUB_TOKEN'],
      emptyDir: ['GH_CONFIG_DIR'],
    })
  })

  it('should run the full suite when scoping is off', () => {
    const { stage, check } = testsStage()

    expect(stage.absent?.(root, undefined)).toBeUndefined()
    expect(check.argv).toEqual(['bun', 'run', 'test'])
  })

  it('should run only the tests named after the changed files', () => {
    write('src/gate/stages.test.ts', 'src/gate/measures.test.ts')
    const { stage, check } = testsStage()
    const changed = ['docs/guide.md', 'src/gate/stages.ts']

    expect(stage.absent?.(root, changed)).toBeUndefined()
    expect(check.changedArgv?.(changed)).toEqual([
      'bun',
      '--bun',
      'vitest',
      'run',
      'src/gate/stages.test.ts',
    ])
  })

  it.each([['src/gate/alone.ts'], ['package.json'], ['vitest.config.ts']])(
    'should skip and name CI when no test is named after %s',
    (file) => {
      write('src/gate/stages.test.ts')

      expect(testsStage().stage.absent?.(root, [file])).toMatch(/CI runs/)
    },
  )

  it('should run forty tied tests', () => {
    const tests = manyTests(40)
    write(...tests)

    expect(testsStage().stage.absent?.(root, tests)).toBeUndefined()
  })

  it('should skip and name CI past forty tied tests', () => {
    const tests = manyTests(41)
    write(...tests)

    expect(testsStage().stage.absent?.(root, tests)).toMatch(/41.*CI runs/)
  })

  it('should say after a scoped run that CI runs the rest', () => {
    expect(testsStage().check.scopedNote).toMatch(/CI runs/)
  })
})

describe('the audit set stage', () => {
  const auditStage = (): Stage => {
    const stage = STAGES.find((candidate) => candidate.id === 'audit-set')
    if (stage === undefined) throw new Error('no audit set stage')
    return stage
  }

  it('should skip a scoped run whatever changed', () => {
    const { scope, skipped } = auditStage()

    expect(scope && hasChanged(scope, ['src/audits/run.ts'])).toBe(false)
    expect(skipped).toMatch(/CI/)
  })

  it('should run where every stage runs', () => {
    const { scope } = auditStage()

    expect(scope && hasChanged(scope, undefined)).toBe(true)
  })
})

describe('the secrets stage', () => {
  let root: string

  const runSecrets = () => {
    const stage = STAGES.find((candidate) => candidate.id === 'secrets')
    if (stage === undefined) throw new Error('no secrets stage')
    return runStage(stage, {
      root,
      ci: false,
      run: commandRunner(root),
      cli: cliRunner(root),
      changed: ['docs/unrelated.md'],
    })
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-secrets-stage-'))
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'published', files: ['lib'] }),
    )
    mkdirSync(join(root, 'lib'))
    writeFileSync(join(root, 'lib/a.ts'), 'export const a = 1\n')
    execaSync('git', ['-C', root, 'init', '-q'], {
      env: gitEnv(),
      extendEnv: false,
    })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should pass a published tree carrying no credential', async () => {
    expect((await runSecrets()).status).toBe('passed')
  })

  it('should fail a scoped run on a key planted in a published file', async () => {
    const key = `AKIA${'Q'.repeat(16)}`
    writeFileSync(join(root, 'lib/b.ts'), `export const key = '${key}'\n`)

    const outcome = await runSecrets()

    expect(outcome.status).toBe('failed')
    expect(outcome.failure).toContain('secrets scan')
  })

  it('should fail rather than pass when the scan cannot read the tree', async () => {
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'published' }),
    )

    expect((await runSecrets()).status).toBe('failed')
  })
})

describe('the shipped-references stage scope', () => {
  it('should fire on every corpus a target reader reaches', () => {
    const scope = scopeOf('shipped-references')

    expect(scope.test('claude/skills/role-orchestrator/SKILL.md')).toBe(true)
    expect(scope.test('docs/agents/key-changes.md')).toBe(true)
    expect(scope.test('tooling/claude/reference.md')).toBe(true)
    expect(scope.test('governance/rules/core/005-behavior.md')).toBe(true)
  })

  it('should not fire on a corpus whose reader already holds this repository', () => {
    const scope = scopeOf('shipped-references')

    expect(scope.test('src/gate/measures.ts')).toBe(false)
    expect(scope.test('canon/context/development/gates.md')).toBe(false)
    expect(scope.test('internal/rules/claude/authoring-layout.md')).toBe(false)
    expect(scope.test('wiki/claude/worktrees.md')).toBe(false)
  })

  it('should anchor each corpus, so a longer name sharing its prefix does not fire', () => {
    const scope = scopeOf('shipped-references')

    expect(scope.test('docs-site/index.md')).toBe(false)
    expect(scope.test('src/docs/read.ts')).toBe(false)
  })
})

describe('the raw-field-file-reference stage scope', () => {
  it('should fire on a shipped corpus path', () => {
    const scope = scopeOf('raw-field-file-reference')

    expect(scope.test('claude/skills/git-pr/SKILL.md')).toBe(true)
    expect(scope.test('docs/agents/pr.md')).toBe(true)
  })

  it('should not fire on a path outside the shipped corpora', () => {
    const scope = scopeOf('raw-field-file-reference')

    expect(scope.test('src/gate/measures.ts')).toBe(false)
    expect(scope.test('canon/context/development/gates.md')).toBe(false)
  })
})

describe('the readme-citations stage scope', () => {
  it('should fire on either file a citation can drift between', () => {
    const scope = scopeOf('readme-citations')

    expect(scope.test('web/src/content/copy.ts')).toBe(true)
    expect(scope.test('README.md')).toBe(true)
  })

  it('should not fire on an unrelated web/ path', () => {
    const scope = scopeOf('readme-citations')

    expect(scope.test('web/src/components/hero.astro')).toBe(false)
    expect(scope.test('docs/agents/readme.md')).toBe(false)
  })
})

describe('the visual-path-globs stage scope', () => {
  it('should fire on either file the glob copy can drift between', () => {
    const scope = scopeOf('visual-path-globs')

    expect(scope.test('.github/workflows/deploy-site.yml')).toBe(true)
    expect(scope.test('.github/workflows/pr-visual-checks.yml')).toBe(true)
  })

  it('should not fire on an unrelated workflow', () => {
    const scope = scopeOf('visual-path-globs')

    expect(scope.test('.github/workflows/verify.yml')).toBe(false)
  })
})

describe('the client-command-citations stage', () => {
  it('should register the measure unscoped, so no changed-file pattern skips it', () => {
    const stage = STAGES.find(
      (candidate) => candidate.id === 'client-command-citations',
    )

    expect(stage?.scope).toBeUndefined()
    expect(stage?.checks).toEqual([
      { kind: 'measure', measure: clientCommandCitations },
    ])
  })
})

describe('the design stage', () => {
  it('should assert drift on every file the favicon regen writes', () => {
    const checks =
      STAGES.find((candidate) => candidate.id === 'design')?.checks ?? []
    const regen = checks.findIndex(
      (check) =>
        check.kind === 'command' &&
        check.argv.join(' ') === 'bun run web:favicon',
    )
    const drifted = checks
      .slice(regen + 1)
      .flatMap((check) => (check.kind === 'drift' ? [check.pathspec] : []))

    expect(regen).toBeGreaterThan(-1)
    expect(drifted).toEqual(
      expect.arrayContaining([
        'web/public/favicon.svg',
        'assets/brand/mark-color*.svg',
      ]),
    )
  })

  it('should assert drift on the token preview after its regen', () => {
    const checks =
      STAGES.find((candidate) => candidate.id === 'design')?.checks ?? []
    const regen = checks.findIndex(
      (check) =>
        check.kind === 'command' &&
        check.argv.join(' ') === 'bun run web:previews',
    )
    const drifted = checks
      .slice(regen + 1)
      .flatMap((check) => (check.kind === 'drift' ? [check.pathspec] : []))

    expect(regen).toBeGreaterThan(-1)
    expect(drifted).toContain('web/public/previews/design-tokens')
  })

  it('should leave the prose budget to its own stage, so a target can run it', () => {
    const checks =
      STAGES.find((candidate) => candidate.id === 'design')?.checks ?? []

    expect(checks).not.toContainEqual({ kind: 'measure', measure: designProse })
  })
})

describe('the design prose stage', () => {
  it('should count the record right after the design regen writes it', () => {
    const ids = STAGES.map((stage) => stage.id)
    const stage = STAGES.find((candidate) => candidate.id === 'design-prose')

    expect(ids.indexOf('design-prose')).toBe(ids.indexOf('design') + 1)
    expect(stage?.checks).toEqual([{ kind: 'measure', measure: designProse }])
  })
})

describe('the record examples stage', () => {
  const stage = STAGES.find((candidate) => candidate.id === 'record-examples')

  it('should run the examples measure', () => {
    expect(stage?.checks).toEqual([
      { kind: 'measure', measure: recordExamples },
    ])
  })

  it('should run on a changed example or a changed skill standard', () => {
    expect(stage?.scope?.test('examples/planning/priority.md')).toBe(true)
    expect(
      stage?.scope?.test('claude/skills/plan-change/references/plan.md'),
    ).toBe(true)
    expect(stage?.scope?.test('claude/skills/review-address/SKILL.md')).toBe(
      true,
    )
  })

  it('should skip a branch touching neither', () => {
    expect(stage?.scope?.test('src/tasks/board.ts')).toBe(false)
    expect(stage?.scope?.test('docs/workflow/index.md')).toBe(false)
  })

  it('should stay out of target projects, which hold no examples', () => {
    expect(stage?.shared).toBeUndefined()
  })
})

describe('the markdown stage', () => {
  it('should replace the retired length stages with one audit reading', () => {
    const ids = STAGES.map((stage) => stage.id)

    expect(ids).toContain('markdown')
    expect(ids).not.toContain('markdown-bans')
    expect(ids).not.toContain('bullet-stacks')
    expect(ids).not.toContain('paragraph-growth')
  })
})

describe('the context-citations stage', () => {
  let root: string

  const write = (rel: string, body: string): void => {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), body)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-context-stage-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("should run the widened audit in canon's own checkout", () => {
    write('package.json', JSON.stringify({ name: '@erclx/canon' }))

    expect(contextAuditArgv(root)).toEqual(['context', 'audit', '--gate'])
  })

  it('should run the plain audit in a target that declared no gate key', () => {
    write('package.json', JSON.stringify({ name: 'target' }))

    expect(contextAuditArgv(root)).toEqual(['context', 'audit'])
  })

  it('should run the widened audit in a target whose config opts in', () => {
    write('package.json', JSON.stringify({ name: 'target' }))
    write('canon/config/context.toml', 'gate-length = true\n')

    expect(contextAuditArgv(root)).toEqual(['context', 'audit', '--gate'])
  })

  it('should skip a project carrying no context folder', () => {
    const stage = STAGES.find((stage) => stage.id === 'context-citations')

    expect(stage?.absent?.(root)).toContain('no entry to audit')
  })

  it('should run in a project carrying a context folder', () => {
    mkdirSync(join(root, 'canon', 'context'), { recursive: true })
    const stage = STAGES.find((stage) => stage.id === 'context-citations')

    expect(stage?.absent?.(root)).toBeUndefined()
  })
})

describe('the file length stage', () => {
  it('should run the file length measure with no scope', () => {
    const stage = STAGES.find((candidate) => candidate.id === 'file-length')

    expect(stage?.scope).toBeUndefined()
    expect(stage?.checks).toEqual([{ kind: 'measure', measure: fileLength }])
  })

  it('should sit right after the embedded programs stage', () => {
    const ids = STAGES.map((stage) => stage.id)

    expect(ids.indexOf('file-length')).toBe(
      ids.indexOf('embedded-programs') + 1,
    )
  })
})

describe('the comment cap stages', () => {
  it.each([
    ['comment-head-blocks', commentHeadBlocks],
    ['comment-body-blocks', commentBodyBlocks],
    ['comment-history', commentHistory],
    ['comment-file-share', commentFileShare],
    ['shipped-comment-caps', shippedCommentCaps],
  ])('should run %s with no scope', (id, measure) => {
    const stage = STAGES.find((candidate) => candidate.id === id)

    expect(stage?.scope).toBeUndefined()
    expect(stage?.checks).toEqual([{ kind: 'measure', measure }])
  })

  it('should sit right after the file length stage', () => {
    const ids = STAGES.map((stage) => stage.id)
    const after = ids.indexOf('file-length')

    expect(ids.slice(after + 1, after + 6)).toEqual([
      'comment-head-blocks',
      'comment-body-blocks',
      'comment-history',
      'comment-file-share',
      'shipped-comment-caps',
    ])
  })

  it('should keep the shipped comment caps out of a target', () => {
    const stage = STAGES.find(
      (candidate) => candidate.id === 'shipped-comment-caps',
    )

    expect(stage?.shared).toBeUndefined()
  })
})

describe('the shared stage set', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-stage-set-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('should tag the thirteen stages that fit any project as shared', () => {
    const shared = STAGES.filter((stage) => stage.shared).map((s) => s.id)

    expect(shared).toEqual([
      'design-prose',
      'config',
      'device-classes',
      'context-citations',
      'canonical-records',
      'document-ceiling',
      'embedded-programs',
      'file-length',
      'comment-head-blocks',
      'comment-body-blocks',
      'comment-history',
      'comment-file-share',
      'markdown',
    ])
  })

  it("should run every stage in canon's own checkout", () => {
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: '@erclx/canon' }),
    )

    expect(stagesFor(root).map((stage) => stage.id)).toEqual(
      STAGES.map((stage) => stage.id),
    )
  })

  it('should run the shared stages alone in a project with another name', () => {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app' }))

    expect(stagesFor(root).map((stage) => stage.id)).toContain('markdown')
    expect(stagesFor(root).every((stage) => stage.shared)).toBe(true)
  })

  it('should run the shared stages alone in a project with no manifest', () => {
    expect(stagesFor(root).every((stage) => stage.shared)).toBe(true)
  })
})
