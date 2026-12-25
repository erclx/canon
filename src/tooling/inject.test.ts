import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gitEnv } from '@/git/env'
import { PROJECT_ROOT } from '@/roots/project'
import { stampPath } from '@/sync/stamp'
import {
  injectConfigs,
  injectGitattributes,
  injectGitignore,
  injectManifest,
  injectSeeds,
} from '@/tooling/inject'
import { readAppRoot } from '@/tooling/app-root'
import { type Manifest, resolveChain } from '@/tooling/manifest'
import { scan } from '@/tooling/scan'
import { recordToolingChain } from '@/tooling/stamp'

let target: string

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), 'canon-inject-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(target, { recursive: true, force: true })
})

const captureStderr = (): (() => string) => {
  const writes: string[] = []
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    writes.push(String(chunk))
    return true
  })
  return () => writes.join('')
}

const subfolder = (): string => {
  spawnSync('git', ['init', '-q', target], { env: gitEnv() })
  const sub = join(target, 'web')
  mkdirSync(sub)
  return sub
}

const scriptsOnly = (scripts: Record<string, string>): Manifest => ({
  name: 'scripts-only',
  dir: '/tooling/scripts-only',
  configsDir: '/tooling/scripts-only/configs',
  seedsDir: '/tooling/scripts-only/seeds',
  scripts,
  scriptOverrides: {},
  gitignore: [],
  devPackages: [],
})

const readManifest = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))

