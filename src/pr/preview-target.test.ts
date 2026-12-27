import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initBranchRepo } from '@/commands/pr/fixture'
import type { PreviewConfig, PreviewTarget } from '@/pr/drive-copy'
import {
  choosePreview,
  pickTargets,
  readBranchPaths,
} from '@/pr/preview-target'

const MAIN: PreviewConfig = { writes: ['board'], env: 'ROOT', keep: [] }

function target(
  name: string,
  root: string,
  paths: readonly string[] = [],
): PreviewTarget {
  return { name, root, paths, health: [], writes: [], env: 'ROOT', keep: [] }
}

const WEB = target('web', 'apps/web')
const DOCS = target('docs', 'apps/web/docs')

describe('pickTargets', () => {
  it.each([
    ['a site-only change', ['apps/web/index.html'], ['web'], []],
    ['a main-only change', ['src/app.ts'], ['main'], ['src/app.ts']],
    [
      'a change to both, the main app first',
      ['apps/web/index.html', 'src/app.ts'],
      ['main', 'web'],
      ['src/app.ts'],
    ],
    ['a lockfile outside every target', ['bun.lock'], ['main'], ['bun.lock']],
    ['no change at all', [], ['main'], []],
    [
      'a folder sharing a target as a prefix',
      ['apps/web-old/a.ts'],
      ['main'],
      ['apps/web-old/a.ts'],
    ],
    ['a target inside another', ['apps/web/docs/a.md'], ['docs'], []],
    [
      'two targets, in config order',
      ['apps/web/docs/a.md', 'apps/web/a.ts'],
      ['web', 'docs'],
      [],
    ],
  ])('should pick for %s', (_label, changed, names, uncovered) => {
    expect(pickTargets([WEB, DOCS], true, changed)).toEqual({
      names,
      uncovered,
    })
  })

  it('should pick nothing for a change under no target when no flat table exists', () => {
    expect(pickTargets([WEB], false, ['src/app.ts'])).toEqual({
      names: [],
      uncovered: ['src/app.ts'],
    })
  })

  it('should pick every target sharing the longest folder', () => {
    const ui = ['packages/ui']

    expect(
      pickTargets(
        [target('web', 'web', ui), target('desk', 'desk', ui)],
        true,
        ['packages/ui/button.ts'],
      ).names,
    ).toEqual(['web', 'desk'])
  })
})

describe('choosePreview', () => {
  const both = { kind: 'read' as const, config: MAIN, targets: [WEB] }

  it('should read no changed path and report no field when the project declares no target', async () => {
    const readChanged = vi.fn(async () => undefined)

    const choice = await choosePreview(
      { kind: 'read', config: MAIN },
      undefined,
      readChanged,
    )

    expect(choice).toMatchObject({ kind: 'chosen', config: MAIN })
    expect(choice).toHaveProperty('fields', {})
    expect(readChanged).not.toHaveBeenCalled()
  })

  it('should choose the first app and name every one the change touches', async () => {
    const choice = await choosePreview(both, undefined, async () => [
      'apps/web/a.ts',
      'src/app.ts',
    ])

    expect(choice).toMatchObject({
      kind: 'chosen',
      config: MAIN,
      fields: { target: 'main', targets: ['main', 'web'] },
    })
  })

  it('should let a named target override the pick', async () => {
    const choice = await choosePreview(both, 'web', async () => ['src/app.ts'])

    expect(choice).toMatchObject({
      kind: 'chosen',
      app: WEB,
      fields: { target: 'web', targets: ['web'] },
    })
  })

  it('should refuse an unknown name with the names the project declares', async () => {
    expect(await choosePreview(both, 'site', async () => [])).toEqual({
      kind: 'unknown-target',
      declared: ['main', 'web'],
    })
  })

  it('should refuse the main name when no flat table exists', async () => {
    const read = { kind: 'targets' as const, targets: [WEB] }

    expect(await choosePreview(read, 'main', async () => [])).toEqual({
      kind: 'unknown-target',
      declared: ['web'],
    })
  })

  it('should choose nothing, never the first target, for a change no preview covers', async () => {
    const read = { kind: 'targets' as const, targets: [WEB] }

    expect(
      await choosePreview(read, undefined, async () => ['src/app.ts']),
    ).toEqual({
      kind: 'none',
      fields: { target: null, targets: [] },
      uncovered: ['src/app.ts'],
    })
  })

  it('should report the change as unread rather than fall to the flat table', async () => {
    expect(await choosePreview(both, undefined, async () => undefined)).toEqual(
      { kind: 'unread' },
    )
  })
})

describe('readBranchPaths', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-preview-target-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should name a file moved between two apps under both folders', async () => {
    initBranchRepo(tempDir, {})
    mkdirSync(join(tempDir, 'web'))
    renameSync(join(tempDir, 'README.md'), join(tempDir, 'web/README.md'))
    execaSync('git', ['-C', tempDir, 'add', '.'])

    const paths = await readBranchPaths(tempDir, () => {})

    expect([...paths].sort()).toEqual(['README.md', 'web/README.md'])
  })

  it('should warn and read as unchanged where git has no trunk to compare', async () => {
    execaSync('git', ['-C', tempDir, 'init', '-q', '-b', 'feat/x'])
    const warnings: string[] = []

    const paths = await readBranchPaths(tempDir, (message) =>
      warnings.push(message),
    )

    expect(paths).toEqual([])
    expect(warnings).toEqual([expect.stringContaining('--target')])
  })
})
