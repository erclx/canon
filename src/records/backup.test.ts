import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  BACKED_FOLDERS,
  EXCLUDED_ENTRIES,
  projectBranch,
  pullRecords,
  pushRecords,
} from '@/records/backup'
import { MAX_RECORD_BYTES } from '@/records/push-guard'
import { OVERDUE_MS, REFUSAL_MARKER } from '@/records/push-refusal'

let ROOT: string
let ORIGIN: string

const RECORDS_GIT_DIR = join('.claude', '.records.git')

/**
 * `gitEnv()` keeps these fixtures off the repository under test, since the
 * pre-push hook exports `GIT_DIR` and `GIT_WORK_TREE`, which beat `-C`, and
 * the suite would otherwise fail only when run from a hook.
 */
async function git(args: string[]): Promise<string> {
  const result = await $`git ${args}`.env(gitEnv()).quiet().nothrow()
  return result.stdout.toString().trim()
}

function recordsGit(root: string, args: string[]): Promise<string> {
  return git(['--git-dir', join(root, RECORDS_GIT_DIR), ...args])
}

/**
 * A git project with one record per backed folder and no records history.
 * The `git init` matters, since both verbs refuse when the project's own
 * remotes cannot be read, so a bare directory tests the refusal instead.
 */
async function makeProject(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'canon-backup-'))
  for (const folder of BACKED_FOLDERS) {
    mkdirSync(join(root, '.claude', folder), { recursive: true })
    writeFileSync(join(root, '.claude', folder, 'entry.md'), `# ${folder}\n`)
  }
  await git(['init', '--quiet', root])
  return root
}

/** Every path the records origin holds on a project's branch, newline-joined. */
async function trackedOnOrigin(root: string): Promise<string> {
  const branch = await projectBranch(root)
  return git(['-C', ORIGIN, 'ls-tree', '-r', '--name-only', branch])
}

async function makeRecordsRepo(root: string, origin: string): Promise<void> {
  await recordsGit(root, ['init'])
  await recordsGit(root, ['remote', 'add', 'origin', origin])
}

const CANON_ROOTS: string[] = []

function writeCanonRecord(root: string, path: string, text: string): void {
  const full = join(root, '.canon', path)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, text)
}

/** A sparse file one byte past the ceiling, replacing whatever the path held. */
function writeOversized(root: string, path: string): void {
  writeCanonRecord(root, path, '')
  truncateSync(join(root, '.canon', path), MAX_RECORD_BYTES + 1)
}

function canonRecordsGit(root: string, args: string[]): Promise<string> {
  const tree = join(root, '.canon')
  return git([
    '-C',
    tree,
    '--git-dir',
    join(tree, '.records.git'),
    '--work-tree',
    tree,
    ...args,
  ])
}

/**
 * A git project at the `.canon` root holding `records`, keyed by path under
 * that root, with a records history pointed at `ORIGIN` and nothing committed.
 */
async function makeCanonProject(
  records: Record<string, string>,
): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'canon-backup-canon-'))
  CANON_ROOTS.push(root)
  for (const [path, text] of Object.entries(records)) {
    writeCanonRecord(root, path, text)
  }
  await git(['init', '--quiet', root])

  const gitDir = join(root, '.canon', '.records.git')
  await git(['--git-dir', gitDir, 'init'])
  await git(['--git-dir', gitDir, 'remote', 'add', 'origin', ORIGIN])
  return root
}

/** The log, the index, and the object count, which a refused push must leave alone. */
async function recordsState(root: string): Promise<string[]> {
  return Promise.all([
    recordsGit(root, ['log', '--oneline']),
    recordsGit(root, ['ls-files']),
    recordsGit(root, ['count-objects', '-v']),
  ])
}

/**
 * Runs `verb` from inside the records work tree, where a linked worktree
 * session stands. A plain subdirectory reproduces it, since the pathspec
 * prefix from the current directory is what decides both cases.
 */
async function fromInsideWorkTree<T>(
  root: string,
  verb: () => Promise<T>,
): Promise<T> {
  const nested = join(root, '.claude', 'worktrees', 'feature')
  mkdirSync(nested, { recursive: true })
  const origin = process.cwd()

  try {
    process.chdir(nested)
    return await verb()
  } finally {
    process.chdir(origin)
  }
}

