import { execaSync } from 'execa'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  baseFolders,
  buildCheckReport,
  buildToolingReport,
  type CheckReport,
  countStates,
  buildHooksReport,
  hasDrift,
  installedStampDomains,
  isManagedTarget,
  parseNewSkills,
  parseUpstream,
  readInstalledRules,
  readNewRules,
  retiredStacksIn,
  selectNewRules,
  type ToolingReport,
  uncoveredDomains,
} from '@/sync/check'
import type { ScanEntry } from '@/sync/engine'
import { emptyReverseReport } from '@/sync/reverse'
import { findRetiredPermissions } from '@/sync/retired-permissions'
import { buildSeedsReport } from '@/sync/seeds-report'
import {
  readStamp,
  type Stamp,
  stampPath,
  writeDispositions,
} from '@/sync/stamp'

let TARGET: string

function buildReport(
  entries: readonly ScanEntry[],
  overrides: Partial<CheckReport> = {},
): CheckReport {
  return {
    covers: ['governance'],
    stampAtLegacyPath: false,
    managed: true,
    domains: [
      {
        domain: 'governance',
        stamped: true,
        counts: countStates(entries),
        entries,
        historyUnavailable: false,
        upstream: [],
      },
    ],
    tooling: unmeasuredTooling(),
    seeds: { entries: [], historyUnavailable: false },
    superseded: [],
    unmigrated: [],
    unmovedSurfaces: [],
    newSkills: [],
    newRules: [],
    reverse: emptyReverseReport(),
    hooks: { state: 'read', unwired: [] },
    permissions: { state: 'read', leftovers: [] },
    userSettings: { state: 'absent', path: '', leftovers: [] },
    skew: {
      state: 'current',
      name: '@erclx/canon',
      installed: '0.0.0',
      latest: '0.0.0',
    },
    ...overrides,
  }
}

function unmeasuredTooling(): ToolingReport {
  return {
    measured: false,
    chain: [],
    retired: [],
    counts: {
      configs: 0,
      customized: 0,
      seeds: 0,
      scripts: 0,
      deps: 0,
      gitignore: 0,
    },
    changes: 0,
  }
}

beforeEach(() => {
  TARGET = mkdtempSync(join(tmpdir(), 'canon-check-'))
})

afterEach(() => {
  rmSync(TARGET, { recursive: true, force: true })
})

describe('retiredStacksIn', () => {
  it('should name a retired stack the governance record still holds', () => {
    const stamp: Stamp = {
      covers: ['governance'],
      domains: { governance: { syncedAt: 'then', files: {}, chain: ['php'] } },
    }

    expect(retiredStacksIn(stamp, 'governance')).toEqual(['php'])
  })

  it('should name nothing when no stamp exists', () => {
    expect(retiredStacksIn(undefined, 'governance')).toEqual([])
  })
})

