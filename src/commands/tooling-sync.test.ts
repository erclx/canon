import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { seedPackage } from '@/process/seeded-package'
import { hashContent, stampPath } from '@/sync/stamp'

const CLI = join(import.meta.dirname, '../cli.ts')
const GOLDEN = '.oxfmtrc.json'
const LOCAL_EDIT = '# a project owns this line\n'

interface Run {
  readonly status: null | number
  readonly stderr: string
  readonly stdout?: string
}

let target: string

// A git hook exports GIT_DIR, so a run under pre-push would resolve the fixture
// against the toolkit's own repository rather than the temp directory.
const buildEnv = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  ),
  ...extra,
})

const runVerb = (verb: 'diff' | 'sync', args: readonly string[]): Run => {
  if (args.includes('--write')) seedPackage(target, 'base')

  const run = spawnSync(
    'bun',
    [CLI, 'tooling', verb, 'base', target, ...args],
    {
      encoding: 'utf8',
      env: buildEnv(),
    },
  )

  return { status: run.status, stderr: run.stderr, stdout: run.stdout }
}

const sync = (args: readonly string[]): Run => runVerb('sync', args)

const diff = (args: readonly string[]): Run => runVerb('diff', args)

const diffStack = (stack: string, args: readonly string[] = []): Run => {
  const run = spawnSync(
    'bun',
    [CLI, 'tooling', 'diff', stack, target, ...args],
    { encoding: 'utf8', env: buildEnv() },
  )

  return { status: run.status, stderr: run.stderr, stdout: run.stdout }
}

const goldenContent = (): string => readFileSync(join(target, GOLDEN), 'utf8')

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), 'tooling-sync-'))
  writeFileSync(join(target, GOLDEN), LOCAL_EDIT)
})

afterEach(() => {
  rmSync(target, { force: true, recursive: true })
})

describe('tooling sync write authorization', () => {
  it('should leave a local edit in place when no write flag is passed', () => {
    sync([])

    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should exit 1 when a headless run is asked to sync without --write', () => {
    expect(sync([]).status).toBe(1)
  })

  it('should name the flag that would have applied the changes', () => {
    expect(sync([]).stderr).toContain('--write')
  })

  it('should report the paths it would replace before refusing', () => {
    expect(sync([]).stderr).toContain(GOLDEN)
  })

  it('should replace the same local edit once --write is passed on a first install', () => {
    sync(['--write'])

    expect(goldenContent()).not.toBe(LOCAL_EDIT)
  })

  it('should exit 0 after applying with --write', () => {
    expect(sync(['--write']).status).toBe(0)
  })

  it('should leave a local edit in place under --check', () => {
    sync(['--check'])

    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should exit 0 under --check, since a report is not a failed sync', () => {
    expect(sync(['--check']).status).toBe(0)
  })

  it('should write no package.json under --check', () => {
    sync(['--check'])

    expect(existsSync(join(target, 'package.json'))).toBe(false)
  })

  it('should list package.json as added under --check', () => {
    expect(sync(['--check']).stderr).toContain('package.json')
  })

  it('should report the manifest as new under diff --json', () => {
    const record = JSON.parse(diff(['--json']).stdout ?? '') as {
      newManifest: boolean
    }

    expect(record.newManifest).toBe(true)
  })

  it('should refuse a run passing both --check and --write', () => {
    expect(sync(['--check', '--write']).status).toBe(1)
  })

  it('should write no install stamp under --check', () => {
    sync(['--check'])

    expect(() => readFileSync(stampPath(target))).toThrow()
  })

  it('should write no install stamp when an up-to-date target is synced without --write', () => {
    sync(['--write'])
    rmSync(stampPath(target))

    sync([])

    expect(() => readFileSync(stampPath(target))).toThrow()
  })
})

describe('tooling sync and diff with no stack', () => {
  // The picker stands in for a required argument, so a headless call has to refuse.
  const bare = (verb: 'diff' | 'sync', args: readonly string[]): Run => {
    const run = spawnSync('bun', [CLI, 'tooling', verb, ...args], {
      cwd: target,
      encoding: 'utf8',
      env: buildEnv(),
    })

    return { status: run.status, stderr: run.stderr, stdout: run.stdout }
  }

  it('should refuse a headless sync naming the stack argument and write nothing', () => {
    const run = bare('sync', ['--write'])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Pass a stack')
    expect(run.stderr).toContain('base')
    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should refuse a headless diff rather than report against a stack nobody named', () => {
    const run = bare('diff', [])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Pass a stack')
  })
})