beforeEach(async () => {
  ROOT = await makeProject()
  ORIGIN = mkdtempSync(join(tmpdir(), 'canon-backup-origin-'))
  await git(['init', '--bare', ORIGIN])
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
  rmSync(ORIGIN, { recursive: true, force: true })
  for (const root of CANON_ROOTS.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('BACKED_FOLDERS', () => {
  // Both halves asserted, since a nested path or a sibling `archive` passes either alone.
  it('should name only top-level record folders', () => {
    expect(BACKED_FOLDERS.filter((folder) => folder.includes('/'))).toEqual([])
  })

  it('should carry no archive as a sibling of what it archives', () => {
    expect(
      BACKED_FOLDERS.filter((folder) => folder.endsWith('-archive')),
    ).toEqual([])
  })

  // The legacy allowlist alone. A `.canon` root reads its own listing, asserted below.
  it('should name exactly the record folders a legacy .claude root carries', () => {
    expect([...BACKED_FOLDERS]).toEqual([
      'diagrams',
      'groundwork',
      'intake',
      'plans',
      'proposals',
      'review',
      'slides',
      'tasks',
      'teach',
      'transcripts',
      'upstream',
      'walkthroughs',
    ])
  })
})

describe('EXCLUDED_ENTRIES', () => {
  it('should name exactly the top-level .canon entries a push never carries', () => {
    expect([...EXCLUDED_ENTRIES]).toEqual([
      'tmp',
      'ordinal-locks',
      '.records.git',
    ])
  })
})

describe('projectBranch', () => {
  it('should reduce the project origin the way remoteIdentity reduces one', async () => {
    await git([
      '-C',
      ROOT,
      'remote',
      'add',
      'origin',
      'git@github.com:Owner/Repo.git',
    ])

    expect(await projectBranch(ROOT)).toBe('github.com/owner/repo')
  })

  it('should fall back to the project directory basename with no origin', async () => {
    expect(await projectBranch(ROOT)).toBe(
      basename(resolve(ROOT)).toLowerCase(),
    )
  })

  it('should keep an underscore in the origin identity rather than dashing it out', async () => {
    await git([
      '-C',
      ROOT,
      'remote',
      'add',
      'origin',
      'git@github.com:owner/my_repo.git',
    ])

    expect(await projectBranch(ROOT)).toBe('github.com/owner/my_repo')
  })

  it('should build the push and pull ref path from it rather than a literal main', async () => {
    await git([
      '-C',
      ROOT,
      'remote',
      'add',
      'origin',
      'https://example.test/owner/other.git',
    ])
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    const branches = await git(['-C', ORIGIN, 'branch', '--list'])
    expect(branches).toContain('example.test/owner/other')
    expect(branches.split('\n')).not.toContain('main')
  })
})

describe('pushRecords', () => {
  it('should name the setup command when no records history exists', async () => {
    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-repository')
    expect(outcome.message).toContain('git --git-dir=')
  })

  it('should refuse when the records history has no origin', async () => {
    await recordsGit(ROOT, ['init'])

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-remote')
  })

  it('should refuse when the project remotes cannot be read', async () => {
    const bare = mkdtempSync(join(tmpdir(), 'canon-backup-bare-'))
    mkdirSync(join(bare, '.claude'), { recursive: true })
    await makeRecordsRepo(bare, ORIGIN)

    const outcome = await pushRecords(bare)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('remote-unreadable')

    const pushed = await git(['-C', ORIGIN, 'branch', '--list'])
    expect(pushed).toBe('')

    rmSync(bare, { recursive: true, force: true })
  })

  it('should refuse when the records origin is also a remote of the project', async () => {
    await git(['-C', ROOT, 'remote', 'add', 'origin', `${ORIGIN}.git`])
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('remote-shared')
  })

  it('should refuse a project remote spelled with the other transport', async () => {
    await git([
      '-C',
      ROOT,
      'remote',
      'add',
      'origin',
      'https://github.com/owner/repo.git',
    ])
    await recordsGit(ROOT, ['init'])
    await recordsGit(ROOT, [
      'remote',
      'add',
      'origin',
      'git@github.com:owner/repo.git',
    ])

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('remote-shared')
  })

  it('should carry a backed folder deleted in full since the last push', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    rmSync(join(ROOT, '.claude', 'intake'), { recursive: true, force: true })

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(1)

    const tracked = await trackedOnOrigin(ROOT)
    expect(tracked).not.toContain('intake/')
  })

  // A pathspec from the backed list alone never stages a retired folder's deletion.
  it('should carry a folder that left the backed list since the last push', async () => {
    const retired = join(ROOT, '.claude', 'plans-archive')
    mkdirSync(retired, { recursive: true })
    writeFileSync(join(retired, 'entry.md'), '# retired\n')
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)

    // Asserted first, since a name the pathspec never carries passes the test below.
    expect(await trackedOnOrigin(ROOT)).toContain('plans-archive/entry.md')

    rmSync(retired, { recursive: true, force: true })
    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(1)
    expect(await trackedOnOrigin(ROOT)).not.toContain('plans-archive/')
  })

  it('should commit every backed folder and push it to the records origin', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(BACKED_FOLDERS.length)
    expect(outcome.pushed).toBe(true)

    const tracked = await trackedOnOrigin(ROOT)
    expect(tracked.split('\n').sort()).toEqual(
      BACKED_FOLDERS.map((folder) => `${folder}/entry.md`).sort(),
    )
  })

  it('should carry no path outside the backed folders', async () => {
    mkdirSync(join(ROOT, '.claude', 'skills'), { recursive: true })
    writeFileSync(join(ROOT, '.claude', 'skills', 'a.md'), 'shipped\n')
    writeFileSync(join(ROOT, '.claude', 'ARCHITECTURE.md'), 'shipped\n')
    mkdirSync(join(ROOT, '.claude', '.tmp'), { recursive: true })
    writeFileSync(join(ROOT, '.claude', '.tmp', 'scratch.md'), 'scratch\n')
    await makeRecordsRepo(ROOT, ORIGIN)

    await pushRecords(ROOT)

    const tracked = await trackedOnOrigin(ROOT)
    expect(tracked).not.toContain('skills/')
    expect(tracked).not.toContain('ARCHITECTURE.md')
    expect(tracked).not.toContain('.tmp/')
  })

  // A new `.canon` directory is carried and first seen, and excluded names are not.
  it('should carry a new .canon folder as first seen, excluding tmp and ordinal-locks', async () => {
    const canonRoot = await makeCanonProject({
      'tasks/entry.md': '# tasks\n',
      'tmp/scratch.md': 'scratch\n',
    })
    mkdirSync(join(canonRoot, '.canon', 'ordinal-locks', '01'), {
      recursive: true,
    })

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.firstSeen).toEqual(['tasks'])

    const tracked = await trackedOnOrigin(canonRoot)
    expect(tracked).toContain('tasks/entry.md')
    expect(tracked).not.toContain('tmp/')
    expect(tracked).not.toContain('ordinal-locks/')
  })

  // A tracked excluded name would re-enter through `add -f`, so it leaves history once.
  it('should drop an excluded name the records index still tracks, once', async () => {
    const canonRoot = await makeCanonProject({
      'tasks/entry.md': '# tasks\n',
      'tmp/old/notes.md': 'old scratch\n',
    })
    await canonRecordsGit(canonRoot, ['add', '-f', '--', 'tasks', 'tmp'])
    await canonRecordsGit(canonRoot, [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--quiet',
      '-m',
      'older binary',
    ])
    writeCanonRecord(canonRoot, 'tmp/new-slug/backup.md', 'new scratch\n')

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.dropped).toEqual(['tmp'])
    expect(await trackedOnOrigin(canonRoot)).not.toContain('tmp/')

    const second = await pushRecords(canonRoot)

    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.dropped).toEqual([])
    expect(second.changed).toBe(0)
  })

  it('should carry a video workspace source and skip every media path under it', async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/plan.json': '{}\n',
      'video/demo/composition/index.html': '<html></html>\n',
      'video/demo/composition/assets/logo.png': 'png\n',
      'video/demo/composition/renders/final.txt': 'render\n',
      'video/demo/composition/snapshots/frame.png': 'png\n',
      'video/demo/composition/node_modules/pkg/index.js': 'js\n',
      'video/demo/composition/assets/intro.mp4': 'mp4\n',
      'video/demo/composition/assets/intro.webm': 'webm\n',
      'video/demo/composition/assets/intro.mov': 'mov\n',
      'video/demo/composition/assets/IMG_0001.MOV': 'mov\n',
      'video/demo/scratch/music-candidate.mp3': 'mp3\n',
      'video/demo/scratch/dry-run/notes.txt': 'notes\n',
      'video/demo/composition/assets/theme.mp3': 'mp3\n',
    })

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    expect((await trackedOnOrigin(canonRoot)).split('\n').sort()).toEqual([
      'video/demo/composition/assets/logo.png',
      'video/demo/composition/assets/theme.mp3',
      'video/demo/composition/index.html',
      'video/demo/plan.json',
    ])
  })

  it("should carry a take's records and skip its clip, its still, and every other image", async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/takes/take.json': '{}\n',
      'video/demo/takes/01-open/log.json': '{}\n',
      'video/demo/takes/01-open/camera.json': '{}\n',
      'video/demo/takes/01-open/clip.mp4': 'mp4\n',
      'video/demo/takes/01-open/still.jpg': 'jpg\n',
      'video/demo/takes/01-open/crop.PNG': 'png\n',
      'video/demo/takes/reel.webp': 'webp\n',
    })

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    expect((await trackedOnOrigin(canonRoot)).split('\n').sort()).toEqual([
      'video/demo/takes/01-open/camera.json',
      'video/demo/takes/01-open/log.json',
      'video/demo/takes/take.json',
    ])
  })

  it('should carry the log of a harness take that has no take.json', async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/plan.json': '{}\n',
      'video/demo/takes/02-harness/log.json': '{}\n',
      'video/demo/takes/02-harness/clip.webm': 'webm\n',
    })

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    expect((await trackedOnOrigin(canonRoot)).split('\n').sort()).toEqual([
      'video/demo/plan.json',
      'video/demo/takes/02-harness/log.json',
    ])
  })

  it('should carry nothing from a take folder holding only media, and refuse nothing', async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/plan.json': '{}\n',
      'video/demo/takes/01-open/clip.mp4': 'mp4\n',
      'video/demo/takes/01-open/still.jpeg': 'jpg\n',
    })

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    expect(await trackedOnOrigin(canonRoot)).toBe('video/demo/plan.json')
  })

  it('should not refuse a push over a skipped video file past the size cap', async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/plan.json': '{}\n',
    })
    const render = join(canonRoot, '.canon', 'video', 'demo', 'final.mp4')
    writeFileSync(render, '')
    truncateSync(render, MAX_RECORD_BYTES + 1)

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    expect(await trackedOnOrigin(canonRoot)).toBe('video/demo/plan.json')
  })

  it('should name a new file under a tracked folder as added, not first seen', async () => {
    const canonRoot = await makeCanonProject({
      'tasks/entry.md': '# tasks\n',
    })
    await pushRecords(canonRoot)
    writeCanonRecord(canonRoot, 'tasks/second.md', '# second\n')

    const outcome = await pushRecords(canonRoot)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.added).toEqual(['tasks/second.md'])
    expect(outcome.firstSeen).toEqual([])
  })

  it('should skip an oversized record by name and push the safe ones beside it', async () => {
    const canonRoot = await makeCanonProject({
      'groundwork/notes.md': '# notes\n',
      'tasks/entry.md': '# tasks\n',
    })
    writeOversized(canonRoot, 'groundwork/backup.tar')

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: true,
      pushed: true,
      changed: 2,
      added: ['groundwork/notes.md', 'tasks/entry.md'],
      skipped: [{ path: 'groundwork/backup.tar', bytes: MAX_RECORD_BYTES + 1 }],
    })
    const safe = 'groundwork/notes.md\ntasks/entry.md'
    expect(await trackedOnOrigin(canonRoot)).toBe(safe)
    expect(await canonRecordsGit(canonRoot, ['ls-files'])).toBe(safe)
  })

  it('should report an empty skipped list on a push with no oversized record', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({ ok: true, skipped: [] })
  })

  it('should succeed with nothing changed when the oversized record is the only pending one', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })
    await pushRecords(canonRoot)
    writeOversized(canonRoot, 'design/shot.png')

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: true,
      pushed: true,
      changed: 0,
      added: [],
      skipped: [{ path: 'design/shot.png' }],
    })
    expect(await trackedOnOrigin(canonRoot)).toBe('tasks/entry.md')
  })

  it('should commit nothing on a first push holding only an oversized record', async () => {
    const canonRoot = await makeCanonProject({ 'design/shot.png': 'small' })
    writeOversized(canonRoot, 'design/shot.png')

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: true,
      pushed: false,
      changed: 0,
      skipped: [{ path: 'design/shot.png' }],
    })
  })

  it('should keep the last backed-up version of a tracked record grown oversized', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/log.md': 'small\n' })
    await pushRecords(canonRoot)
    writeOversized(canonRoot, 'tasks/log.md')
    writeCanonRecord(canonRoot, 'tasks/next.md', '# next\n')

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: true,
      changed: 1,
      added: ['tasks/next.md'],
      skipped: [{ path: 'tasks/log.md' }],
    })
    const branch = await projectBranch(canonRoot)
    expect(await git(['-C', ORIGIN, 'show', `${branch}:tasks/log.md`])).toBe(
      'small',
    )
    expect(await trackedOnOrigin(canonRoot)).toBe('tasks/log.md\ntasks/next.md')
  })

  it.each([
    ['a space', 'design/big shot.bin', 'design/big.bin'],
    ['a leading colon', 'design/:shot.bin', 'design/shot.bin'],
    ['a glob character', 'design/*.bin', 'design/other.bin'],
    ['a bracket', 'design/[ab].bin', 'design/a.bin'],
    ['a non-ASCII character', 'design/é.bin', 'design/e.bin'],
  ])(
    'should match an oversized path carrying %s literally',
    async (_, oversized, neighbor) => {
      const canonRoot = await makeCanonProject({ [neighbor]: 'safe\n' })
      writeOversized(canonRoot, oversized)

      const outcome = await pushRecords(canonRoot)

      expect(outcome).toMatchObject({
        ok: true,
        changed: 1,
        skipped: [{ path: oversized }],
      })
      expect(await trackedOnOrigin(canonRoot)).toBe(neighbor)
    },
  )

  it('should refuse a credential beside an oversized record, naming the credential alone', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })
    await pushRecords(canonRoot)
    const before = await canonRecordsGit(canonRoot, ['count-objects', '-v'])
    writeOversized(canonRoot, 'design/shot.png')
    writeCanonRecord(canonRoot, 'plans/.env', `TOKEN=ghp_${'a'.repeat(36)}\n`)

    const outcome = await pushRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'unsafe-payload',
      blocked: [{ path: 'plans/.env', cause: 'credential' }],
    })
    expect(await canonRecordsGit(canonRoot, ['ls-files'])).toBe(
      'tasks/entry.md',
    )
    expect(await canonRecordsGit(canonRoot, ['count-objects', '-v'])).toBe(
      before,
    )
  })

  it('should refuse the whole push on a record carrying a credential', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    const before = await recordsState(ROOT)
    writeFileSync(
      join(ROOT, '.claude', 'plans', '.env'),
      `TOKEN=ghp_${'a'.repeat(36)}\n`,
    )

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('unsafe-payload')
    expect(outcome.blocked).toEqual([
      {
        path: 'plans/.env',
        cause: 'credential',
        detail: 'GitHub token at line 1',
      },
    ])
    expect(outcome.message).toContain('plans/.env')
    expect(await recordsState(ROOT)).toEqual(before)
  })

  it('should undo its own root commit when the push is rejected', async () => {
    await makeRecordsRepo(ROOT, join(ORIGIN, 'missing'))

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.message).toContain('undone')
    expect(
      await recordsGit(ROOT, ['rev-parse', '--verify', '--quiet', 'HEAD']),
    ).toBe('')
    expect(await recordsGit(ROOT, ['ls-files'])).toBe('')

    await recordsGit(ROOT, ['remote', 'set-url', 'origin', ORIGIN])
    const retried = await pushRecords(ROOT)

    expect(retried.ok).toBe(true)
    if (!retried.ok) return
    expect(retried.changed).toBe(BACKED_FOLDERS.length)
    expect(retried.pushed).toBe(true)
  })

  it('should undo a later commit when the push is rejected', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    const priorHead = await recordsGit(ROOT, ['rev-parse', 'HEAD'])
    writeFileSync(join(ROOT, '.claude', 'tasks', 'later.md'), '# later\n')
    await recordsGit(ROOT, [
      'remote',
      'set-url',
      'origin',
      join(ORIGIN, 'missing'),
    ])

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    expect(await recordsGit(ROOT, ['rev-parse', 'HEAD'])).toBe(priorHead)

    await recordsGit(ROOT, ['remote', 'set-url', 'origin', ORIGIN])
    const retried = await pushRecords(ROOT)

    expect(retried.ok).toBe(true)
    if (!retried.ok) return
    expect(retried.changed).toBe(1)
    expect(await trackedOnOrigin(ROOT)).toContain('tasks/later.md')
  })

  it('should commit nothing on a second push that changed no record', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(0)
    expect(outcome.pushed).toBe(true)

    const log = await recordsGit(ROOT, ['log', '--oneline'])
    expect(log.split('\n')).toHaveLength(1)
  })

  it('should carry a record deleted since the last push', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    rmSync(join(ROOT, '.claude', 'tasks', 'entry.md'))

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(1)

    const tracked = await trackedOnOrigin(ROOT)
    expect(tracked).not.toContain('tasks/entry.md')
  })

  // Every worker runs inside the work tree, so its staging must match the root's.
  it('should stage the same folders when run from inside the work tree', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcome = await fromInsideWorkTree(ROOT, () => pushRecords(ROOT))

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.changed).toBe(BACKED_FOLDERS.length)
    expect(outcome.pushed).toBe(true)
    expect((await trackedOnOrigin(ROOT)).split('\n').sort()).toEqual(
      BACKED_FOLDERS.map((folder) => `${folder}/entry.md`).sort(),
    )
  })

  it('should leave the project working tree untouched', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)

    await pushRecords(ROOT)

    const status = await git(['-C', ROOT, 'status', '--porcelain'])
    expect(status).toContain('.claude/')
    expect(await git(['-C', ROOT, 'log', '--oneline'])).toBe('')
  })
})