describe('buildToolingReport', () => {
  let TOOLKIT: string

  /** A stack carrying one config, which is the smallest thing `scan` can compare. */
  function writeStack(name: string, extend?: string): void {
    const dir = join(TOOLKIT, 'tooling', name)
    mkdirSync(join(dir, 'configs'), { recursive: true })
    writeFileSync(
      join(dir, 'manifest.toml'),
      extend === undefined ? '[stack]\n' : `[stack]\nextends = "${extend}"\n`,
    )
    writeFileSync(join(dir, 'configs', `${name}.config.json`), `${name}\n`)
  }

  function stampChain(chain: readonly string[]): Stamp | undefined {
    mkdirSync(dirname(stampPath(TARGET)), { recursive: true })
    writeFileSync(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: { commit: 'abc1234', syncedAt: 'then', files: {}, chain },
        },
      }),
    )
    return readStamp(TARGET)
  }

  beforeEach(() => {
    TOOLKIT = mkdtempSync(join(tmpdir(), 'canon-check-toolkit-'))
  })

  afterEach(() => {
    rmSync(TOOLKIT, { recursive: true, force: true })
  })

  it('should report unmeasured when no stamp exists', () => {
    const report = buildToolingReport(TOOLKIT, TARGET, undefined)

    expect(report.measured).toBe(false)
    expect(report.chain).toEqual([])
  })

  it('should report unmeasured when the stamp covers other domains only', () => {
    mkdirSync(dirname(stampPath(TARGET)), { recursive: true })
    writeFileSync(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['snippets'],
        domains: { snippets: { syncedAt: 'then', files: {} } },
      }),
    )

    expect(
      buildToolingReport(TOOLKIT, TARGET, readStamp(TARGET)).measured,
    ).toBe(false)
  })

  it('should report unmeasured when the toolkit no longer ships the chain', () => {
    const stamp = stampChain(['retired-stack'])

    expect(buildToolingReport(TOOLKIT, TARGET, stamp).measured).toBe(false)
  })

  // The render reads the chain to name one of the two unmeasured causes, so dropping it would report none.
  it('should keep the recorded chain when the toolkit no longer ships it', () => {
    const stamp = stampChain(['retired-stack'])

    expect(buildToolingReport(TOOLKIT, TARGET, stamp).chain).toEqual([
      'retired-stack',
    ])
  })

  it('should name a retired stack in a chain that still measures', () => {
    writeStack('base')

    const report = buildToolingReport(
      TOOLKIT,
      TARGET,
      stampChain(['go', 'base']),
    )

    expect(report.measured).toBe(true)
    expect(report.retired).toEqual(['go'])
  })

  it('should name no retired stack in a chain the toolkit ships', () => {
    writeStack('base')

    expect(
      buildToolingReport(TOOLKIT, TARGET, stampChain(['base'])).retired,
    ).toEqual([])
  })

  it('should leave a chain name the table does not list out of retired', () => {
    expect(
      buildToolingReport(TOOLKIT, TARGET, stampChain(['retired-stack']))
        .retired,
    ).toEqual([])
  })

  it('should report measured with no changes when the target matches', () => {
    writeStack('base')
    writeFileSync(join(TARGET, 'base.config.json'), 'base\n')

    const report = buildToolingReport(TOOLKIT, TARGET, stampChain(['base']))

    expect(report.measured).toBe(true)
    expect(report.changes).toBe(0)
    expect(report.counts.configs).toBe(0)
  })

  it('should count a config the target is missing', () => {
    writeStack('base')

    const report = buildToolingReport(TOOLKIT, TARGET, stampChain(['base']))

    expect(report.measured).toBe(true)
    expect(report.counts.configs).toBe(1)
    expect(report.changes).toBe(1)
  })

  it('should carry the anchor the install recorded', () => {
    writeStack('base')

    const report = buildToolingReport(TOOLKIT, TARGET, stampChain(['base']))

    expect(report.commit).toBe('abc1234')
    expect(report.syncedAt).toBe('then')
  })

  // The recorded chain is what was installed, and re-resolving would report the skipped `base` config as missing.
  it('should scan only the recorded stacks, not the leaf extends chain', () => {
    writeStack('base')
    writeStack('vite-react', 'base')
    writeFileSync(join(TARGET, 'vite-react.config.json'), 'vite-react\n')

    const report = buildToolingReport(
      TOOLKIT,
      TARGET,
      stampChain(['vite-react']),
    )

    expect(report.chain).toEqual(['vite-react'])
    expect(report.counts.configs).toBe(0)
  })

  it('should measure the per-root configs a skipped stack still ships', () => {
    writeStack('base')
    writeFileSync(
      join(TOOLKIT, 'tooling/base/manifest.toml'),
      '[stack]\n\n[sync]\nper_root = ["base.config.json"]\n',
    )
    writeStack('vite-react', 'base')
    writeFileSync(join(TARGET, 'vite-react.config.json'), 'vite-react\n')

    const report = buildToolingReport(
      TOOLKIT,
      TARGET,
      stampChain(['vite-react']),
    )

    expect(report.counts.configs).toBe(1)
  })

  it('should still measure the skipped parent when an add-on is recorded after the core chain', () => {
    writeStack('base')
    writeFileSync(
      join(TOOLKIT, 'tooling/base/manifest.toml'),
      '[stack]\n\n[sync]\nper_root = ["base.config.json"]\n',
    )
    writeStack('vite-react', 'base')
    writeStack('shell')
    writeFileSync(join(TARGET, 'vite-react.config.json'), 'vite-react\n')
    writeFileSync(join(TARGET, 'shell.config.json'), 'shell\n')

    const report = buildToolingReport(
      TOOLKIT,
      TARGET,
      stampChain(['vite-react', 'shell']),
    )

    expect(report.counts.configs).toBe(1)
  })

  it('should drop a declined config from the counts', () => {
    writeStack('base')
    mkdirSync(dirname(stampPath(TARGET)), { recursive: true })
    writeFileSync(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: {
            syncedAt: 'then',
            files: {},
            chain: ['base'],
            dispositions: { 'base.config.json': { disposition: 'declined' } },
          },
        },
      }),
    )

    const report = buildToolingReport(TOOLKIT, TARGET, readStamp(TARGET))

    expect(report.counts.configs).toBe(0)
    expect(report.changes).toBe(0)
  })

  it('should count a customized config whose golden moved under customized', () => {
    writeStack('base')
    writeFileSync(join(TARGET, 'base.config.json'), 'mine\n')
    mkdirSync(dirname(stampPath(TARGET)), { recursive: true })
    writeFileSync(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: {
            syncedAt: 'then',
            files: {},
            chain: ['base'],
            dispositions: {
              'base.config.json': {
                disposition: 'customized',
                base: 'sha256:older',
              },
            },
          },
        },
      }),
    )

    const report = buildToolingReport(TOOLKIT, TARGET, readStamp(TARGET))

    expect(report.counts).toMatchObject({ configs: 0, customized: 1 })
    expect(report.changes).toBe(1)
  })
})