describe('injectManifest', () => {
  it('should write a minimal package.json before installing scripts into it', async () => {
    captureStderr()

    await injectManifest([scriptsOnly({ check: 'bun run lint' })], target)

    const written = readManifest()
    expect(written.name).toBe(basename(target).toLowerCase())
    expect(written.version).toBe('0.0.0')
    expect(written.type).toBe('module')
    expect(written.scripts).toEqual({ check: 'bun run lint' })
    expect(Object.keys(written)).not.toContain('private')
    expect(Object.keys(written)).not.toContain('description')
    expect(Object.keys(written)).not.toContain('main')
  })

  it('should leave an existing package.json as it was', async () => {
    captureStderr()
    const body = '{"name":"mine","scripts":{"check":"x"}}\n'
    writeFileSync(join(target, 'package.json'), body)

    await injectManifest([scriptsOnly({ check: 'y', lint: 'z' })], target)

    const written = readManifest()
    expect(written.name).toBe('mine')
    expect(written.version).toBeUndefined()
    expect(written.scripts).toEqual({ check: 'x', lint: 'z' })
  })

  it('should leave an invalid package.json byte for byte and say it is invalid', async () => {
    const stderr = captureStderr()
    const body = '{ not json'
    writeFileSync(join(target, 'package.json'), body)

    await injectManifest([scriptsOnly({ check: 'y' })], target)

    expect(readFileSync(join(target, 'package.json'), 'utf8')).toBe(body)
    expect(stderr()).toContain(
      `package.json is not valid JSON: fix it in ${target}, then sync again`,
    )
    expect(stderr()).not.toContain('bun init')
  })

  it('should return the refusal and leave the scripts unwritten when the install fails', async () => {
    const stderr = captureStderr()
    const body = '{"name":"mine"}\n'
    writeFileSync(join(target, 'package.json'), body)
    writeFileSync(
      join(target, 'bunfig.toml'),
      '[install]\nregistry = "http://127.0.0.1:9"\n',
    )

    const result = await injectManifest(
      [
        {
          ...scriptsOnly({ check: 'bun run lint' }),
          devPackages: ['zz-nonexistent'],
        },
      ],
      target,
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe('install-failed')
    expect(result.message).toContain('zz-nonexistent')
    expect(readFileSync(join(target, 'package.json'), 'utf8')).toBe(body)
    expect(existsSync(join(target, '.gitignore'))).toBe(false)
    expect(stderr()).not.toContain('Applying scripts')
  }, 30_000)

  it('should install nothing for a dependency on a later major and keep the file', async () => {
    const stderr = captureStderr()
    const body = '{"devDependencies":{"typescript":"^7.0.0"}}\n'
    writeFileSync(join(target, 'package.json'), body)
    writeFileSync(
      join(target, 'bunfig.toml'),
      '[install]\nregistry = "http://127.0.0.1:9"\n',
    )

    const result = await injectManifest(
      [{ ...scriptsOnly({}), devPackages: ['typescript@^6'] }],
      target,
    )

    expect(result.ok).toBe(true)
    expect(readFileSync(join(target, 'package.json'), 'utf8')).toBe(body)
    expect(stderr()).not.toContain('Installing missing dependencies')
  })

  it('should write no package.json when the chain installs nothing', async () => {
    const stderr = captureStderr()

    await injectManifest([scriptsOnly({})], target)

    expect(existsSync(join(target, 'package.json'))).toBe(false)
    expect(stderr()).not.toContain('bun init')
  })
})

describe('injectSeeds over an existing destination', () => {
  it('should leave the file byte for byte', async () => {
    captureStderr()
    const mine = 'mine-only\n'
    writeFileSync(join(target, '.lintstagedrc'), mine)

    await injectSeeds(resolveChain(PROJECT_ROOT, 'base'), target)

    expect(readFileSync(join(target, '.lintstagedrc'), 'utf8')).toBe(mine)
  })

  it('should write the seed when the destination is missing', async () => {
    captureStderr()

    await injectSeeds(resolveChain(PROJECT_ROOT, 'base'), target)

    expect(readFileSync(join(target, '.lintstagedrc'), 'utf8')).toBe(
      readFileSync(
        join(PROJECT_ROOT, 'tooling/base/seeds/.lintstagedrc'),
        'utf8',
      ),
    )
  })
})

describe('injectSeeds with the base stack in a subfolder', () => {
  it('should write no .github seed into the subfolder', async () => {
    captureStderr()
    const sub = subfolder()

    await injectSeeds(resolveChain(PROJECT_ROOT, 'base'), sub)

    expect(existsSync(join(sub, '.github'))).toBe(false)
  })
})

describe('inject with dispositions', () => {
  const hold = (dispositions: Record<string, unknown>): void => {
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: {
            syncedAt: 'then',
            files: {},
            chain: ['base'],
            dispositions,
          },
        },
      }),
    )
  }

  it('should leave a declined config unwritten', async () => {
    captureStderr()
    hold({ '.oxfmtrc.json': { disposition: 'declined' } })

    const applied = await injectConfigs(
      resolveChain(PROJECT_ROOT, 'base'),
      target,
    )

    expect(existsSync(join(target, '.oxfmtrc.json'))).toBe(false)
    expect(applied).not.toContain('.oxfmtrc.json')
    expect(applied).toContain('commitlint.config.js')
  })

  it('should keep a customized config byte for byte', async () => {
    captureStderr()
    const mine = '{ "printWidth": 100 }\n'
    writeFileSync(join(target, '.oxfmtrc.json'), mine)
    hold({
      '.oxfmtrc.json': { disposition: 'customized', base: 'sha256:x' },
    })

    await injectConfigs(resolveChain(PROJECT_ROOT, 'base'), target)

    expect(readFileSync(join(target, '.oxfmtrc.json'), 'utf8')).toBe(mine)
  })

  it('should leave a declined seed unwritten', async () => {
    captureStderr()
    hold({ '.lintstagedrc': { disposition: 'declined' } })

    const applied = await injectSeeds(
      resolveChain(PROJECT_ROOT, 'base'),
      target,
    )

    expect(existsSync(join(target, '.lintstagedrc'))).toBe(false)
    expect(applied).not.toContain('.lintstagedrc')
  })

  it('should neither add a declined script nor override a customized one', async () => {
    captureStderr()
    writeFileSync(
      join(target, 'package.json'),
      '{"name":"mine","scripts":{"check":"mine"}}\n',
    )
    hold({
      'package.json:test:run': { disposition: 'declined' },
      'package.json:check': { disposition: 'customized', base: 'sha256:x' },
    })

    await injectManifest(
      [
        {
          ...scriptsOnly({ 'test:run': 'vitest run', lint: 'oxlint' }),
          scriptOverrides: { check: 'bun run gate' },
        },
      ],
      target,
    )

    expect(readManifest().scripts).toEqual({ check: 'mine', lint: 'oxlint' })
  })

  it('should leave a held script out of the skipped list over an invalid package.json', async () => {
    const stderr = captureStderr()
    writeFileSync(join(target, 'package.json'), '{ not json')
    hold({ 'package.json:test:run': { disposition: 'declined' } })

    await injectManifest(
      [scriptsOnly({ 'test:run': 'vitest run', lint: 'oxlint' })],
      target,
    )

    expect(stderr()).toContain('Scripts not added: lint')
    expect(stderr()).not.toContain('test:run')
  })
})