describe('pullRecords', () => {
  it('should refuse when the records origin carries no branch yet', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-remote-records')
  })

  it('should refuse rather than discard a local record that never reached the remote', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    writeFileSync(join(ROOT, '.claude', 'tasks', 'unpushed.md'), 'local only\n')

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('local-changes')
    expect(
      readFileSync(join(ROOT, '.claude', 'tasks', 'unpushed.md'), 'utf8'),
    ).toBe('local only\n')
  })

  it('should name the oversized file a push skipped when it refuses', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })
    writeOversized(canonRoot, 'design/shot.png')
    await pushRecords(canonRoot)

    const outcome = await pullRecords(canonRoot)

    expect(outcome).toMatchObject({
      ok: false,
      reason: 'local-changes',
      message: expect.stringContaining('design/shot.png'),
    })
    expect(existsSync(join(canonRoot, '.canon', 'design', 'shot.png'))).toBe(
      true,
    )
  })

  it('should clear on a machine behind its remote once the named oversized file moves', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })
    await pushRecords(canonRoot)
    writeCanonRecord(canonRoot, 'tasks/second.md', '# second\n')
    await pushRecords(canonRoot)
    await canonRecordsGit(canonRoot, ['reset', '--hard', '--quiet', 'HEAD~1'])
    writeOversized(canonRoot, 'design/shot.png')

    const refused = await pullRecords(canonRoot)
    rmSync(join(canonRoot, '.canon', 'design', 'shot.png'))
    const cleared = await pullRecords(canonRoot)

    expect(refused).toMatchObject({
      reason: 'local-changes',
      message: expect.stringContaining('design/shot.png'),
    })
    expect(cleared.ok).toBe(true)
    expect(existsSync(join(canonRoot, '.canon', 'tasks', 'second.md'))).toBe(
      true,
    )
  })

  it('should name no file when a refused pull holds nothing oversized', async () => {
    const canonRoot = await makeCanonProject({ 'tasks/entry.md': '# tasks\n' })
    await pushRecords(canonRoot)
    writeCanonRecord(canonRoot, 'tasks/local.md', 'local\n')

    const outcome = await pullRecords(canonRoot)

    expect(outcome).toMatchObject({
      reason: 'local-changes',
      message: expect.not.stringContaining('tasks/local.md'),
    })
  })

  it('should not read a skipped video file as a local change', async () => {
    const canonRoot = await makeCanonProject({
      'video/demo/plan.json': '{}\n',
    })
    await pushRecords(canonRoot)
    writeCanonRecord(canonRoot, 'video/demo/takes/01/take.webm', 'webm\n')

    const outcome = await pullRecords(canonRoot)

    expect(outcome.ok).toBe(true)
  })

  it('should refuse when a local commit has not reached the records origin', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    writeFileSync(join(ROOT, '.claude', 'plans', 'later.md'), 'later\n')
    await recordsGit(ROOT, [
      '--work-tree',
      join(ROOT, '.claude'),
      'add',
      '-A',
      '-f',
      '--',
      'plans',
    ])
    await recordsGit(ROOT, [
      '--work-tree',
      join(ROOT, '.claude'),
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--quiet',
      '-m',
      'local',
    ])

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('local-ahead')
  })

  it('should refuse when a backed folder was deleted in full without being pushed', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    rmSync(join(ROOT, '.claude', 'intake'), { recursive: true, force: true })

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('local-changes')
  })

  it('should refuse when a record was deleted locally without being pushed', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    rmSync(join(ROOT, '.claude', 'tasks', 'entry.md'))

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('local-changes')
  })

  // `git status` passes a pathspec matching nothing, so the gate would read clean here.
  it('should still refuse an unpushed record when run from inside the work tree', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)
    const unpushed = join(ROOT, '.claude', 'tasks', 'unpushed.md')
    writeFileSync(unpushed, 'local only\n')

    const outcome = await fromInsideWorkTree(ROOT, () => pullRecords(ROOT))

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('local-changes')
    expect(readFileSync(unpushed, 'utf8')).toBe('local only\n')
  })

  it('should write the records the remote carries onto a machine holding none', async () => {
    // Both clones share one branch only through a shared project origin.
    await git([
      '-C',
      ROOT,
      'remote',
      'add',
      'origin',
      'https://example.test/owner/repo.git',
    ])
    await makeRecordsRepo(ROOT, ORIGIN)
    await pushRecords(ROOT)

    const fresh = mkdtempSync(join(tmpdir(), 'canon-backup-fresh-'))
    mkdirSync(join(fresh, '.claude', 'hooks'), { recursive: true })
    await git(['init', '--quiet', fresh])
    await git([
      '-C',
      fresh,
      'remote',
      'add',
      'origin',
      'https://example.test/owner/repo.git',
    ])
    mkdirSync(join(fresh, '.canon'), { recursive: true })
    await canonRecordsGit(fresh, ['init'])
    await canonRecordsGit(fresh, ['remote', 'add', 'origin', ORIGIN])

    const outcome = await pullRecords(fresh)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.files).toBe(BACKED_FOLDERS.length)
    expect(
      readFileSync(join(fresh, '.canon', 'tasks', 'entry.md'), 'utf8'),
    ).toBe('# tasks\n')
    expect(existsSync(join(fresh, '.claude', 'tasks'))).toBe(false)

    rmSync(fresh, { recursive: true, force: true })
  })

  it('should refuse when no records history exists', async () => {
    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-repository')
  })

  it('should name the new root in the setup commands on a fresh clone', async () => {
    const fresh = mkdtempSync(join(tmpdir(), 'canon-backup-fresh-'))
    mkdirSync(join(fresh, '.claude', 'hooks'), { recursive: true })
    await git(['init', '--quiet', fresh])

    const outcome = await pullRecords(fresh)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-repository')
    expect(outcome.message).toContain(join('.canon', '.records.git'))
    expect(outcome.message).not.toContain(join('.claude', '.records.git'))

    rmSync(fresh, { recursive: true, force: true })
  })
})