describe('installedStampDomains', () => {
  it('should return nothing for a target with no installed domains', () => {
    expect(installedStampDomains(TARGET)).toEqual([])
  })

  it('should report only the domains present on disk', () => {
    mkdirSync(join(TARGET, '.claude/rules/canon'), { recursive: true })

    expect(installedStampDomains(TARGET)).toEqual(['governance'])
  })
})

describe('isManagedTarget', () => {
  const rootLayout = [
    {
      domain: 'governance' as const,
      rootPath: 'governance',
      installPath: join('.claude', 'rules'),
      files: 9,
    },
  ]

  it('should report an empty directory as unmanaged', () => {
    expect(isManagedTarget(TARGET, [])).toBe(false)
  })

  it('should report a target carrying .claude as managed', () => {
    mkdirSync(join(TARGET, '.claude'), { recursive: true })

    expect(isManagedTarget(TARGET, [])).toBe(true)
  })

  it('should report a target carrying only CLAUDE.md as managed', () => {
    writeFileSync(join(TARGET, 'CLAUDE.md'), '# Project\n')

    expect(isManagedTarget(TARGET, [])).toBe(true)
  })

  it('should not read a nested .claude as the target being managed', () => {
    mkdirSync(join(TARGET, 'packages', 'web', '.claude'), { recursive: true })

    expect(isManagedTarget(TARGET, [])).toBe(false)
  })

  it('should report a root-layout target with no marker as managed', () => {
    expect(isManagedTarget(TARGET, rootLayout)).toBe(true)
  })
})

describe('countStates', () => {
  it('should count each state separately', () => {
    const counts = countStates([
      { state: 'matching', rel: 'a.md' },
      { state: 'stale', rel: 'b.md' },
      { state: 'stale', rel: 'c.md' },
      { state: 'customized', rel: 'd.md' },
      { state: 'drifted', rel: 'e.md' },
      { state: 'orphaned', rel: 'f.md' },
      { state: 'stranded', rel: 'g.md' },
      { state: 'missing', rel: 'h.md' },
      { state: 'retired', rel: 'i.md' },
      { state: 'renamed', rel: 'j.md' },
    ])

    expect(counts).toEqual({
      matching: 1,
      stale: 2,
      customized: 1,
      drifted: 1,
      orphaned: 1,
      stranded: 1,
      missing: 1,
      retired: 1,
      renamed: 1,
    })
  })

  it('should return zeroes for an empty scan', () => {
    expect(countStates([])).toEqual({
      matching: 0,
      stale: 0,
      customized: 0,
      drifted: 0,
      orphaned: 0,
      stranded: 0,
      missing: 0,
      retired: 0,
      renamed: 0,
    })
  })
})

