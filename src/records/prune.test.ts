import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { freedBytes, type PruneReport, pruneScratch } from '@/records/prune'

let ROOT: string

/** Pinned so an age comparison reads against a fixture timestamp rather than the clock. */
const NOW = Date.parse('2026-09-15T12:00:00')
const DAY_MS = 24 * 60 * 60 * 1000
const OLDER_THAN = 14

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-prune-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function writeAt(scratchRel: string, relative: string, daysAgo: number): void {
  const path = join(ROOT, scratchRel, relative)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, 'x')
  const stamp = new Date(NOW - daysAgo * DAY_MS)
  utimesSync(path, stamp, stamp)
}

function makeEmptyDir(scratchRel: string, relative: string): void {
  mkdirSync(join(ROOT, scratchRel, relative), { recursive: true })
}

async function read(
  write = false,
  named: readonly string[] = [],
): Promise<PruneReport> {
  const outcome = await pruneScratch(ROOT, OLDER_THAN, write, named, NOW)
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}`)
  return outcome
}

function paths(report: PruneReport): string[] {
  return report.candidates.map((unit) => unit.path)
}

describe('pruneScratch at a .canon root', () => {
  beforeEach(() => {
    mkdirSync(join(ROOT, '.canon'), { recursive: true })
  })

  it('should offer a slug whose newest file is past the threshold', async () => {
    writeAt('.canon/tmp', 'old-spike/note.md', 20)

    const report = await read()

    expect(paths(report)).toContain('.canon/tmp/old-spike')
  })

  it('should keep a slug whose newest file is inside the threshold', async () => {
    writeAt('.canon/tmp', 'fresh-spike/note.md', 2)

    const report = await read()

    expect(paths(report)).not.toContain('.canon/tmp/fresh-spike')
    expect(report.kept.map((unit) => unit.path)).toContain(
      '.canon/tmp/fresh-spike',
    )
  })

  it('should offer an empty folder regardless of age', async () => {
    makeEmptyDir('.canon/tmp', 'empty-slug')

    const report = await read()

    expect(paths(report)).toContain('.canon/tmp/empty-slug')
  })

  it('should offer an old clone whose only fresh file a background fetch wrote', async () => {
    writeAt('.canon/tmp', 'old-clone/src/main.ts', 40)
    writeAt('.canon/tmp', 'old-clone/.git/config', 40)
    writeAt('.canon/tmp', 'old-clone/.git/FETCH_HEAD', 0)

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({
        path: '.canon/tmp/old-clone',
        files: 3,
        bytes: 3,
        newest: '2026-08-06',
      }),
    ])
  })

  it('should keep a folder holding only .git/ while a file in it is fresh', async () => {
    writeAt('.canon/tmp', 'bare-clone/.git/config', 40)
    writeAt('.canon/tmp', 'bare-clone/.git/FETCH_HEAD', 2)

    const report = await read()

    expect(report.kept).toEqual([
      expect.objectContaining({ path: '.canon/tmp/bare-clone', files: 2 }),
    ])
    expect(paths(report)).toEqual([])
  })

  it('should offer a folder holding only .git/ once every file in it is old', async () => {
    writeAt('.canon/tmp', 'bare-clone/.git/config', 40)

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ path: '.canon/tmp/bare-clone', files: 1 }),
    ])
  })

  it('should never offer tmp/handoff/ or tmp/pr/poll/, whatever their age', async () => {
    writeAt('.canon/tmp', 'handoff/some-routing/note.md', 90)
    writeAt('.canon/tmp', 'pr/poll/baseline.json', 90)

    const report = await read()

    expect(
      paths(report).some((path) => path.startsWith('.canon/tmp/handoff')),
    ).toBe(false)
    expect(
      paths(report).some((path) => path.startsWith('.canon/tmp/pr/poll')),
    ).toBe(false)
    const skippedPaths = report.skipped.map((entry) => entry.path)
    expect(skippedPaths).toContain('.canon/tmp/handoff')
    expect(skippedPaths).toContain('.canon/tmp/pr/poll')
  })

  it('should skip a scratch-root name a different migration moves out, such as memory-archive', async () => {
    writeAt('.canon/tmp', 'memory-archive/2026-08-01-retired.md', 90)

    const report = await read()

    expect(paths(report)).not.toContain('.canon/tmp/memory-archive')
    const skipped = report.skipped.find(
      (entry) => entry.path === '.canon/tmp/memory-archive',
    )
    expect(skipped?.reason).toContain('canon migrate record-layout')
  })

  it('should skip the pre-split handoff and poll names at the scratch root instead of offering them as slugs', async () => {
    writeAt('.canon/tmp', 'memory-routing/note.md', 90)
    writeAt('.canon/tmp', 'teach-promotion/note.md', 90)
    writeAt('.canon/tmp', 'ui-checklist/note.md', 90)
    writeAt('.canon/tmp', 'pr-poll/baseline.json', 90)

    const report = await read()

    for (const legacy of [
      'memory-routing',
      'teach-promotion',
      'ui-checklist',
      'pr-poll',
    ]) {
      expect(paths(report)).not.toContain(`.canon/tmp/${legacy}`)
      const skipped = report.skipped.find(
        (entry) => entry.path === `.canon/tmp/${legacy}`,
      )
      expect(skipped).toBeDefined()
    }
  })

  it('should offer a loose file at the top of tmp/ as an entry of its own', async () => {
    writeAt('.canon/tmp', 'pr2526.diff', 30)
    writeAt('.canon/tmp', 'fresh.diff', 1)

    const report = await read()

    expect(paths(report)).toEqual(['.canon/tmp/pr2526.diff'])
    expect(report.kept.map((unit) => unit.path)).toEqual([
      '.canon/tmp/fresh.diff',
    ])
  })

  it('should group every review file of one pull request into one entry', async () => {
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review/event-4038-28c2fed.json', 30)
    writeAt('.canon/tmp', 'pr/review/4038.diff', 30)
    writeAt('.canon/tmp', 'pr/review/4038/shot.png', 30)
    writeAt('.canon/tmp', 'pr/review/evidence/4038/reel.webm', 30)
    writeAt('.canon/tmp', 'pr/review/body-4039-1111111.md', 1)

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ path: '.canon/tmp/pr/review/4038', files: 5 }),
    ])
  })

  it('should keep every review file of a pull request while one of them is fresh', async () => {
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review/evidence/4038/reel.webm', 1)

    const report = await read(true)

    expect(report.deleted).toEqual([])
    expect(report.kept).toEqual([
      expect.objectContaining({ path: '.canon/tmp/pr/review/4038', files: 2 }),
    ])
  })

  it('should age the review-ui folder by pull request apart from review', async () => {
    writeAt('.canon/tmp', 'pr/review-ui/3987/frame.png', 30)
    writeAt('.canon/tmp', 'pr/review-ui/body-3987-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review-ui/3997/frame.png', 1)
    writeAt('.canon/tmp', 'pr/review/body-3987-28c2fed.md', 1)

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({
        path: '.canon/tmp/pr/review-ui/3987',
        files: 2,
      }),
    ])
  })

  it('should make a review file with no pull request number an entry of its own', async () => {
    writeAt('.canon/tmp', 'pr/review/ci-28c2fed.log', 30)
    writeAt('.canon/tmp', 'pr/review/head-read/notes.md', 30)
    writeAt('.canon/tmp', 'pr/review/sessions.json', 1)

    const report = await read()

    expect(paths(report).sort()).toEqual([
      '.canon/tmp/pr/review/ci-28c2fed.log',
      '.canon/tmp/pr/review/head-read',
    ])
  })

  it('should delete every file and folder of a pull request entry on --write', async () => {
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review/4038/shot.png', 30)
    writeAt('.canon/tmp', 'pr/review/evidence/4038/reel.webm', 30)
    writeAt('.canon/tmp', 'pr/review/body-4039-1111111.md', 1)

    const report = await read(true)

    expect(report.deleted).toEqual(['.canon/tmp/pr/review/4038'])
    expect(readdirSync(join(ROOT, '.canon/tmp/pr/review')).sort()).toEqual([
      'body-4039-1111111.md',
      'evidence',
    ])
    expect(readdirSync(join(ROOT, '.canon/tmp/pr/review/evidence'))).toEqual([])
  })

  it('should prune a hook marker file individually', async () => {
    writeAt('.canon/tmp', 'hooks/scratch-guard/session-abc123', 30)
    writeAt('.canon/tmp', 'hooks/scratch-guard/session-fresh', 1)

    const report = await read()

    expect(paths(report)).toContain(
      '.canon/tmp/hooks/scratch-guard/session-abc123',
    )
    expect(paths(report)).not.toContain(
      '.canon/tmp/hooks/scratch-guard/session-fresh',
    )
  })

  it('should offer a folder one level inside runs/ as a whole unit', async () => {
    writeAt('.canon/tmp', 'runs/eval/2026-08-01/ledger.md', 40)

    const report = await read()

    expect(paths(report)).toContain('.canon/tmp/runs/eval')
  })

  it('should delete with --write exactly what the dry run listed', async () => {
    writeAt('.canon/tmp', 'old-spike/note.md', 20)
    writeAt('.canon/tmp', 'fresh-spike/note.md', 2)

    const dry = await read(false)
    expect(paths(dry)).toEqual(['.canon/tmp/old-spike'])
    expect(existsSync(join(ROOT, '.canon/tmp/old-spike'))).toBe(true)

    const written = await read(true)

    expect(written.deleted).toEqual(['.canon/tmp/old-spike'])
    expect(existsSync(join(ROOT, '.canon/tmp/old-spike'))).toBe(false)
    expect(existsSync(join(ROOT, '.canon/tmp/fresh-spike'))).toBe(true)
  })
})

describe('pruneScratch on an entry a record points at', () => {
  function record(path: string, body: string): void {
    mkdirSync(join(ROOT, path, '..'), { recursive: true })
    writeFileSync(join(ROOT, path), body)
  }

  it('should list an old entry apart when a record names a file inside it', async () => {
    writeAt('.canon/tmp', 'spike/shots/a.png', 30)
    writeAt('.canon/tmp', 'other/a.png', 30)
    record('.canon/tasks/v1.md', 'See `.canon/tmp/spike/shots/a.png`.')
    record('.canon/groundwork/01-a/README.md', 'From `.canon/tmp/spike/`.')

    const report = await read()

    expect(paths(report)).toEqual(['.canon/tmp/other'])
    expect(report.cited).toEqual([
      {
        path: '.canon/tmp/spike',
        files: 1,
        bytes: 1,
        freed: 1,
        newest: '2026-08-16',
        citedBy: ['.canon/groundwork/01-a/README.md', '.canon/tasks/v1.md'],
      },
    ])
  })

  it('should keep a named entry on a bare --write', async () => {
    writeAt('.canon/tmp', 'spike/a.png', 30)
    writeAt('.canon/tmp', 'other/a.png', 30)
    record('.canon/tasks/v1.md', 'See `.canon/tmp/spike/a.png`.')

    const report = await read(true)

    expect(report.deleted).toEqual(['.canon/tmp/other'])
    expect(existsSync(join(ROOT, '.canon/tmp/spike/a.png'))).toBe(true)
  })

  it('should hold a pull request entry when a record names one of its files', async () => {
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review/evidence/4038/reel.webm', 30)
    record(
      '.canon/tasks/v1.md',
      '`.canon/tmp/pr/review/evidence/4038/reel.webm`',
    )

    const report = await read()

    expect(paths(report)).toEqual([])
    expect(report.cited.map((unit) => unit.path)).toEqual([
      '.canon/tmp/pr/review/4038',
    ])
  })

  it('should hold nothing for a record naming only a parent folder', async () => {
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'app-drive/a/log.md', 30)
    record(
      '.canon/tasks/v1.md',
      '`.canon/tmp/pr/`, `.canon/tmp/app-drive/<slug>/`',
    )

    const report = await read()

    expect(report.cited).toEqual([])
    expect(paths(report).sort()).toEqual([
      '.canon/tmp/app-drive',
      '.canon/tmp/pr/review/4038',
    ])
  })

  it('should leave a fresh entry a record names in kept', async () => {
    writeAt('.canon/tmp', 'spike/a.png', 1)
    record('.canon/tasks/v1.md', '`.canon/tmp/spike/a.png`')

    const report = await read()

    expect(report.cited).toEqual([])
    expect(report.kept.map((unit) => unit.path)).toEqual(['.canon/tmp/spike'])
  })
})

describe('pruneScratch on what a removal frees', () => {
  function linkAt(from: string, to: string): void {
    const path = join(ROOT, to)
    mkdirSync(join(path, '..'), { recursive: true })
    linkSync(join(ROOT, from), path)
  }

  it('should free the full size of an entry whose files have no other link', async () => {
    writeAt('.canon/tmp', 'spike/a.md', 30)
    writeAt('.canon/tmp', 'spike/b.md', 30)

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ bytes: 2, freed: 2 }),
    ])
  })

  it('should free nothing for a file linked from outside the entry', async () => {
    writeAt('.canon/tmp', 'spike/linked.js', 30)
    writeAt('.canon/tmp', 'spike/own.md', 30)
    linkAt('.canon/tmp/spike/linked.js', 'cache/linked.js')

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ bytes: 2, freed: 1 }),
    ])
  })

  it('should free a file once when both its links sit in the entry', async () => {
    writeAt('.canon/tmp', 'spike/a/linked.js', 30)
    linkAt('.canon/tmp/spike/a/linked.js', '.canon/tmp/spike/b/linked.js')

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ files: 2, bytes: 2, freed: 1 }),
    ])
  })

  it('should count a link under .git/ with the one beside it', async () => {
    writeAt('.canon/tmp', 'clone/copy.pack', 30)
    linkAt('.canon/tmp/clone/copy.pack', '.canon/tmp/clone/.git/a.pack')

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ files: 2, bytes: 2, freed: 1 }),
    ])
  })

  it('should join the links of a pull request entry across its files and folders', async () => {
    writeAt('.canon/tmp', 'pr/review/4038/shot.png', 30)
    linkAt(
      '.canon/tmp/pr/review/4038/shot.png',
      '.canon/tmp/pr/review/evidence/4038/shot.png',
    )
    linkAt(
      '.canon/tmp/pr/review/4038/shot.png',
      '.canon/tmp/pr/review/shot-4038.png',
    )

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ files: 3, bytes: 3, freed: 1 }),
    ])
  })

  it('should free nothing for a loose file linked from elsewhere', async () => {
    writeAt('.canon/tmp', 'pr2526.diff', 30)
    linkAt('.canon/tmp/pr2526.diff', 'cache/pr2526.diff')

    const report = await read()

    expect(report.candidates).toEqual([
      expect.objectContaining({ bytes: 1, freed: 0 }),
    ])
  })

  it('should keep one inode number on two disks apart', () => {
    const linked = [
      { dev: 1, ino: 9, bytes: 5, links: 2 },
      { dev: 2, ino: 9, bytes: 5, links: 2 },
    ]

    expect(freedBytes(13, linked)).toBe(3)
  })
})

describe('pruneScratch narrowed to named entries', () => {
  beforeEach(() => {
    writeAt('.canon/tmp', 'free/a.md', 30)
    writeAt('.canon/tmp', 'other/a.md', 30)
    writeAt('.canon/tmp', 'held/a.md', 30)
    writeAt('.canon/tmp', 'fresh/a.md', 1)
    writeAt('.canon/tmp', 'runs/today/a.md', 1)
    mkdirSync(join(ROOT, '.canon/tasks'), { recursive: true })
    writeFileSync(join(ROOT, '.canon/tasks/v1.md'), '`.canon/tmp/held/a.md`')
  })

  it('should report only the entries named', async () => {
    const report = await read(false, ['.canon/tmp/free', '.canon/tmp/held/'])

    expect(paths(report)).toEqual(['.canon/tmp/free'])
    expect(report.cited.map((unit) => unit.path)).toEqual(['.canon/tmp/held'])
    expect(report.kept).toEqual([])
    expect(report.deleted).toEqual([])
  })

  it('should delete a named entry a record points at and nothing else', async () => {
    const report = await read(true, ['.canon/tmp/held'])

    expect(report.deleted).toEqual(['.canon/tmp/held'])
    expect(readdirSync(join(ROOT, '.canon/tmp')).sort()).toEqual([
      'free',
      'fresh',
      'other',
      'runs',
    ])
  })

  it('should take an absolute path', async () => {
    const report = await read(false, [join(ROOT, '.canon/tmp/free')])

    expect(paths(report)).toEqual(['.canon/tmp/free'])
  })

  it.each([
    ['an unknown entry', '.canon/tmp/missing'],
    ['a fresh entry', '.canon/tmp/fresh'],
    ['a file inside an entry', '.canon/tmp/other/a.md'],
    ['the scratch folder', '.canon/tmp'],
    ['an empty path', ''],
    ['a folder holding only fresh entries', '.canon/tmp/runs'],
    ['a path climbing out of scratch', '.canon/tmp/../tasks'],
    ['a record folder', '.canon/tasks'],
  ])(
    'should refuse %s beside a good path and delete nothing',
    async (_, path) => {
      const outcome = await pruneScratch(
        ROOT,
        OLDER_THAN,
        true,
        ['.canon/tmp/free', path],
        NOW,
      )

      expect(outcome).toMatchObject({ ok: false, reason: 'no-unit' })
      expect(existsSync(join(ROOT, '.canon/tmp/free/a.md'))).toBe(true)
      expect(existsSync(join(ROOT, '.canon/tmp/other/a.md'))).toBe(true)
      expect(existsSync(join(ROOT, '.canon/tasks/v1.md'))).toBe(true)
    },
  )

  it('should refuse a symlink leaving scratch and a path through it', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'canon-prune-outside-'))
    writeFileSync(join(outside, 'a.md'), 'x')
    const old = new Date(NOW - 30 * DAY_MS)
    utimesSync(join(outside, 'a.md'), old, old)
    symlinkSync(outside, join(ROOT, '.canon/tmp/link'))

    const outcomes = await Promise.all(
      ['.canon/tmp/link', '.canon/tmp/link/a.md'].map((path) =>
        pruneScratch(ROOT, OLDER_THAN, true, [path], NOW),
      ),
    )
    const survived = existsSync(join(outside, 'a.md'))
    rmSync(outside, { recursive: true, force: true })

    expect(outcomes).toEqual([
      expect.objectContaining({ ok: false, reason: 'no-unit' }),
      expect.objectContaining({ ok: false, reason: 'no-unit' }),
    ])
    expect(survived).toBe(true)
  })
})

describe('pruneScratch narrowed to a folder of entries', () => {
  beforeEach(() => {
    writeAt('.canon/tmp', 'hooks/plan-guard/old-one', 30)
    writeAt('.canon/tmp', 'hooks/plan-guard/old-two', 30)
    writeAt('.canon/tmp', 'hooks/plan-guard/live', 1)
    writeAt('.canon/tmp', 'hooks/plan-guard/held', 30)
    writeAt('.canon/tmp', 'hooks-notes/a.md', 30)
    mkdirSync(join(ROOT, '.canon/tasks'), { recursive: true })
    writeFileSync(
      join(ROOT, '.canon/tasks/v1.md'),
      '`.canon/tmp/hooks/plan-guard/held`',
    )
  })

  it('should delete the old entries in the folder no record names', async () => {
    const report = await read(true, ['.canon/tmp/hooks/'])

    expect([...report.deleted].sort()).toEqual([
      '.canon/tmp/hooks/plan-guard/old-one',
      '.canon/tmp/hooks/plan-guard/old-two',
    ])
    expect(report.cited.map((unit) => unit.path)).toEqual([
      '.canon/tmp/hooks/plan-guard/held',
    ])
    expect(
      readdirSync(join(ROOT, '.canon/tmp/hooks/plan-guard')).sort(),
    ).toEqual(['held', 'live'])
    expect(readdirSync(join(ROOT, '.canon/tmp')).sort()).toEqual([
      'hooks',
      'hooks-notes',
    ])
  })

  it('should leave the entries a run never offers', async () => {
    writeAt('.canon/tmp', 'pr/close/old.md', 30)
    writeAt('.canon/tmp', 'pr/review/body-4038-28c2fed.md', 30)
    writeAt('.canon/tmp', 'pr/review/body-4039-1111111.md', 1)
    writeAt('.canon/tmp', 'pr/poll/baseline.json', 90)

    const report = await read(true, ['.canon/tmp/pr'])

    expect([...report.deleted].sort()).toEqual([
      '.canon/tmp/pr/close',
      '.canon/tmp/pr/review/4038',
    ])
    expect(existsSync(join(ROOT, '.canon/tmp/pr/poll/baseline.json'))).toBe(
      true,
    )
    expect(
      existsSync(join(ROOT, '.canon/tmp/pr/review/body-4039-1111111.md')),
    ).toBe(true)
  })

  it('should refuse a folder holding only entries a run never offers', async () => {
    writeAt('.canon/tmp', 'handoff/some-routing/note.md', 90)

    const outcome = await pruneScratch(
      ROOT,
      OLDER_THAN,
      true,
      ['.canon/tmp/handoff'],
      NOW,
    )

    expect(outcome).toMatchObject({ ok: false, reason: 'no-unit' })
  })

  it('should delete an entry a record names when its own path comes too', async () => {
    const report = await read(true, [
      '.canon/tmp/hooks/plan-guard',
      '.canon/tmp/hooks/plan-guard/held',
    ])

    expect(report.deleted).toContain('.canon/tmp/hooks/plan-guard/held')
    expect(readdirSync(join(ROOT, '.canon/tmp/hooks/plan-guard'))).toEqual([
      'live',
    ])
  })
})

describe('pruneScratch at a tree holding only the old scratch folder', () => {
  beforeEach(() => {
    mkdirSync(join(ROOT, '.claude'), { recursive: true })
  })

  it('should report nothing to prune and never list the old folder', async () => {
    writeAt('.claude/.tmp', 'old-spike/note.md', 20)

    const report = await read()

    expect(paths(report)).toEqual([])
    expect(JSON.stringify(report)).not.toContain('.claude/.tmp')
  })
})