describe('a tree whose records sit under both roots', () => {
  /** Moves every backed folder but one, which is what a failed move leaves. */
  function halfMigrate(root: string, leaveBehind: string): void {
    for (const folder of BACKED_FOLDERS) {
      if (folder === leaveBehind) continue
      mkdirSync(join(root, '.canon'), { recursive: true })
      renameSync(join(root, '.claude', folder), join(root, '.canon', folder))
    }
  }

  it('should refuse a push rather than stage the stranded folder as deleted', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    halfMigrate(ROOT, 'tasks')

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('split-roots')
    expect(outcome.message).toContain(join('.claude', 'tasks'))
  })

  it('should refuse a push over a stranded memory folder the index may still track', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    halfMigrate(ROOT, '')
    mkdirSync(join(ROOT, '.claude', 'memory'), { recursive: true })
    writeFileSync(join(ROOT, '.claude', 'memory', 'entry.md'), '# memory\n')

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('split-roots')
    expect(outcome.message).toContain(join('.claude', 'memory'))
  })

  it('should refuse a pull on the same reading', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    halfMigrate(ROOT, 'plans')

    const outcome = await pullRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('split-roots')
  })

  it('should refuse ahead of the remote gates, which a half-moved tree fails later', async () => {
    halfMigrate(ROOT, 'tasks')

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('split-roots')
  })

  it('should name every stranded folder rather than the first', async () => {
    mkdirSync(join(ROOT, '.canon', 'plans'), { recursive: true })

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    for (const folder of BACKED_FOLDERS) {
      expect(outcome.message).toContain(join('.claude', folder))
    }
  })

  it('should let a fully moved tree through to the ordinary gates', async () => {
    halfMigrate(ROOT, '')

    const outcome = await pushRecords(ROOT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('no-repository')
  })
})