describe('hasDrift', () => {
  it('should report no drift when every file matches', () => {
    expect(hasDrift(buildReport([{ state: 'matching', rel: 'a.md' }]))).toBe(
      false,
    )
  })

  it('should report drift for a stale file', () => {
    expect(hasDrift(buildReport([{ state: 'stale', rel: 'a.md' }]))).toBe(true)
  })

  it('should not report drift for a project-authored file', () => {
    expect(hasDrift(buildReport([{ state: 'orphaned', rel: 'a.md' }]))).toBe(
      false,
    )
  })

  it('should not report drift for a rule the stack lists and the tree lacks', () => {
    expect(hasDrift(buildReport([{ state: 'missing', rel: 'a.md' }]))).toBe(
      false,
    )
  })

  it('should report drift for a stranded file', () => {
    expect(hasDrift(buildReport([{ state: 'stranded', rel: 'a.md' }]))).toBe(
      true,
    )
  })

  it('should report drift for a file the toolkit no longer ships', () => {
    expect(hasDrift(buildReport([{ state: 'retired', rel: 'a.md' }]))).toBe(
      true,
    )
  })

  it('should report drift for a file the toolkit renamed', () => {
    expect(hasDrift(buildReport([{ state: 'renamed', rel: 'a.md' }]))).toBe(
      true,
    )
  })

  it('should report drift for a customized file', () => {
    expect(hasDrift(buildReport([{ state: 'customized', rel: 'a.md' }]))).toBe(
      true,
    )
  })

  it('should not report drift for a binary behind the published version', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      skew: {
        state: 'behind',
        name: '@erclx/canon',
        installed: '0.109.0',
        latest: '0.110.0',
      },
    })

    expect(hasDrift(report)).toBe(false)
  })

  it('should not report drift when the registry could not be reached', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      skew: {
        state: 'unknown',
        name: '@erclx/canon',
        installed: '0.110.0',
        reason: 'Registry lookup failed: offline',
      },
    })

    expect(hasDrift(report)).toBe(false)
  })

  it('should report drift for an unmigrated domain', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      unmigrated: [
        {
          domain: 'governance',
          rootPath: 'governance',
          installPath: join('.claude', 'rules'),
          files: 9,
        },
      ],
    })

    expect(hasDrift(report)).toBe(true)
  })

  it('should not report drift for a superseded artifact', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      superseded: [
        {
          rel: join('.claude', 'TASKS.md'),
          replacedBy: join('.claude', 'tasks'),
        },
      ],
    })

    expect(hasDrift(report)).toBe(false)
  })

  it('should not report drift for a surface left at its .claude/ spelling', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      unmovedSurfaces: [
        { rel: '.claude/REQUIREMENTS.md', movesTo: 'canon/REQUIREMENTS.md' },
      ],
    })

    expect(hasDrift(report)).toBe(false)
  })

  it('should report drift for a seeded hook left unwired', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      hooks: {
        state: 'read',
        unwired: [{ event: 'Stop', script: 'reply-check.sh', tools: [] }],
      },
    })

    expect(hasDrift(report)).toBe(true)
  })

  it('should report drift for a settings file the hooks cannot be read from', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      hooks: {
        state: 'unreadable',
        unwired: [],
        reason: 'settings.json: hooks.Stop is not a list',
      },
    })

    expect(hasDrift(report)).toBe(true)
  })

  it('should not report drift for a leftover permission entry', () => {
    const report = buildReport([], {
      permissions: {
        state: 'read',
        leftovers: findRetiredPermissions({ deny: ['Bash(canon pr merge:*)'] }),
      },
    })

    expect(report.permissions.leftovers).toHaveLength(1)
    expect(hasDrift(report)).toBe(false)
  })

  it('should not report drift for a seed the project edited', () => {
    const report = buildReport([{ state: 'matching', rel: 'a.md' }], {
      seeds: {
        entries: [{ state: 'drifted', rel: 'CLAUDE.md' }],
        historyUnavailable: false,
      },
    })

    expect(hasDrift(report)).toBe(false)
  })
})

describe('buildCheckReport', () => {
  const TOOLKIT = join(import.meta.dirname, '../..')
  let CONFIG: string

  // The version read is the one network call the report makes, and it reports a failure as unknown.
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    CONFIG = join(TARGET, 'config')
    mkdirSync(CONFIG)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('should carry the empty attribution pair as no drift on a managed target', async () => {
    mkdirSync(join(TARGET, '.claude'))
    writeFileSync(
      join(CONFIG, 'settings.json'),
      '{ "attribution": { "commit": "", "pr": "" } }',
    )

    const report = await buildCheckReport(TOOLKIT, TARGET, CONFIG)

    expect(report.managed).toBe(true)
    expect(report.userSettings.leftovers.map(({ key }) => key)).toEqual([
      'attribution',
    ])
    expect(hasDrift(report)).toBe(false)
  })

  it('should read the user settings on an unmanaged target too', async () => {
    writeFileSync(
      join(CONFIG, 'settings.json'),
      '{ "attribution": { "commit": "", "pr": "" } }',
    )

    const report = await buildCheckReport(TOOLKIT, TARGET, CONFIG)

    expect(report.managed).toBe(false)
    expect(report.userSettings.leftovers).toHaveLength(1)
  })

  it('should keep the rest of the report when the user settings are broken', async () => {
    mkdirSync(join(TARGET, '.claude'))
    writeFileSync(join(CONFIG, 'settings.json'), '{')

    const report = await buildCheckReport(TOOLKIT, TARGET, CONFIG)

    expect(report.userSettings.state).toBe('unreadable')
    expect(report.seeds.entries.length).toBeGreaterThan(0)
    expect(hasDrift(report)).toBe(false)
  })
})

describe('parseUpstream', () => {
  it('should split each line into a sha and a subject', () => {
    const log =
      '96bca86 feat(plans): archive shipped plans\n31bb7c2 refactor: move fixtures'

    expect(parseUpstream(log)).toEqual([
      { sha: '96bca86', subject: 'feat(plans): archive shipped plans' },
      { sha: '31bb7c2', subject: 'refactor: move fixtures' },
    ])
  })

  it('should return nothing for an empty log', () => {
    expect(parseUpstream('')).toEqual([])
  })

  it('should skip a line carrying no subject', () => {
    expect(parseUpstream('96bca86')).toEqual([])
  })
})

