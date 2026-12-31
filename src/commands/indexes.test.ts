import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const CLI = join(import.meta.dirname, '..', 'cli.ts')
const ENTRY = '- [A](a.md): First'

let scratch: string
let root: string
let outside: string

async function seedStaleIndex(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'index.md'),
    '---\ntitle: Fixture\nsubtitle: Sub\n---\n\n# Fixture\n\nSub\n',
  )
  await writeFile(
    join(dir, 'a.md'),
    '---\ntitle: A\ndescription: First\n---\n\nbody\n',
  )
}

function regen(...args: string[]) {
  return execa('bun', [CLI, 'indexes', 'regen', ...args], {
    cwd: root,
    reject: false,
  })
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'canon-indexes-')))
  root = join(scratch, 'root')
  outside = join(scratch, 'outside')
  await mkdir(root)
  await seedStaleIndex(outside)
})

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('canon indexes regen with a path it cannot act on', () => {
  it('should fail and name a path outside the root', async () => {
    const path = join(outside, 'index.md')

    const { exitCode, stderr } = await regen(path)

    expect(exitCode).toBe(1)
    expect(stderr).toContain(path)
  })

  it('should print a command that regenerates the outside index', async () => {
    const { stderr } = await regen(join(outside, 'index.md'))
    const printed = /canon indexes regen (.+)$/m.exec(stderr)?.[1]

    const rerun = await execa(`bun ${CLI} indexes regen ${printed}`, {
      cwd: root,
      reject: false,
      shell: true,
    })

    expect(rerun.exitCode).toBe(0)
    expect(await readFile(join(outside, 'index.md'), 'utf8')).toContain(ENTRY)
  })

  it('should offer no command when the outside path has no index either', async () => {
    await writeFile(join(scratch, 'loose.md'), 'body\n')

    const { exitCode, stderr } = await regen(join(scratch, 'loose.md'))

    expect(exitCode).toBe(1)
    expect(stderr).not.toContain('--root')
  })

  it('should fail and name a path that does not exist', async () => {
    const { exitCode, stderr } = await regen('nope.md')

    expect(exitCode).toBe(1)
    expect(stderr).toContain('nope.md')
  })

  it('should fail and name a folder with no index', async () => {
    await mkdir(join(root, 'plain'))

    const { exitCode, stderr } = await regen('plain')

    expect(exitCode).toBe(1)
    expect(stderr).toContain('plain')
  })

  it('should regenerate the paths it can reach before failing', async () => {
    await seedStaleIndex(join(root, 'docs'))

    const { exitCode } = await regen(join(outside, 'index.md'), 'docs/a.md')

    expect(exitCode).toBe(1)
    expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toContain(
      ENTRY,
    )
  })

  it('should rank the failure above drift under a dry run', async () => {
    await seedStaleIndex(join(root, 'docs'))

    const { exitCode } = await regen('--dry-run', 'docs/a.md', 'nope.md')

    expect(exitCode).toBe(1)
  })
})

describe('canon indexes regen with a path a commit hook passes', () => {
  it('should warn and succeed on a file under no index', async () => {
    await writeFile(join(root, 'README.md'), 'body\n')

    const { exitCode, stderr } = await regen(join(root, 'README.md'))

    expect(exitCode).toBe(0)
    expect(stderr).toContain('README.md')
  })

  it('should regenerate a real path when the root is a symlink', async () => {
    await seedStaleIndex(join(root, 'docs'))
    const link = join(scratch, 'link')
    await symlink(root, link)

    const { exitCode } = await regen('--root', link, join(root, 'docs', 'a.md'))

    expect(exitCode).toBe(0)
    expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toContain(
      ENTRY,
    )
  })
})

describe('canon indexes regen --json', () => {
  it('should list each unresolved path as given with its reason', async () => {
    await mkdir(join(root, 'plain'))
    await writeFile(join(root, 'README.md'), 'body\n')
    const foreign = join(outside, 'index.md')

    const { stdout } = await regen(
      '--json',
      foreign,
      'nope.md',
      'plain',
      'README.md',
    )

    expect(JSON.parse(stdout)).toEqual({
      root,
      dryRun: false,
      results: [],
      unresolved: [
        { path: foreign, reason: 'outside-root' },
        { path: 'nope.md', reason: 'missing' },
        { path: 'plain', reason: 'folder-not-indexed' },
        { path: 'README.md', reason: 'file-not-indexed' },
      ],
    })
  })

  it('should carry an empty unresolved list when every path resolved', async () => {
    await seedStaleIndex(join(root, 'docs'))

    const { stdout } = await regen('--json', 'docs')

    expect(JSON.parse(stdout)).toMatchObject({
      results: [{ action: 'written' }],
      unresolved: [],
    })
  })
})