describe('the push lock', () => {
  const LOCK = join(RECORDS_GIT_DIR, 'canon-push.lock')
  const SHORT_WAIT = { waitMs: 200, staleMs: 60_000 }

  it('should refuse busy and push nothing while another push holds the lock', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    writeFileSync(join(ROOT, LOCK), '')

    const outcome = await pushRecords(ROOT, SHORT_WAIT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('busy')
    expect(await git(['-C', ORIGIN, 'branch', '--list'])).toBe('')
    expect(existsSync(join(ROOT, LOCK))).toBe(true)
  })

  it('should clear a lock older than the stale age and push', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    writeFileSync(join(ROOT, LOCK), '')
    const past = new Date(Date.now() - 120_000)
    utimesSync(join(ROOT, LOCK), past, past)

    const outcome = await pushRecords(ROOT, SHORT_WAIT)

    expect(outcome.ok).toBe(true)
    expect(existsSync(join(ROOT, LOCK))).toBe(false)
  })

  it('should serialize two pushes started together so both succeed', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)

    const outcomes = await Promise.all([pushRecords(ROOT), pushRecords(ROOT)])

    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, true])
    expect(await recordsGit(ROOT, ['status', '--porcelain'])).toBe('')
  })

  it('should release the lock when the push refuses an unsafe payload', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    writeFileSync(
      join(ROOT, '.claude', 'plans', '.env'),
      `TOKEN=ghp_${'a'.repeat(36)}\n`,
    )

    const outcome = await pushRecords(ROOT, SHORT_WAIT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('unsafe-payload')
    expect(existsSync(join(ROOT, LOCK))).toBe(false)
  })

  it('should release the lock when the push itself fails', async () => {
    await makeRecordsRepo(ROOT, join(ORIGIN, 'missing'))

    const outcome = await pushRecords(ROOT, SHORT_WAIT)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('git-failed')
    expect(existsSync(join(ROOT, LOCK))).toBe(false)
  })
})