describe('tooling sync over an extended base workflow and PR template', () => {
  const WORKFLOW = '.github/workflows/verify.yml'
  const TEMPLATE = '.github/pull_request_template.md'
  const EXTRA_JOB = '\n  extra:\n    runs-on: ubuntu-latest\n'
  const EXTRA_LINE = '- [ ] A line this project added\n'

  const extend = (rel: string, addition: string): void => {
    sync(['--write'])
    const path = join(target, rel)
    writeFileSync(path, readFileSync(path, 'utf8') + addition)
  }

  it('should keep a job the target added to verify.yml', () => {
    extend(WORKFLOW, EXTRA_JOB)

    sync(['--write'])

    expect(readFileSync(join(target, WORKFLOW), 'utf8')).toContain(EXTRA_JOB)
  })

  it('should keep a line the target added to the PR template', () => {
    extend(TEMPLATE, EXTRA_LINE)

    sync(['--write'])

    expect(readFileSync(join(target, TEMPLATE), 'utf8')).toContain(EXTRA_LINE)
  })
})

describe('tooling diff', () => {
  it('should exit 1 when a file differs, matching the headless gate', () => {
    expect(diff([]).status).toBe(1)
  })

  it('should exit 0 once the target matches the stack', () => {
    sync(['--write'])

    expect(diff([]).status).toBe(0)
  })

  it('should leave a local edit in place', () => {
    diff([])

    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should write no install stamp', () => {
    diff([])

    expect(() => readFileSync(stampPath(target))).toThrow()
  })

  it('should name the drifted path on stderr', () => {
    expect(diff([]).stderr).toContain(GOLDEN)
  })

  it('should refuse a run passing --check, which sync alone carries', () => {
    expect(diff(['--check']).status).not.toBe(0)
  })

  it('should emit a record on stdout under --json that parses clean', () => {
    const record = JSON.parse(diff(['--json']).stdout ?? '') as {
      configs: { rel: string; state: string }[]
    }

    expect(record.configs).toContainEqual(
      expect.objectContaining({ rel: GOLDEN, state: 'drifted' }),
    )
  })

  it('should carry ok true on the record when the run measured', () => {
    const record = JSON.parse(diff(['--json']).stdout ?? '') as { ok: boolean }

    expect(record.ok).toBe(true)
  })

  it('should emit an unknown-stack reason under --json for a bad stack name', () => {
    const record = JSON.parse(
      diffStack('no-such-stack', ['--json']).stdout ?? '',
    ) as { ok: boolean; reason: string }

    expect(record).toMatchObject({ ok: false, reason: 'unknown-stack' })
  })

  it('should say a retired stack is no longer shipped and exit 1', () => {
    const run = diffStack('go')

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("Stack 'go' is no longer shipped")
    expect(run.stderr).toContain('canon tooling sync base --write')
  })

  it('should leave a target whose chain holds only the retired stack as it is', () => {
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: { tooling: { syncedAt: 'then', files: {}, chain: ['go'] } },
      }),
    )

    const run = diffStack('go')

    expect(run.stderr).toContain('leave the files as they are')
    expect(run.stderr).not.toContain('canon tooling sync base --write')
  })

  it('should keep the unknown-stack reason for a retired stack under --json', () => {
    const record = JSON.parse(diffStack('php', ['--json']).stdout ?? '') as {
      reason: string
    }

    expect(record.reason).toBe('unknown-stack')
  })

  it('should say a retired stack passed to --skip is no longer shipped', () => {
    const run = diffStack('base', ['--skip', 'go'])

    expect(run.stderr).toContain("Stack 'go' is no longer shipped")
  })

  it('should emit an excluded-stack reason under --json for the claude stack', () => {
    const record = JSON.parse(diffStack('claude', ['--json']).stdout ?? '') as {
      reason: string
    }

    expect(record.reason).toBe('excluded-stack')
  })

  it('should keep exit 1 on a refusal under --json', () => {
    expect(diffStack('no-such-stack', ['--json']).status).toBe(1)
  })

  it('should still exit 1 under --json when a file differs', () => {
    expect(diff(['--json']).status).toBe(1)
  })
})