describe('parseNewSkills', () => {
  it('should name a skill from its added SKILL.md', () => {
    const paths =
      'claude/skills/git-ship/SKILL.md\nclaude/skills/git-ship/README.md'

    expect(parseNewSkills(paths)).toEqual(['git-ship'])
  })

  it('should ignore support files added to an existing skill', () => {
    expect(parseNewSkills('claude/skills/git-ship/reference.md')).toEqual([])
  })

  it('should sort and deduplicate skill names', () => {
    const paths = [
      'claude/skills/zebra/SKILL.md',
      'claude/skills/alpha/SKILL.md',
      'claude/skills/alpha/SKILL.md',
    ].join('\n')

    expect(parseNewSkills(paths)).toEqual(['alpha', 'zebra'])
  })

  it('should return nothing when no skills were added', () => {
    expect(parseNewSkills('')).toEqual([])
  })
})

describe('readInstalledRules', () => {
  function install(rel: string): void {
    const full = join(TARGET, '.claude', 'rules', 'canon', rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '# rule\n')
  }

  it('should name every rule the target holds', () => {
    install(join('core', '000-constitution.md'))
    install(join('ui', 'copy.md'))

    expect([...readInstalledRules(TARGET).held].sort()).toEqual([
      '000-constitution',
      'copy',
    ])
  })

  it('should name the rule folder each rule sits in', () => {
    install(join('core', '000-constitution.md'))
    install(join('lang', 'typescript.md'))

    expect([...readInstalledRules(TARGET).folders].sort()).toEqual([
      'core',
      'lang',
    ])
  })

  it('should record no folder for a rule installed flat', () => {
    install('900-local.md')

    const { held, folders } = readInstalledRules(TARGET)

    expect(held.has('900-local')).toBe(true)
    expect([...folders]).toEqual([])
  })

  it('should read nothing from a target with no rules directory', () => {
    const { held, folders } = readInstalledRules(TARGET)

    expect([...held]).toEqual([])
    expect([...folders]).toEqual([])
  })
})

describe('selectNewRules', () => {
  const held = new Set(['000-constitution'])
  const folders = new Set(['core', 'claude'])

  it('should name a rule added under a folder the target carries', () => {
    const paths = 'governance/rules/core/080-observability.md'

    expect(selectNewRules(paths, held, folders)).toEqual(['080-observability'])
  })

  it('should drop a rule added under a folder the target never installed', () => {
    const paths = 'governance/rules/ui/450-motion.md'

    expect(selectNewRules(paths, held, folders)).toEqual([])
  })

  it('should name a rule added flat at the source root', () => {
    expect(
      selectNewRules('governance/rules/900-loose.md', held, folders),
    ).toEqual(['900-loose'])
  })

  it('should drop a rule the target already holds under another folder', () => {
    const paths = 'governance/rules/claude/000-constitution.md'

    expect(selectNewRules(paths, held, folders)).toEqual([])
  })

  it('should ignore an added path outside the rules source', () => {
    const paths = 'governance/stacks/react.toml'

    expect(selectNewRules(paths, held, folders)).toEqual([])
  })

  it('should sort and deduplicate rule names', () => {
    const paths = [
      'governance/rules/core/090-zebra.md',
      'governance/rules/claude/010-alpha.md',
      'governance/rules/core/090-zebra.md',
    ].join('\n')

    expect(selectNewRules(paths, held, folders)).toEqual([
      '010-alpha',
      '090-zebra',
    ])
  })

  it('should return nothing when no rules were added', () => {
    expect(selectNewRules('', held, folders)).toEqual([])
  })
})

