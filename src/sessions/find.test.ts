import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import { findSession, type FindOptions } from '@/sessions/find'
import {
  repositoryOf,
  type ResolvedSession,
  type SessionReport,
} from '@/sessions/resolve'
import { encodeProjectPath } from '@/sessions/transcript'

let DIR: string
let PROJECTS: string
let REPO: string
let REPOSITORY: string

const NOBODY: SessionReport = {
  kind: 'resolved',
  dir: '/registry',
  confidence: 'confirmed',
  foreignDead: 0,
  sessions: [],
}

async function initRepo(path: string): Promise<void> {
  mkdirSync(path, { recursive: true })
  await $`git -C ${path} init -q -b main`.env(gitEnv()).quiet()
}

beforeEach(async () => {
  DIR = realpathSync(mkdtempSync(join(tmpdir(), 'canon-find-')))
  PROJECTS = join(DIR, 'projects')
  REPO = join(DIR, 'repo')
  mkdirSync(PROJECTS)
  await initRepo(REPO)
  REPOSITORY = (await repositoryOf(REPO)) ?? ''
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

/** A stamp on one fixed day, so a case states order by minute alone. */
function at(minute: number): string {
  return `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`
}

function title(name: string): object {
  return { type: 'custom-title', customTitle: name }
}

function prompt(text: string, minute: number, extra: object = {}): object {
  return {
    type: 'user',
    origin: { kind: 'human' },
    message: { role: 'user', content: text },
    timestamp: at(minute),
    ...extra,
  }
}

interface LogOptions {
  readonly cwd?: string
  readonly entrypoint?: string
}

function seed(
  id: string,
  entries: readonly object[],
  { cwd = REPO, entrypoint = 'cli' }: LogOptions = {},
): string {
  const folder = join(PROJECTS, encodeProjectPath(cwd))
  mkdirSync(folder, { recursive: true })
  const path = join(folder, `${id}.jsonl`)
  const lines = entries.map((entry) =>
    JSON.stringify({ cwd, entrypoint, ...entry }),
  )
  writeFileSync(path, `${lines.join('\n')}\n`)
  return path
}

function find(query: string, options: Partial<FindOptions> = {}) {
  return findSession(query, {
    projects: PROJECTS,
    repository: REPOSITORY,
    roots: [REPO],
    roster: NOBODY,
    ownId: null,
    ...options,
  })
}

function running(sessionId: string, name: string): SessionReport {
  const session = { sessionId, name } as ResolvedSession
  return { ...NOBODY, sessions: [session] } as SessionReport
}

describe('findSession by name', () => {
  it('should return an ended session with what the log says of it', async () => {
    const transcript = seed('a1', [
      prompt('Build the parser row', 1),
      title('parser'),
      prompt('ship it', 2),
    ])

    expect(await find('parser')).toEqual({
      state: 'found',
      transcript,
      session: {
        sessionId: 'a1',
        name: 'parser',
        app: 'terminal',
        live: false,
        self: false,
        lastAt: at(2),
        firstWords: 'Build the parser row',
      },
    })
  })

  it('should say a running one is live', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])

    expect(
      await find('parser', { roster: running('a1', 'parser') }),
    ).toMatchObject({ state: 'found', session: { live: true } })
  })

  it('should ignore case and the space around a name', async () => {
    seed('a1', [prompt('Go', 1), title('Parser Row')])

    expect(await find(' parser row ')).toMatchObject({ state: 'found' })
  })

  it('should take the last of several names', async () => {
    seed('a1', [title('first'), prompt('Go', 1), title('second')])

    expect(await find('second')).toMatchObject({ state: 'found' })
    expect(await find('first')).toMatchObject({ state: 'none' })
  })

  it('should take the name a running session holds now', async () => {
    seed('a1', [prompt('Go', 1), title('before')])

    expect(
      await find('after', { roster: running('a1', 'after') }),
    ).toMatchObject({ state: 'found', session: { name: 'after' } })
  })

  it('should find a name written further back than the usual read', async () => {
    seed('a1', [
      title('buried'),
      prompt('Go', 1),
      prompt('x'.repeat(1_100_000), 2),
    ])

    expect(await find('buried')).toMatchObject({ state: 'found' })
  })

  it('should take a generated title where nobody named the session', async () => {
    seed('a1', [prompt('Go', 1), { type: 'ai-title', aiTitle: 'Parser work' }])

    expect(await find('Parser work')).toMatchObject({ state: 'found' })
  })

  it('should find one launched in a worktree that is gone', async () => {
    seed('a1', [prompt('Go', 1), title('parser')], {
      cwd: join(REPO, '.claude', 'worktrees', 'parser'),
    })

    expect(await find('parser')).toMatchObject({ state: 'found' })
  })

  it('should find one launched in a linked worktree elsewhere', async () => {
    const linked = join(DIR, 'linked')
    await $`git -C ${REPO} -c user.email=t@e -c user.name=t commit -q --allow-empty -m init`
      .env(gitEnv())
      .quiet()
    await $`git -C ${REPO} worktree add -q ${linked}`.env(gitEnv()).quiet()
    seed('a1', [prompt('Go', 1), title('parser')], { cwd: linked })

    expect(await find('parser', { roots: [REPO, linked] })).toMatchObject({
      state: 'found',
    })
  })

  it('should mark the session that is asking', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])

    expect(await find('parser', { ownId: 'a1' })).toMatchObject({
      session: { self: true },
    })
  })
})