describe('tooling diff over a Tailwind plugin no stylesheet imports', () => {
  const syncStack = (stack: string, args: readonly string[]): Run => {
    seedPackage(target, stack)
    const run = spawnSync(
      'bun',
      [CLI, 'tooling', 'sync', stack, target, ...args],
      { encoding: 'utf8', env: buildEnv() },
    )
    return { status: run.status, stderr: run.stderr, stdout: run.stdout }
  }

  beforeEach(() => {
    syncStack('vite-react', ['--write'])
  })

  it('should exit 0 when the warning is the only finding', () => {
    expect(diffStack('vite-react').status).toBe(0)
  })

  it('should tell the reader the import to add on stderr', () => {
    expect(diffStack('vite-react').stderr).toContain("@import 'tailwindcss';")
  })

  it('should carry a tailwind-unimported warning on the --json record', () => {
    const record = JSON.parse(
      diffStack('vite-react', ['--json']).stdout ?? '',
    ) as { warnings: { code: string; config: string }[] }

    expect(record.warnings).toEqual([
      expect.objectContaining({
        code: 'tailwind-unimported',
        config: 'vite.config.ts',
      }),
    ])
  })

  it('should write no file into the target', () => {
    const before = readdirSync(target, { recursive: true }).sort()

    diffStack('vite-react')

    expect(readdirSync(target, { recursive: true }).sort()).toEqual(before)
  })

  it('should still report the target up to date from sync', () => {
    expect(syncStack('vite-react', ['--write']).stderr).toContain(
      'Everything up to date',
    )
  })

  it('should stay silent once a stylesheet imports Tailwind', () => {
    mkdirSync(join(target, 'src'), { recursive: true })
    writeFileSync(join(target, 'src/index.css'), "@import 'tailwindcss';\n")

    expect(diffStack('vite-react').stderr).not.toContain(
      "@import 'tailwindcss';",
    )
  })
})

describe('tooling sync checkout-mismatch warning', () => {
  let decoy: string

  beforeEach(() => {
    decoy = mkdtempSync(join(tmpdir(), 'tooling-sync-decoy-'))
    writeFileSync(
      join(decoy, 'package.json'),
      JSON.stringify({ name: '@erclx/canon' }),
    )
  })

  afterEach(() => {
    rmSync(decoy, { force: true, recursive: true })
  })

  const syncFrom = (cwd: string): Run => {
    const run = spawnSync(
      'bun',
      [CLI, 'tooling', 'sync', 'base', target, '--check'],
      { cwd, encoding: 'utf8', env: buildEnv() },
    )

    return { status: run.status, stderr: run.stderr }
  }

  it('should warn on stderr when cwd sits inside a second canon checkout', () => {
    expect(syncFrom(decoy).stderr).toContain(decoy)
  })

  it('should warn nothing from an ordinary target-style cwd', () => {
    expect(syncFrom(target).stderr).not.toContain('checkout')
  })
})

describe('tooling sync into a subfolder', () => {
  const WORKFLOW = '.github/workflows/verify.yml'
  let repo: string
  let stateDir: string
  let web: string

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'tooling-sync-mono-'))
    stateDir = mkdtempSync(join(tmpdir(), 'tooling-sync-state-'))
    spawnSync('git', ['init', '-q', repo], { env: buildEnv() })
    web = join(repo, 'web')
    mkdirSync(web)
  })

  afterEach(() => {
    rmSync(repo, { force: true, recursive: true })
    rmSync(stateDir, { force: true, recursive: true })
  })

  const runSubfolder = (
    verb: 'diff' | 'sync',
    args: readonly string[],
  ): Run => {
    if (args.includes('--write')) seedPackage(web, 'vite-react')

    const run = spawnSync(
      'bun',
      [CLI, 'tooling', verb, 'vite-react', web, '--skip', 'base', ...args],
      {
        encoding: 'utf8',
        env: buildEnv({
          CANON_STATE_DIR: stateDir,
        }),
      },
    )

    return { status: run.status, stderr: run.stderr, stdout: run.stdout }
  }

  it('should write no .github folder into the subfolder', () => {
    runSubfolder('sync', ['--write'])

    expect(existsSync(join(web, '.github'))).toBe(false)
  })

  it('should name the withheld workflow on stderr', () => {
    expect(runSubfolder('sync', ['--write']).stderr).toContain(WORKFLOW)
  })

  it('should give the path a root job runs the subfolder from', () => {
    expect(runSubfolder('sync', ['--write']).stderr).toContain(
      'working-directory: web',
    )
  })

  it('should write no nested spell config', () => {
    runSubfolder('sync', ['--write'])

    expect(existsSync(join(web, 'cspell.json'))).toBe(false)
  })

  it('should still end on the success line', () => {
    expect(runSubfolder('sync', ['--write']).stderr).toContain(
      'Tooling sync complete',
    )
  })

  it('should report the withheld paths under diff --json', () => {
    runSubfolder('sync', ['--write'])

    const record = JSON.parse(
      runSubfolder('diff', ['--json']).stdout ?? '',
    ) as { withheld: { rel: string }[] }

    expect(record.withheld).toContainEqual(
      expect.objectContaining({ rel: WORKFLOW }),
    )
  })

  it('should exit 0 from diff once the subfolder is synced', () => {
    runSubfolder('sync', ['--write'])

    expect(runSubfolder('diff', ['--json']).status).toBe(0)
  })
})