describe('readNewRules', () => {
  let TOOLKIT: string

  function git(...args: string[]): string {
    return execaSync('git', ['-C', TOOLKIT, ...args], {
      env: gitEnv(),
      extendEnv: false,
    }).stdout
  }

  /** Commits one rule into the toolkit and returns the revision it landed at. */
  function authorRule(rel: string, message: string): string {
    const path = join('governance', 'rules', rel)
    const full = join(TOOLKIT, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '# rule\n')
    git('add', '--', path)
    git('commit', '-m', message)

    return git('rev-parse', '--short', 'HEAD').trim()
  }

  /** A stamp naming only the anchor, so the diff-and-folder fallback runs. */
  function commitStamp(commit: string): Stamp {
    return {
      covers: ['governance'],
      domains: { governance: { syncedAt: 'irrelevant', files: {}, commit } },
    }
  }

  /** A stamp naming only the chain, so the anchor never enters the read. */
  function chainStamp(chain: readonly string[]): Stamp {
    return {
      covers: ['governance'],
      domains: { governance: { syncedAt: 'irrelevant', files: {}, chain } },
    }
  }

  /** A stamp naming both, for a chain that fails to resolve and falls through. */
  function chainAndCommitStamp(
    chain: readonly string[],
    commit: string,
  ): Stamp {
    return {
      covers: ['governance'],
      domains: {
        governance: { syncedAt: 'irrelevant', files: {}, chain, commit },
      },
    }
  }

  function writeStack(name: string, body: string): void {
    const path = join('governance', 'stacks', `${name}.toml`)
    const full = join(TOOLKIT, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, body)
  }

  function install(rel: string): void {
    const full = join(TARGET, '.claude', 'rules', 'canon', rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '# rule\n')
  }

  /** The stack every other stack extends, naming the folders it takes whole. */
  function writeBaseStack(...folders: string[]): void {
    const path = join('governance', 'stacks', 'base.toml')
    const full = join(TOOLKIT, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, `extends = ""\nrules = ${JSON.stringify(folders)}\n`)
    git('add', '--', path)
    git('commit', '-m', 'record base stack')
  }

  beforeEach(() => {
    TOOLKIT = mkdtempSync(join(tmpdir(), 'canon-check-rules-'))
    git('init', '--initial-branch=main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
  })

  afterEach(() => {
    rmSync(TOOLKIT, { recursive: true, force: true })
  })

  it('should name a rule authored after the anchor', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base')
    authorRule(join('core', '080-observability.md'), 'add observability')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual(['080-observability'])
  })

  it('should ignore a rule authored before the anchor', async () => {
    authorRule(join('core', '000-constitution.md'), 'base')
    const anchor = authorRule(join('core', 'testing.md'), 'add testing')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual([])
  })

  it('should ignore a rule outside the folders the target carries', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base')
    authorRule(join('ui', 'copy.md'), 'add ui')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual([])
  })

  it('should omit the new name of a rule the target holds under its old one', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base')
    authorRule(join('core', '510-new.md'), 'rename 505-old to 510-new')
    writeFileSync(
      join(TOOLKIT, 'governance', 'renames.toml'),
      '[renamed]\n"505-old" = "510-new"\n',
    )
    install(join('core', '000-constitution.md'))
    install(join('core', '505-old.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual([])
  })

  it('should report nothing when the target carries no anchor', async () => {
    authorRule(join('core', '000-constitution.md'), 'base')
    authorRule(join('core', '080-observability.md'), 'add observability')
    install(join('core', '000-constitution.md'))

    await expect(readNewRules(TOOLKIT, TARGET, undefined)).resolves.toEqual([])
  })

  it('should report nothing when the anchor names an unknown revision', async () => {
    authorRule(join('core', '000-constitution.md'), 'base')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp('1234567')),
    ).resolves.toEqual([])
  })

  // The folder exists in no installed tree, so the base stack file is the only thing entitling it.
  it('should name a rule under a new folder the base stack takes whole', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base rule')
    authorRule(join('security', '600-secrets.md'), 'add secrets')
    writeBaseStack('core', 'claude', 'security')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual(['600-secrets'])
  })

  it('should ignore a new folder no stack file takes whole', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base rule')
    authorRule(join('security', '600-secrets.md'), 'add secrets')
    writeBaseStack('core', 'claude')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual([])
  })

  // A rule that shipped and joined a stack before the recorded anchor, which the fallback never sees.
  it('should name a rule the recorded chain lists that predates the anchor', async () => {
    writeStack('astro', 'extends = ""\nrules = ["copy", "440-capture"]\n')
    authorRule(join('ui', 'copy.md'), 'add ui')
    const anchor = authorRule(join('ui', '440-capture.md'), 'add capture')
    install(join('ui', 'copy.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, chainStamp(['astro'])),
    ).resolves.toEqual(['440-capture'])

    // The same target read through the anchor-bound fallback misses it, the defect a recorded chain closes.
    await expect(
      readNewRules(TOOLKIT, TARGET, commitStamp(anchor)),
    ).resolves.toEqual([])
  })

  it('should name nothing when the target already holds everything the chain lists', async () => {
    writeStack('astro', 'extends = ""\nrules = ["copy"]\n')
    authorRule(join('ui', 'copy.md'), 'add ui')
    install(join('ui', 'copy.md'))

    await expect(
      readNewRules(TOOLKIT, TARGET, chainStamp(['astro'])),
    ).resolves.toEqual([])
  })

  it('should read nothing for a recorded chain naming a stack the toolkit no longer ships, and no anchor to fall back on', async () => {
    authorRule(join('ui', 'copy.md'), 'add ui')

    await expect(
      readNewRules(TOOLKIT, TARGET, chainStamp(['retired-stack'])),
    ).resolves.toEqual([])
  })

  // A stack retired or renamed since install must fall back to the anchor, since an empty list reads as holding everything.
  it('should fall through to the anchor-bound path when the recorded chain no longer resolves', async () => {
    const anchor = authorRule(join('core', '000-constitution.md'), 'base rule')
    authorRule(join('security', '600-secrets.md'), 'add secrets')
    writeBaseStack('core', 'claude', 'security')
    install(join('core', '000-constitution.md'))

    await expect(
      readNewRules(
        TOOLKIT,
        TARGET,
        chainAndCommitStamp(['retired-stack'], anchor),
      ),
    ).resolves.toEqual(['600-secrets'])
  })
})

