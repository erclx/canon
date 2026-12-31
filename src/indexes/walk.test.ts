import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  findIndexedAncestor,
  isIgnored,
  listIndexes,
  locateIndexedFolder,
} from '@/indexes/walk'

let root: string

function seedIndex(relativeDir: string): void {
  const dir = join(root, relativeDir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'index.md'),
    '---\ntitle: T\nsubtitle: S\n---\n\n# T\n\nS\n',
  )
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-walk-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('listIndexes', () => {
  it('should skip vendored and git trees outside a git repository', async () => {
    seedIndex('real')
    seedIndex('node_modules/pkg')
    seedIndex('.git/weird')

    const found = await listIndexes(root)

    expect(found).toEqual([join(root, 'real', 'index.md')])
  })

  it('should find a nested index at any depth', async () => {
    seedIndex('a/b/c')

    const found = await listIndexes(root)

    expect(found).toEqual([join(root, 'a', 'b', 'c', 'index.md')])
  })

  it('should return an empty list when nothing is indexed', async () => {
    mkdirSync(join(root, 'plain'), { recursive: true })

    expect(await listIndexes(root)).toEqual([])
  })

  it('should sort results so index output is deterministic', async () => {
    seedIndex('zebra')
    seedIndex('alpha')

    const found = await listIndexes(root)

    expect(found).toEqual([
      join(root, 'alpha', 'index.md'),
      join(root, 'zebra', 'index.md'),
    ])
  })
})

describe('isIgnored', () => {
  async function initRepo(ignoreBody: string): Promise<void> {
    // Strips `GIT_DIR` as production does, since an inherited one would send `init` to the hook's repository.
    await $`git -C ${root} init --quiet`.env(gitEnv()).quiet()
    writeFileSync(join(root, '.gitignore'), ignoreBody)
  }

  it('should report an ignored folder as ignored', async () => {
    await initRepo('board/\n')
    seedIndex('board')

    expect(await isIgnored(root, join(root, 'board', 'index.md'))).toBe(true)
  })

  it('should report a tracked folder as not ignored', async () => {
    await initRepo('board/\n')
    seedIndex('docs')

    expect(await isIgnored(root, join(root, 'docs', 'index.md'))).toBe(false)
  })

  it('should report nothing as ignored outside a git repository', async () => {
    seedIndex('board')

    expect(await isIgnored(root, join(root, 'board', 'index.md'))).toBe(false)
  })
})

describe('findIndexedAncestor', () => {
  it('should walk up to an indexed folder when the boundary is the filesystem root', () => {
    seedIndex('docs')
    mkdirSync(join(root, 'docs', 'deep'))

    expect(findIndexedAncestor(join(root, 'docs', 'deep'), '/')).toBe(
      join(root, 'docs'),
    )
  })
})

describe('locateIndexedFolder', () => {
  let outside: string

  beforeEach(() => {
    outside = mkdtempSync(join(tmpdir(), 'canon-walk-outside-'))
  })

  afterEach(() => {
    rmSync(outside, { recursive: true, force: true })
  })

  it('should locate the nearest indexed folder above a file', () => {
    seedIndex('docs')
    mkdirSync(join(root, 'docs', 'deep'))
    writeFileSync(join(root, 'docs', 'deep', 'page.md'), 'body\n')

    expect(
      locateIndexedFolder(join(root, 'docs', 'deep', 'page.md'), root),
    ).toEqual({ dir: join(root, 'docs') })
  })

  it('should report a path that does not exist as missing', () => {
    expect(locateIndexedFolder(join(root, 'nope.md'), root)).toEqual({
      reason: 'missing',
    })
  })

  it('should report a path that runs through a file as missing', () => {
    writeFileSync(join(root, 'page.md'), 'body\n')

    expect(locateIndexedFolder(join(root, 'page.md', 'nope'), root)).toEqual({
      reason: 'missing',
    })
  })

  it('should report an existing path beyond the root as outside it', () => {
    writeFileSync(join(outside, 'index.md'), 'body\n')

    expect(locateIndexedFolder(join(outside, 'index.md'), root)).toEqual({
      reason: 'outside-root',
    })
  })

  it('should report a sibling folder sharing the root as a prefix as outside it', () => {
    mkdirSync(join(root, 'app'))
    mkdirSync(join(root, 'app-two'))

    expect(
      locateIndexedFolder(join(root, 'app-two'), join(root, 'app')),
    ).toEqual({ reason: 'outside-root' })
  })

  it('should report a folder with no index at or above it', () => {
    mkdirSync(join(root, 'plain'))

    expect(locateIndexedFolder(join(root, 'plain'), root)).toEqual({
      reason: 'folder-not-indexed',
    })
  })

  it('should report a file with no index above it apart from a folder', () => {
    writeFileSync(join(root, 'README.md'), 'body\n')

    expect(locateIndexedFolder(join(root, 'README.md'), root)).toEqual({
      reason: 'file-not-indexed',
    })
  })

  it('should read a real path as inside a root reached through a symlink', () => {
    seedIndex('docs')
    const link = join(outside, 'link')
    symlinkSync(root, link)

    expect(locateIndexedFolder(join(root, 'docs', 'index.md'), link)).toEqual({
      dir: join(link, 'docs'),
    })
  })

  it('should read a symlinked path as inside its real root', () => {
    seedIndex('docs')
    const link = join(outside, 'link')
    symlinkSync(root, link)

    expect(locateIndexedFolder(join(link, 'docs', 'index.md'), root)).toEqual({
      dir: join(root, 'docs'),
    })
  })

  it('should read a linked file inside the root as inside when its target is not', () => {
    writeFileSync(join(outside, 'shared.md'), 'body\n')
    symlinkSync(join(outside, 'shared.md'), join(root, 'shared.md'))

    expect(locateIndexedFolder(join(root, 'shared.md'), root)).toEqual({
      reason: 'file-not-indexed',
    })
  })

  it('should read a linked file whose target is gone as a file rather than missing', () => {
    symlinkSync(join(root, 'gone.md'), join(root, 'dangling.md'))

    expect(locateIndexedFolder(join(root, 'dangling.md'), root)).toEqual({
      reason: 'file-not-indexed',
    })
  })
})