describe('tooling sync shell', () => {
  const syncShell = (): void => {
    spawnSync('bun', [CLI, 'tooling', 'sync', 'shell', target, '--write'], {
      encoding: 'utf8',
      env: buildEnv(),
    })
  }

  const scripts = (): Record<string, string> =>
    (
      JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>
      }
    ).scripts

  beforeEach(() => {
    writeFileSync(join(target, 'package.json'), JSON.stringify({ scripts: {} }))
  })

  it('should write the shellcheck config', () => {
    syncShell()

    expect(existsSync(join(target, '.shellcheckrc'))).toBe(true)
  })

  it('should write the shell workflow', () => {
    syncShell()

    expect(existsSync(join(target, '.github/workflows/shell.yml'))).toBe(true)
  })

  it('should declare check:shell in package.json', () => {
    syncShell()

    expect(scripts()).toHaveProperty('check:shell')
  })

  it('should write no base config', () => {
    syncShell()

    expect(existsSync(join(target, 'commitlint.config.js'))).toBe(false)
  })
})

describe('tooling sync and inject over a registry that refuses the install', () => {
  beforeEach(() => {
    writeFileSync(join(target, 'package.json'), '{"name":"t"}\n')
    writeFileSync(
      join(target, 'bunfig.toml'),
      '[install]\nregistry = "http://127.0.0.1:9"\n',
    )
  })

  it('should exit 1 with the refusal and write no stamp on sync --write', () => {
    const run = sync(['--write'])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Install failed. Tried:')
    expect(existsSync(stampPath(target))).toBe(false)
  })

  it('should exit 1 with the refusal and write no stamp on inject', () => {
    const run = spawnSync('bun', [CLI, 'tooling', 'inject', 'base', target], {
      encoding: 'utf8',
      env: buildEnv(),
    })

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Install failed. Tried:')
    expect(existsSync(stampPath(target))).toBe(false)
  })
})

