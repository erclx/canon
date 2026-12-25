import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROJECT_ROOT } from '@/roots/project'
import { loadManifest } from '@/tooling/manifest'
import {
  readReference,
  referenceRoots,
  renderStackSections,
  resolveReference,
} from '@/tooling/read'

/**
 * A root outside this repository is what separates the package copy from the
 * authoring root. Both resolve to the same directory when the CLI runs here, so
 * a fixture under the repository would pass whether the fallback exists or not.
 */
let ROOT: string

function writeReference(relToRoot: string, content: string): void {
  const path = join(ROOT, relToRoot)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-tooling-read-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('referenceRoots', () => {
  it('should put the package corpus behind the authoring root and name no other', () => {
    expect(referenceRoots(ROOT).map((each) => each.dir)).toEqual([
      join(ROOT, 'tooling'),
      join(PROJECT_ROOT, 'tooling'),
    ])
  })
})

describe('resolveReference', () => {
  it('should prefer the authoring root over the package copy', () => {
    writeReference('tooling/base/reference.md', '# Authored\n')

    expect(resolveReference(ROOT, 'base')).toEqual({
      path: join(ROOT, 'tooling', 'base', 'reference.md'),
      root: ROOT,
      source: join('tooling', 'base', 'reference.md'),
    })
  })

  it('should fall back to the package copy when the project authors none', () => {
    const resolved = resolveReference(ROOT, 'base')

    expect(resolved).toEqual({
      path: join(PROJECT_ROOT, 'tooling', 'base', 'reference.md'),
      root: PROJECT_ROOT,
      source: join('<canon>', 'tooling', 'base', 'reference.md'),
    })
  })

  it('should spell the package source so nothing joins it to a project root', () => {
    // The field promises a repo-relative path everywhere else, which a package copy cannot cover.
    expect(resolveReference(ROOT, 'base')?.source).toContain('<canon>')
  })

  it('should return undefined for a stack under no root', () => {
    expect(resolveReference(ROOT, 'bogus')).toBeUndefined()
  })
})

describe('readReference', () => {
  it('should read the resolved copy verbatim', () => {
    writeReference('tooling/base/reference.md', '# Base\n')
    const resolved = resolveReference(ROOT, 'base')

    expect(resolved && readReference(resolved)).toBe('# Base\n')
  })

  it('should print one topic file after the main reference', () => {
    writeReference('tooling/web/reference.md', '# Web\n')
    writeReference('tooling/web/reference-screenshots.md', '# Shots\n')
    const resolved = resolveReference(ROOT, 'web')

    expect(resolved && readReference(resolved)).toBe('# Web\n\n# Shots\n')
  })

  it('should print topic files in name order whatever the locale sorts', () => {
    writeReference('tooling/web/reference.md', '# Web\n')
    writeReference('tooling/web/reference-b.md', '# B\n')
    writeReference('tooling/web/reference-Z.md', '# Z\n')
    writeReference('tooling/web/reference-a.md', '# A\n')
    const resolved = resolveReference(ROOT, 'web')

    expect(resolved && readReference(resolved)).toBe(
      '# Web\n\n# Z\n\n# A\n\n# B\n',
    )
  })

  it('should ignore a file that is not a topic of the reference', () => {
    writeReference('tooling/web/reference.md', '# Web\n')
    writeReference('tooling/web/reference-.md', '# Empty\n')
    writeReference('tooling/web/references.md', '# Other\n')
    writeReference('tooling/web/reference-notes.txt', 'notes\n')
    const resolved = resolveReference(ROOT, 'web')

    expect(resolved && readReference(resolved)).toBe('# Web\n')
  })
})

describe('renderStackSections', () => {
  function writeStack(manifest: string): void {
    writeReference('tooling/demo/manifest.toml', manifest)
  }

  it('should list the stack configs and seeds under Sync and its gitignore groups', () => {
    writeStack(
      [
        '[stack]',
        'name = "demo"',
        'extends = "base"',
        '',
        '[gitignore]',
        '"# Build" = ["dist/"]',
        '"# Playwright" = ["test-results/", "playwright-report/"]',
        '',
      ].join('\n'),
    )
    writeReference('tooling/demo/configs/.oxlintrc.json', '{}\n')
    writeReference('tooling/demo/configs/tsconfig.json', '{}\n')
    writeReference('tooling/demo/seeds/canon/context/index.md', '# Index\n')
    const manifest = loadManifest(ROOT, 'demo')

    expect(manifest && renderStackSections(manifest)).toBe(
      [
        '',
        '## Sync',
        '',
        'Sync keeps these current, from `configs/`:',
        '',
        '- `.oxlintrc.json`',
        '- `tsconfig.json`',
        '',
        'Sync copies these once, from `seeds/`:',
        '',
        '- `canon/context/index.md`',
        '',
        '## Gitignore',
        '',
        '- `# Build`: `dist/`',
        '- `# Playwright`: `test-results/`, `playwright-report/`',
        '',
      ].join('\n'),
    )
  })

  it('should print each gitattributes group under its own heading', () => {
    writeStack(
      '[stack]\nname = "demo"\n\n[gitattributes]\n"# Reference pages" = ["docs/reference/** linguist-documentation"]\n',
    )
    const manifest = loadManifest(ROOT, 'demo')

    expect(manifest && renderStackSections(manifest)).toBe(
      [
        '',
        '## Gitattributes',
        '',
        '- `# Reference pages`: `docs/reference/** linguist-documentation`',
        '',
      ].join('\n'),
    )
  })

  it('should print no empty heading for a stack with no seeds or groups', () => {
    writeStack('[stack]\nname = "demo"\n')
    writeReference('tooling/demo/configs/tsconfig.json', '{}\n')
    const manifest = loadManifest(ROOT, 'demo')
    const printed = manifest ? renderStackSections(manifest) : ''

    expect(printed).toContain('`tsconfig.json`')
    expect(printed).not.toContain('seeds/')
    expect(printed).not.toContain('## Gitignore')
  })

  it('should print nothing for a stack shipping no files and no groups', () => {
    writeStack('[stack]\nname = "demo"\n')
    const manifest = loadManifest(ROOT, 'demo')

    expect(manifest && renderStackSections(manifest)).toBe('')
  })
})