describe('the refusal age', () => {
  const MARKER = join(RECORDS_GIT_DIR, REFUSAL_MARKER)
  const FIRST = new Date('2026-12-01T09:00:00.000Z')
  const at = (ms: number) => () => new Date(FIRST.getTime() + ms)

  function plantCredential(root: string): void {
    writeFileSync(
      join(root, '.claude', 'plans', '.env'),
      `TOKEN=ghp_${'a'.repeat(36)}\n`,
    )
  }

  it('should keep the first refusal time across a second refusal', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    plantCredential(ROOT)

    const first = await pushRecords(ROOT, undefined, at(0))
    const second = await pushRecords(ROOT, undefined, at(OVERDUE_MS))

    expect(first).toMatchObject({
      ok: false,
      refusedSince: FIRST.toISOString(),
      overdue: false,
    })
    expect(second).toMatchObject({
      ok: false,
      reason: 'unsafe-payload',
      refusedSince: FIRST.toISOString(),
      overdue: true,
    })
  })

  it('should clear the age on a push that lands', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    plantCredential(ROOT)
    await pushRecords(ROOT, undefined, at(0))
    rmSync(join(ROOT, '.claude', 'plans', '.env'))

    const landed = await pushRecords(ROOT, undefined, at(OVERDUE_MS))
    plantCredential(ROOT)
    const refused = await pushRecords(ROOT, undefined, at(2 * OVERDUE_MS))

    expect(landed.ok).toBe(true)
    expect(refused).toMatchObject({
      refusedSince: at(2 * OVERDUE_MS)().toISOString(),
      overdue: false,
    })
  })

  it('should write no marker on a busy refusal', async () => {
    await makeRecordsRepo(ROOT, ORIGIN)
    writeFileSync(join(ROOT, RECORDS_GIT_DIR, 'canon-push.lock'), '')

    const outcome = await pushRecords(ROOT, { waitMs: 200, staleMs: 60_000 })

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' })
    expect(outcome).not.toHaveProperty('refusedSince')
    expect(existsSync(join(ROOT, MARKER))).toBe(false)
  })

  it('should carry no age on a project with no records history', async () => {
    const outcome = await pushRecords(ROOT)

    expect(outcome).toMatchObject({ ok: false, reason: 'no-repository' })
    expect(outcome).not.toHaveProperty('refusedSince')
  })
})