describe('tooling sync --write hold', () => {
  const OLDER_GOLDEN = '{ "older": "golden" }\n'

  // A record with a chain and no hashes predates hashes, so the local edit reads unattributed.
  beforeEach(() => {
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: { tooling: { syncedAt: 'then', files: {}, chain: ['base'] } },
      }),
    )
  })

  /** Records a clean write, then rolls the record back as if canon moved. */
  const recordOlderGolden = (): void => {
    sync(['--write', '--replace', GOLDEN])
    writeFileSync(join(target, GOLDEN), OLDER_GOLDEN)
    const path = stampPath(target)
    const stamp = JSON.parse(readFileSync(path, 'utf8'))
    stamp.domains.tooling.files[GOLDEN] = hashContent(OLDER_GOLDEN)
    writeFileSync(path, JSON.stringify(stamp))
  }

  it('should hold a local edit no write recorded', () => {
    sync(['--write'])

    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should replace the same local edit once --replace names it', () => {
    sync(['--write', '--replace', GOLDEN])

    expect(goldenContent()).not.toBe(LOCAL_EDIT)
  })

  it('should take a config only a stack new to the record ships, as after canon init', () => {
    const WEB_ONLY = '.oxlintrc.json'
    writeFileSync(join(target, WEB_ONLY), '{ "scaffold": true }\n')
    seedPackage(target, 'web')

    spawnSync('bun', [CLI, 'tooling', 'sync', 'web', target, '--write'], {
      encoding: 'utf8',
      env: buildEnv(),
    })

    expect(readFileSync(join(target, WEB_ONLY), 'utf8')).not.toBe(
      '{ "scaffold": true }\n',
    )
    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should name the held path with a copyable --replace command', () => {
    const run = sync(['--write'])

    expect(run.stderr).toContain(`--write --replace ${GOLDEN}`)
  })

  it('should exit 0 from the write that held', () => {
    expect(sync(['--write']).status).toBe(0)
  })

  it('should still exit 1 headlessly when the only drift is held', () => {
    sync(['--write'])

    expect(sync([]).status).toBe(1)
  })

  it('should read the held path as unattributed under diff --json', () => {
    const record = JSON.parse(diff(['--json']).stdout ?? '')

    expect(record.configs).toContainEqual({
      rel: GOLDEN,
      dest: GOLDEN,
      stack: 'base',
      state: 'drifted',
      cause: 'unattributed',
    })
  })

  it('should replace a stale config, which canon moved and the project did not', () => {
    recordOlderGolden()

    sync(['--write'])

    expect(goldenContent()).not.toBe(OLDER_GOLDEN)
  })

  it('should hold a config edited after a recorded write', () => {
    sync(['--write', '--replace', GOLDEN])
    writeFileSync(join(target, GOLDEN), LOCAL_EDIT)

    sync(['--write'])

    expect(goldenContent()).toBe(LOCAL_EDIT)
  })

  it('should refuse a --replace naming no config the chain writes', () => {
    const run = sync(['--write', '--replace', 'nope.json'])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('nope.json')
  })
})

describe('tooling sync --write hold under a moved app root', () => {
  const PROJECT_PATH = 'web/test/setup.ts'
  const KEY = 'src/test/setup.ts'
  const SETUP_EDIT = '// a project owns this setup\n'

  const syncWeb = (args: readonly string[]): Run =>
    spawnSync('bun', [CLI, 'tooling', 'sync', 'web', target, ...args], {
      encoding: 'utf8',
      env: buildEnv(),
    })

  const setup = (): string => readFileSync(join(target, PROJECT_PATH), 'utf8')

  beforeEach(() => {
    seedPackage(target, 'web')
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    mkdirSync(join(target, 'web', 'test'), { recursive: true })
    writeFileSync(join(target, PROJECT_PATH), SETUP_EDIT)
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: {
            syncedAt: 'then',
            files: {},
            chain: ['web', 'base'],
            appRoot: 'web',
          },
        },
      }),
    )
  })

  it('should list and suggest the held path as the project holds it', () => {
    const run = syncWeb(['--write'])

    expect(setup()).toBe(SETUP_EDIT)
    expect(run.stderr).toContain(`--replace ${PROJECT_PATH}`)
    expect(run.stderr).not.toContain(KEY)
  })

  it.each([PROJECT_PATH, KEY])(
    'should take the golden copy once --replace names %s',
    (path) => {
      syncWeb(['--write', '--replace', path])

      expect(setup()).not.toBe(SETUP_EDIT)
      expect(existsSync(join(target, KEY))).toBe(false)
    },
  )

  it('should refuse a --replace path sharing only the root prefix', () => {
    const run = syncWeb(['--write', '--replace', 'website/test/setup.ts'])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('website/test/setup.ts')
  })
})

describe('tooling scaffold and reference on a retired stack', () => {
  const runTooling = (args: readonly string[]): Run => {
    const run = spawnSync('bun', [CLI, 'tooling', ...args], {
      cwd: target,
      encoding: 'utf8',
      env: buildEnv(),
    })
    return { status: run.status, stderr: run.stderr, stdout: run.stdout }
  }

  it('should refuse a scaffold with the retired message and the no-manifest reason', () => {
    const run = runTooling(['scaffold', 'go', 'app', '--json'])
    const record = JSON.parse(run.stdout ?? '') as {
      reason: string
      message: string
    }

    expect(run.status).toBe(1)
    expect(record.reason).toBe('no-manifest')
    expect(record.message).toContain("Stack 'go' is no longer shipped")
  })

  it('should refuse a reference read with the retired message', () => {
    const run = runTooling(['reference', 'php'])

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("Stack 'php' is no longer shipped")
  })
})