describe('baseFolders', () => {
  let TOOLKIT: string

  function writeStack(body: string): void {
    const full = join(TOOLKIT, 'governance', 'stacks', 'base.toml')
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, body)
  }

  function writeRule(rel: string): void {
    const full = join(TOOLKIT, 'governance', 'rules', rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '# rule\n')
  }

  beforeEach(() => {
    TOOLKIT = mkdtempSync(join(tmpdir(), 'canon-check-folders-'))
  })

  afterEach(() => {
    rmSync(TOOLKIT, { recursive: true, force: true })
  })

  it('should name every folder the base stack takes whole', () => {
    writeRule(join('core', '000-constitution.md'))
    writeRule(join('claude', '500-prose.md'))
    writeStack('extends = ""\nrules = ["core", "claude"]\n')

    expect([...baseFolders(TOOLKIT)].sort()).toEqual(['claude', 'core'])
  })

  it('should name the folder of each rule a slug-only base names', () => {
    writeRule(join('canon', 'task-scope.md'))
    writeRule(join('canon', 'scratch.md'))
    writeRule(join('claude', 'output.md'))
    writeRule(join('claude', '520-skills.md'))
    writeStack('extends = ""\nrules = ["task-scope", "scratch", "output"]\n')

    expect([...baseFolders(TOOLKIT)].sort()).toEqual(['canon', 'claude'])
  })

  it('should name no folder for a rule sitting at the rules root', () => {
    writeRule('000-loose.md')
    writeStack('extends = ""\nrules = ["000-loose"]\n')

    expect([...baseFolders(TOOLKIT)]).toEqual([])
  })

  it('should read nothing from a toolkit with no base stack', () => {
    expect([...baseFolders(TOOLKIT)]).toEqual([])
  })
})

describe('uncoveredDomains', () => {
  it('should name a scanned domain the stamp does not cover', () => {
    const report = buildReport([], { covers: [] })

    expect(uncoveredDomains(report)).toContain('governance')
  })

  it('should name nothing the stamp already covers', () => {
    const report = buildReport([], { covers: ['governance'] })

    expect(uncoveredDomains(report)).not.toContain('governance')
  })

  it('should leave an unmigrated domain to the relocation rather than a sync', () => {
    const report = buildReport([], {
      covers: [],
      unmigrated: [
        {
          domain: 'governance',
          rootPath: 'rules',
          installPath: join('.claude', 'rules'),
          files: 1,
        },
      ],
    })

    expect(uncoveredDomains(report)).not.toContain('governance')
  })
})