describe('findSession with no single match', () => {
  it('should list the newest five and no more when nothing matches', async () => {
    seed('a1', [prompt('one', 1), title('s1')])
    seed('a2', [prompt('two', 2), title('s2')])
    seed('a3', [prompt('three', 3), title('s3')])
    seed('a4', [prompt('four', 4), title('s4')])
    seed('a5', [prompt('five', 5), title('s5')])
    seed('a6', [prompt('six', 6), title('s6')])

    const outcome = await find('nothing')

    expect(outcome.state).toBe('none')
    expect(
      'sessions' in outcome && outcome.sessions.map((row) => row.sessionId),
    ).toEqual(['a6', 'a5', 'a4', 'a3', 'a2'])
  })

  it('should list an unnamed desktop session by its first words', async () => {
    seed('a1', [prompt('Why is the\n  build slow?', 1)], {
      entrypoint: 'claude-desktop',
    })

    expect(await find('nothing')).toMatchObject({
      state: 'none',
      sessions: [
        { name: null, app: 'desktop', firstWords: 'Why is the build slow?' },
      ],
    })
  })

  it('should list every match with its date and pick none', async () => {
    seed('a1', [prompt('one', 1), title('parser')])
    seed('a2', [prompt('two', 2), title('parser')])
    seed('a3', [prompt('three', 3), title('other')])

    expect(await find('parser')).toMatchObject({
      state: 'several',
      sessions: [
        { sessionId: 'a2', lastAt: at(2) },
        { sessionId: 'a1', lastAt: at(1) },
      ],
    })
  })
})

describe('findSession across projects', () => {
  it('should never return or list a session from another project', async () => {
    const other = join(DIR, 'repo-other')
    await initRepo(other)
    seed('b1', [prompt('Go', 1), title('parser')], { cwd: other })

    expect(await find('parser')).toEqual({ state: 'none', sessions: [] })
  })

  it('should never return one from a repository nested in this one', async () => {
    const nested = join(REPO, 'vendor')
    await initRepo(nested)
    seed('b1', [prompt('Go', 1), title('parser')], { cwd: nested })

    expect(await find('parser')).toEqual({ state: 'none', sessions: [] })
  })

  it('should say so when an id belongs to another project', async () => {
    const other = join(DIR, 'elsewhere')
    await initRepo(other)
    seed('b1', [prompt('Go', 1)], { cwd: other })

    expect(await find('b1')).toEqual({ state: 'elsewhere' })
  })
})

describe('findSession by id', () => {
  it('should return the session carrying it', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])

    expect(await find('a1')).toMatchObject({
      state: 'found',
      session: { sessionId: 'a1', name: 'parser' },
    })
  })
})

describe('findSession on a roster that cannot say', () => {
  it('should leave live unknown when no roster exists', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])

    expect(
      await find('parser', { roster: { kind: 'absent', dir: '/none' } }),
    ).toMatchObject({ session: { live: null } })
  })

  it.each([
    ['unplaced', { unplaced: [{ pid: 4, sessionId: null }] }],
    ['unnamed', { sessions: [{ sessionId: null, name: 'other' }] }],
  ])(
    'should leave live unknown beside an %s record of something running',
    async (_name, extra) => {
      seed('a1', [prompt('Go', 1), title('parser')])

      expect(
        await find('parser', {
          roster: { ...NOBODY, ...extra } as SessionReport,
        }),
      ).toMatchObject({ session: { live: null } })
    },
  )

  it('should read ended beside a broken record of another session', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])
    const unplaced = [{ pid: 4, sessionId: 'b2' }]

    expect(
      await find('parser', { roster: { ...NOBODY, unplaced } }),
    ).toMatchObject({ session: { live: false } })
  })

  it('should leave live unknown for a record it could not check', async () => {
    seed('a1', [prompt('Go', 1), title('parser')])
    const foreign = [
      {
        sessionId: 'a1',
        pid: 4,
        cwd: REPO,
        path: '/r/4.json',
        startedAt: null,
      },
    ]

    expect(
      await find('parser', { roster: { ...NOBODY, foreign } as SessionReport }),
    ).toMatchObject({ session: { live: null } })
  })
})