describe('inject over recorded files no stack ships', () => {
  it('should leave the config, the script file, and the package.json script in place', async () => {
    captureStderr()
    const workflow = '.github/workflows/retired.yml'
    const script = 'scripts/retired.sh'
    const pkg =
      '{"name":"mine","scripts":{"retired":"bash scripts/retired.sh"}}\n'
    mkdirSync(join(target, '.github', 'workflows'), { recursive: true })
    mkdirSync(join(target, 'scripts'))
    writeFileSync(join(target, workflow), 'name: Retired\n')
    writeFileSync(join(target, script), 'echo retired\n')
    writeFileSync(join(target, 'package.json'), pkg)
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: {
            syncedAt: 'then',
            files: { [workflow]: 'sha256:a', [script]: 'sha256:b' },
            chain: ['base'],
            dispositions: {},
          },
        },
      }),
    )
    const chain = resolveChain(PROJECT_ROOT, 'base')

    await injectConfigs(chain, target)
    await injectSeeds(chain, target)
    await injectManifest([scriptsOnly({ lint: 'oxlint' })], target)

    expect(readFileSync(join(target, workflow), 'utf8')).toBe('name: Retired\n')
    expect(readFileSync(join(target, script), 'utf8')).toBe('echo retired\n')
    expect(readManifest().scripts).toEqual({
      retired: 'bash scripts/retired.sh',
      lint: 'oxlint',
    })
  })
})

describe('injectSeeds with a config at the same path', () => {
  it('should leave the path to the config the chain ships', async () => {
    captureStderr()

    const applied = await injectSeeds(resolveChain(PROJECT_ROOT, 'web'), target)

    expect(applied).not.toContain('.github/workflows/verify.yml')
  })
})

describe('injectConfigs over a derived verify.ts', () => {
  const RUNNER = join(PROJECT_ROOT, 'tooling/base/configs/scripts/verify.ts')
  const STALE = '// derived web copy\n'

  const seedStale = (dir: string): void => {
    mkdirSync(join(dir, 'scripts'), { recursive: true })
    writeFileSync(join(dir, 'scripts/verify.ts'), STALE)
  }

  it('should overwrite it with the base runner at a root', async () => {
    captureStderr()
    seedStale(target)

    await injectConfigs(resolveChain(PROJECT_ROOT, 'web'), target)

    expect(readFileSync(join(target, 'scripts/verify.ts'), 'utf8')).toBe(
      readFileSync(RUNNER, 'utf8'),
    )
  })

  it('should overwrite it with the base runner in a --skip base subfolder', async () => {
    captureStderr()
    const sub = subfolder()
    seedStale(sub)

    await injectConfigs(
      resolveChain(PROJECT_ROOT, 'vite-react', { skipStack: 'base' }),
      sub,
    )

    expect(readFileSync(join(sub, 'scripts/verify.ts'), 'utf8')).toBe(
      readFileSync(RUNNER, 'utf8'),
    )
  })

  it('should write no other base config into a --skip base subfolder', async () => {
    captureStderr()
    const sub = subfolder()

    await injectConfigs(
      resolveChain(PROJECT_ROOT, 'vite-react', { skipStack: 'base' }),
      sub,
    )

    expect(existsSync(join(sub, 'commitlint.config.js'))).toBe(false)
  })

  it('should give a --skip base subfolder the stack phase list', async () => {
    captureStderr()
    const sub = subfolder()

    await injectConfigs(
      resolveChain(PROJECT_ROOT, 'vite-react', { skipStack: 'base' }),
      sub,
    )

    expect(readFileSync(join(sub, 'scripts/verify.json'), 'utf8')).toBe(
      readFileSync(
        join(PROJECT_ROOT, 'tooling/web/configs/scripts/verify.json'),
        'utf8',
      ),
    )
  })
})

describe('injectGitignore', () => {
  it('should resolve the web chain and add the screenshots entry to a target .gitignore', async () => {
    const chain = resolveChain(PROJECT_ROOT, 'web')

    const added = await injectGitignore(chain, target)

    expect(added).toContain('screenshots/')
    expect(readFileSync(join(target, '.gitignore'), 'utf8')).toContain(
      'screenshots/',
    )
  })

  describe('over a file that narrows a managed directory', () => {
    const NARROWED = '.vscode/*\n!.vscode/tasks.json\n'
    const editor: Manifest = {
      ...scriptsOnly({}),
      name: 'editor',
      gitignore: [{ header: '# Editor', entries: ['.vscode/'] }],
    }

    beforeEach(() => {
      captureStderr()
      writeFileSync(join(target, '.gitignore'), NARROWED)
    })

    it('should leave the file alone when the narrower option is on', async () => {
      const added = await injectGitignore([editor], target, {
        narrower: true,
      })

      expect(added).toEqual([])
      expect(readFileSync(join(target, '.gitignore'), 'utf8')).toBe(NARROWED)
    })

    it('should append the bare directory when the option is off', async () => {
      const added = await injectGitignore([editor], target)

      expect(added).toEqual(['.vscode/'])
    })

    it('should leave the file alone through injectManifest', async () => {
      await injectManifest([editor], target)

      expect(readFileSync(join(target, '.gitignore'), 'utf8')).toBe(NARROWED)
    })
  })
})

