import { describe, expect, it } from 'vitest'
import type { ListedPrompt } from '@/dispatch/prompts'
import type { ResolvedSession } from '@/sessions/resolve'
import {
  initialState,
  pass,
  pullLines,
  queuedWorkers,
  runWatch,
  workersOf,
  type QueuedWorker,
  type Read,
  type WatchReads,
  type Worker,
  type WatchState,
} from '@/sessions/watch'

const buildWorker = (overrides: Partial<Worker> = {}): Worker => ({
  branch: 'feat/thing',
  dwellMs: 1000,
  id: 'id-1',
  name: 'worker-one',
  status: 'busy',
  ...overrides,
})

const ok = <T>(value: T): Read<T> => ({ isOk: true, value })
const failed: Read<never> = { isOk: false }

// Seeds the baseline the way a first pass does, so a case starts from a watch
// that already knows its workers.
const seed = (workers: Worker[], pulls: string[] = []): WatchState =>
  pass(initialState(), ok(pulls), ok(workers)).state

describe('pass', () => {
  it('should print nothing for a worker whose only change is its dwell', () => {
    const state = seed([buildWorker({ dwellMs: 1000 })])

    const next = pass(state, ok([]), ok([buildWorker({ dwellMs: 4000 })]))

    expect(next.lines).toEqual([])
  })

  it('should print a worker whose status changed', () => {
    const state = seed([buildWorker({ status: 'busy' })])

    const next = pass(state, ok([]), ok([buildWorker({ status: 'idle' })]))

    expect(next.lines).toEqual(['WORKER worker-one\tfeat/thing\tidle\t1000'])
  })

  it('should print a worker that leaves the roster', () => {
    const state = seed([buildWorker()])

    const next = pass(state, ok([]), ok([]))

    expect(next.lines).toEqual(['WORKER-GONE worker-one'])
  })

  it('should print nothing on the first pass', () => {
    const next = pass(
      initialState(),
      ok(['PR-OPEN #1 feat/a title']),
      ok([buildWorker()]),
    )

    expect(next.lines).toEqual([])
  })

  it('should print a pull request that opens after the first pass', () => {
    const state = seed([], ['PR-OPEN #1 feat/a title'])

    const next = pass(
      state,
      ok(['PR-OPEN #1 feat/a title', 'PR-OPEN #2 feat/b other']),
      ok([]),
    )

    expect(next.lines).toEqual(['PR-OPEN #2 feat/b other'])
  })

  it('should keep the baseline of a read that failed', () => {
    const state = seed([buildWorker()], ['PR-OPEN #1 feat/a title'])

    const broken = pass(state, failed, failed)
    const recovered = pass(
      broken.state,
      ok(['PR-OPEN #1 feat/a title']),
      ok([buildWorker()]),
    )

    expect(broken.lines).toEqual([
      'watch: the open pull request list failed to load, so none is classified this pass',
      'watch: the session roster failed to load, so no worker is classified this pass',
    ])
    expect(recovered.lines).toEqual([])
  })

  it('should not report a recovered source as wholly new when the other one was seen first', () => {
    const first = pass(initialState(), failed, ok([buildWorker()]))

    const second = pass(
      first.state,
      ok(['PR-OPEN #1 feat/a title']),
      ok([buildWorker()]),
    )

    expect(second.lines).toEqual([])
  })

  describe('stall', () => {
    const waiting = (dwellMs: number): Worker =>
      buildWorker({
        dwellMs,
        name: 'Update session markdown and check runnable commands (3)',
        status: 'waiting',
      })

    it('should print a stall once per stall with the name intact', () => {
      const state = seed([waiting(10_000)])

      const first = pass(state, ok([]), ok([waiting(301_000)]))
      const second = pass(first.state, ok([]), ok([waiting(361_000)]))

      expect(first.lines).toEqual([
        'WORKER-STOPPED Update session markdown and check runnable commands (3) feat/thing 301s',
      ])
      expect(second.lines).toEqual([])
    })

    it('should print a second stall after the worker stops waiting between them', () => {
      const state = seed([waiting(10_000)])
      const stalled = pass(state, ok([]), ok([waiting(301_000)]))
      const resumed = pass(
        stalled.state,
        ok([]),
        ok([buildWorker({ name: waiting(0).name, status: 'busy' })]),
      )

      const again = pass(resumed.state, ok([]), ok([waiting(305_000)]))

      expect(
        again.lines.filter((line) => line.startsWith('WORKER-STOPPED')),
      ).toEqual([
        'WORKER-STOPPED Update session markdown and check runnable commands (3) feat/thing 305s',
      ])
    })

    it('should print an unmeasurable row once', () => {
      const state = seed([waiting(5000)])

      const first = pass(state, ok([]), ok([waiting(-1)]))
      const second = pass(first.state, ok([]), ok([waiting(-1)]))

      expect(first.lines).toEqual([
        'WORKER-UNMEASURABLE Update session markdown and check runnable commands (3) feat/thing',
      ])
      expect(second.lines).toEqual([])
    })
  })

  describe('launch', () => {
    const queued = (overrides: Partial<QueuedWorker> = {}): QueuedWorker => ({
      branch: 'feat/thing',
      label: 'v1.1',
      ...overrides,
    })

    it('should print a queued worker row once a session holds its branch', () => {
      const state = seed([])

      const next = pass(state, ok([]), ok([buildWorker()]), ok([queued()]))

      expect(next.lines).toContain('LAUNCHED v1.1 -> worker-one [id-1]')
    })

    it('should print a launch once while the row stays queued', () => {
      const state = seed([])
      const first = pass(state, ok([]), ok([buildWorker()]), ok([queued()]))

      const second = pass(
        first.state,
        ok([]),
        ok([buildWorker()]),
        ok([queued()]),
      )

      expect(second.lines).toEqual([])
    })

    it('should print nothing for a queued row no session holds', () => {
      const state = seed([buildWorker({ branch: 'feat/other' })])

      const next = pass(
        state,
        ok([]),
        ok([buildWorker({ branch: 'feat/other' })]),
        ok([queued()]),
      )

      expect(next.lines).toEqual([])
    })

    it('should print nothing when the queue is empty', () => {
      const state = seed([buildWorker()])

      const next = pass(state, ok([]), ok([buildWorker()]), ok([]))

      expect(next.lines).toEqual([])
    })

    it('should report a failed queue read and print the launch once it recovers', () => {
      const state = seed([buildWorker()])

      const broken = pass(state, ok([]), ok([buildWorker()]), failed)
      const recovered = pass(
        broken.state,
        ok([]),
        ok([buildWorker()]),
        ok([queued()]),
      )

      expect(broken.lines).toEqual([
        'watch: the dispatch queue failed to load, so no hand launch is matched this pass',
      ])
      expect(recovered.lines).toEqual(['LAUNCHED v1.1 -> worker-one [id-1]'])
    })
  })
})