describe('buildHooksReport', () => {
  const toolkitRoot = join(import.meta.dirname, '../..')
  /** A toolkit whose settings seed wires hooks, which the real one no longer does. */
  const wiredToolkit = join(
    import.meta.dirname,
    '../migrate/fixtures/seeded-hooks',
  )

  function holdScript(script: string): void {
    mkdirSync(join(TARGET, '.claude', 'hooks'), { recursive: true })
    writeFileSync(join(TARGET, '.claude', 'hooks', script), '')
  }

  it('should report a held script settings.json never runs as drift', async () => {
    holdScript('reply-check.sh')
    writeFileSync(join(TARGET, '.claude', 'settings.json'), '{}\n')

    const report = await buildHooksReport(wiredToolkit, TARGET)

    expect(report).toEqual({
      state: 'read',
      unwired: [{ event: 'Stop', script: 'reply-check.sh', tools: [] }],
    })
    expect(hasDrift(buildReport([], { hooks: report }))).toBe(true)
  })

  it('should not report drift for a seeded hook whose script was deleted', async () => {
    mkdirSync(join(TARGET, '.claude'), { recursive: true })
    writeFileSync(join(TARGET, '.claude', 'settings.json'), '{}\n')

    const report = await buildHooksReport(toolkitRoot, TARGET)

    expect(hasDrift(buildReport([], { hooks: report }))).toBe(false)
  })

  it('should report a held script unwired where settings.json is absent', async () => {
    holdScript('reply-check.sh')

    const report = await buildHooksReport(wiredToolkit, TARGET)

    expect(report).toEqual({
      state: 'absent',
      unwired: [{ event: 'Stop', script: 'reply-check.sh', tools: [] }],
    })
  })

  it('should name a retired script the target still wires, with its hand removal', async () => {
    holdScript('silent-turn.sh')
    writeFileSync(
      join(TARGET, '.claude', 'settings.json'),
      `${JSON.stringify({
        hooks: {
          Stop: [
            {
              hooks: [
                {
                  command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/silent-turn.sh',
                  type: 'command',
                },
              ],
            },
          ],
        },
      })}\n`,
    )

    const report = await buildHooksReport(toolkitRoot, TARGET)

    expect(report.retired).toEqual([
      {
        event: 'Stop',
        script: 'silent-turn.sh',
        removal:
          'Remove the Stop entry running silent-turn.sh from .claude/settings.json and delete .claude/hooks/silent-turn.sh, since the canon plugin runs its check as reply-check.',
      },
    ])
  })

  it.each([
    ['waiting on the plugin', undefined],
    ['customized', { disposition: 'customized' as const }],
  ])(
    'should name no hand removal for a script %s',
    async (_label, disposition) => {
      const script = '.claude/hooks/silent-turn.sh'
      holdScript('silent-turn.sh')
      writeFileSync(
        join(TARGET, '.claude', 'settings.json'),
        JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: script }] }] } }),
      )
      if (disposition !== undefined) {
        await writeDispositions(
          TARGET,
          { domain: 'claude', toolkitRoot: '/nowhere' },
          { [script]: disposition },
          new Date('2026-12-25T00:00:00.000Z'),
        )
      }
      const seeds = buildSeedsReport(toolkitRoot, TARGET, ['silent-turn.sh'])

      const report = await buildHooksReport(toolkitRoot, TARGET, seeds, () =>
        Promise.resolve({ reason: 'disabled', message: 'Off.' }),
      )

      expect(report).not.toHaveProperty('retired')
    },
  )

  it('should name a retired script with no successor, with the reason it was cut', async () => {
    holdScript('index-reminder.sh')
    writeFileSync(
      join(TARGET, '.claude', 'settings.json'),
      `${JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              hooks: [
                {
                  command:
                    '"$CLAUDE_PROJECT_DIR"/.claude/hooks/index-reminder.sh',
                  type: 'command',
                },
              ],
              matcher: 'Grep|Glob',
            },
          ],
        },
      })}\n`,
    )

    const report = await buildHooksReport(toolkitRoot, TARGET)

    expect(report.retired).toEqual([
      {
        event: 'PreToolUse',
        script: 'index-reminder.sh',
        removal:
          'Remove the PreToolUse entry running index-reminder.sh from .claude/settings.json and delete .claude/hooks/index-reminder.sh, since it showed no firing in about 2,000 measured sessions and nothing replaces it.',
      },
    ])
  })

  it('should carry no retired field once the target removed the retired script', async () => {
    mkdirSync(join(TARGET, '.claude'), { recursive: true })
    writeFileSync(
      join(TARGET, '.claude', 'settings.json'),
      `${JSON.stringify({ hooks: { Stop: [] } })}\n`,
    )

    const report = await buildHooksReport(toolkitRoot, TARGET)

    expect(report).not.toHaveProperty('retired')
  })

  it('should leave a retired wiring out of drift, since only a hand edit closes it', async () => {
    const report = {
      state: 'read' as const,
      unwired: [],
      retired: [
        { event: 'Stop', script: 'silent-turn.sh', removal: 'Remove it.' },
      ],
    }

    expect(hasDrift(buildReport([], { hooks: report }))).toBe(false)
  })

  it('should list the hook writes canon sync would make and write nothing', async () => {
    holdScript('reply-check.sh')
    writeFileSync(join(TARGET, '.claude', 'settings.json'), '{}\n')
    const rel = '.claude/hooks/reply-check.sh'
    const seeds = {
      entries: [{ state: 'retired' as const, rel, since: 'c0ffee' }],
      historyUnavailable: false,
    }

    const report = await buildHooksReport(toolkitRoot, TARGET, seeds, () =>
      Promise.resolve(undefined),
    )

    expect(report.writes).toEqual([{ action: 'delete', rel }])
    expect(existsSync(join(TARGET, rel))).toBe(true)
    expect(hasDrift(buildReport([], { hooks: report }))).toBe(true)
  })

  it('should hold a hook the project edited rather than list a write for it', async () => {
    holdScript('reply-check.sh')
    writeFileSync(join(TARGET, '.claude', 'settings.json'), '{}\n')
    const seeds = buildSeedsReport(toolkitRoot, TARGET, ['reply-check.sh'])

    const report = await buildHooksReport(toolkitRoot, TARGET, seeds, () =>
      Promise.resolve(undefined),
    )

    expect(report.held).toEqual([
      { rel: '.claude/hooks/reply-check.sh', state: 'retired' },
    ])
    expect(report).not.toHaveProperty('writes')
  })

  it('should leave a held hook out of drift, since the project owns its edit', () => {
    const report = {
      state: 'read' as const,
      unwired: [],
      held: [{ rel: '.claude/hooks/plan-guard.sh', state: 'drifted' as const }],
    }

    expect(hasDrift(buildReport([], { hooks: report }))).toBe(false)
  })

  it('should skip the toolkit root rather than refuse the check', async () => {
    const report = await buildHooksReport(toolkitRoot, toolkitRoot)

    expect(report).toEqual({ state: 'skipped', unwired: [] })
  })
})