describe('injectGitattributes', () => {
  const designRecord: Manifest = {
    ...scriptsOnly({}),
    name: 'reference-pages',
    gitattributes: [
      {
        header: '# Reference pages',
        entries: ['docs/reference/** linguist-documentation'],
      },
    ],
  }

  it('should create .gitattributes with the section when the file is absent', async () => {
    captureStderr()

    const added = await injectGitattributes([designRecord], target)

    expect(added).toEqual(['docs/reference/** linguist-documentation'])
    expect(readFileSync(join(target, '.gitattributes'), 'utf8')).toBe(
      '\n# Reference pages\ndocs/reference/** linguist-documentation\n',
    )
  })

  it('should keep a project line and its order when it appends the entry', async () => {
    captureStderr()
    writeFileSync(join(target, '.gitattributes'), '* text=auto\n*.png binary\n')

    await injectGitattributes([designRecord], target)

    expect(readFileSync(join(target, '.gitattributes'), 'utf8')).toBe(
      '* text=auto\n*.png binary\n\n# Reference pages\ndocs/reference/** linguist-documentation\n',
    )
  })

  it('should add nothing and write no file when no manifest carries the section', async () => {
    const added = await injectGitattributes([scriptsOnly({})], target)

    expect(added).toEqual([])
    expect(existsSync(join(target, '.gitattributes'))).toBe(false)
  })

  it('should not add the entry twice on a second run', async () => {
    captureStderr()
    await injectGitattributes([designRecord], target)

    const added = await injectGitattributes([designRecord], target)

    expect(added).toEqual([])
  })
})

describe('sync under a recorded app root', () => {
  let toolkit: string

  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-inject-stack-'))
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
  })

  const rootedStack = (): Manifest => {
    const dir = join(toolkit, 'tooling', 'rooted')
    const write = (rel: string, body: string): void => {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), body)
    }
    write('configs/tsconfig.json', '{ "paths": ["./{{appRoot}}/*"] }\n')
    write('configs/src/test/setup.ts', 'export {}\n')
    write('seeds/src/site.ts', 'export const site = {}\n')
    return {
      name: 'rooted',
      dir,
      configsDir: join(dir, 'configs'),
      seedsDir: join(dir, 'seeds'),
      scripts: {},
      scriptOverrides: {},
      gitignore: [],
      devPackages: [],
    }
  }

  const recordRoot = (appRoot: string): void => {
    mkdirSync(join(target, 'canon', 'config'), { recursive: true })
    writeFileSync(
      stampPath(target),
      JSON.stringify({
        covers: ['tooling'],
        domains: { tooling: { syncedAt: 'then', files: {}, appRoot } },
      }),
    )
  }

  it('should render the recorded root into a golden config', async () => {
    captureStderr()
    recordRoot('web')

    await injectConfigs([rootedStack()], target)

    expect(readFileSync(join(target, 'tsconfig.json'), 'utf8')).toBe(
      '{ "paths": ["./web/*"] }\n',
    )
  })

  it('should land a golden config under src/ in the recorded root', async () => {
    captureStderr()
    recordRoot('web')

    await injectConfigs([rootedStack()], target)

    expect(existsSync(join(target, 'web', 'test', 'setup.ts'))).toBe(true)
    expect(existsSync(join(target, 'src'))).toBe(false)
  })

  it('should land a seed under src/ in the recorded root', async () => {
    captureStderr()
    recordRoot('web')

    await injectSeeds([rootedStack()], target)

    expect(existsSync(join(target, 'web', 'site.ts'))).toBe(true)
    expect(existsSync(join(target, 'src'))).toBe(false)
  })

  it('should read every rendered config as matching after the write', async () => {
    captureStderr()
    recordRoot('web')
    const chain = [rootedStack()]
    await injectConfigs(chain, target)

    const result = scan(chain, target)

    expect(result.configs.map((entry) => entry.state)).toEqual([
      'matching',
      'matching',
    ])
  })

  it('should render src for a target that recorded no root', async () => {
    captureStderr()

    await injectConfigs([rootedStack()], target)

    expect(readFileSync(join(target, 'tsconfig.json'), 'utf8')).toBe(
      '{ "paths": ["./src/*"] }\n',
    )
    expect(existsSync(join(target, 'src', 'test', 'setup.ts'))).toBe(true)
  })

  it('should keep the recorded root through a later sync stamp', async () => {
    captureStderr()
    recordRoot('web')
    const chain = [rootedStack()]
    await injectConfigs(chain, target)

    await recordToolingChain(toolkit, target, chain, new Date())

    expect(readAppRoot(target)).toBe('web')
    expect(scan(chain, target).configs.map((entry) => entry.state)).toEqual([
      'matching',
      'matching',
    ])
  })
})