describe('pullLines', () => {
  it('should print one PR-OPEN line per open pull request in order', () => {
    const lines = pullLines([
      { number: 3, headRef: 'feat/a', title: 'first one' },
      { number: 9, headRef: 'fix/b', title: 'second' },
    ])

    expect(lines).toEqual([
      'PR-OPEN #3 feat/a first one',
      'PR-OPEN #9 fix/b second',
    ])
  })
})

describe('workersOf', () => {
  const REPO = '/r/.git'

  const buildSession = (
    overrides: Partial<ResolvedSession> = {},
  ): ResolvedSession => ({
    name: 'worker-one',
    pid: 10,
    sessionId: 'id-1',
    cwd: '/r/.claude/worktrees/thing',
    kind: 'interactive',
    status: 'busy',
    via: 'pid',
    confidence: 'confirmed',
    startedAt: null,
    statusUpdatedAt: null,
    statusDwellMs: 1000,
    repository: REPO,
    worktree: '/r/.claude/worktrees/thing',
    branch: 'feat/thing',
    unresolved: null,
    ...overrides,
  })

  it('should keep a session holding a feature branch in this repository', () => {
    const workers = workersOf([buildSession()], REPO, 'main')

    expect(workers).toEqual([
      {
        branch: 'feat/thing',
        dwellMs: 1000,
        id: 'id-1',
        name: 'worker-one',
        status: 'busy',
      },
    ])
  })

  it('should leave out a session on the base branch', () => {
    const workers = workersOf([buildSession({ branch: 'main' })], REPO, 'main')

    expect(workers).toEqual([])
  })

  it('should leave out a session in another repository', () => {
    const workers = workersOf(
      [buildSession({ repository: '/other/.git' })],
      REPO,
      'main',
    )

    expect(workers).toEqual([])
  })

  it('should leave out a session holding no branch', () => {
    const workers = workersOf(
      [buildSession({ branch: null, unresolved: 'detached-head' })],
      REPO,
      'main',
    )

    expect(workers).toEqual([])
  })

  it('should read a row with no dwell as unmeasurable and no id as empty', () => {
    const [worker] = workersOf(
      [buildSession({ statusDwellMs: null, sessionId: null })],
      REPO,
      'main',
    )

    expect(worker).toMatchObject({ dwellMs: -1, id: '' })
  })
})

describe('queuedWorkers', () => {
  const buildPrompt = (
    overrides: Partial<ListedPrompt> = {},
  ): ListedPrompt => ({
    label: 'v1.1',
    title: 'a task',
    role: 'worker',
    model: 'opus',
    effort: 'high',
    lines: ['/canon:auto-ship .canon/plans/feature-two.md'],
    ...overrides,
  })

  it('should keep worker rows and leave planner and reviewer rows out', () => {
    const queued = queuedWorkers([
      buildPrompt({ label: 'v1.1', role: 'planner' }),
      buildPrompt({ label: 'v1.2', branch: 'feat/two' }),
      buildPrompt({ label: 'v1.3', role: 'reviewer', pr: 7 }),
    ])

    expect(queued).toEqual([{ branch: 'feat/two', label: 'v1.2' }])
  })

  it('should leave out a worker row whose plan derives no branch yet', () => {
    const queued = queuedWorkers([buildPrompt({ label: 'v1.4' })])

    expect(queued).toEqual([])
  })
})

describe('runWatch', () => {
  it('should print each pass and keep running across a failed read', async () => {
    const pulls: Read<string[]>[] = [
      ok(['PR-OPEN #1 feat/a title']),
      failed,
      ok(['PR-OPEN #1 feat/a title', 'PR-OPEN #2 feat/b other']),
    ]
    const reads: WatchReads = {
      pulls: async () => pulls.shift() ?? ok([]),
      workers: async () => ok([]),
      queue: async () => ok([]),
    }
    const out: string[] = []
    const sleeps: number[] = []
    const controller = new AbortController()

    await runWatch(
      reads,
      {
        out: (line) => out.push(line),
        sleep: async (ms) => {
          sleeps.push(ms)
          if (sleeps.length === 3) controller.abort()
        },
      },
      60,
      controller.signal,
    )

    expect(out).toEqual([
      'watch: the open pull request list failed to load, so none is classified this pass',
      'PR-OPEN #2 feat/b other',
    ])
    expect(sleeps).toEqual([60_000, 60_000, 60_000])
  })
})
