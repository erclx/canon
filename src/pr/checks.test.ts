import { describe, expect, it } from 'vitest'
import {
  collapseChecks,
  isNeverStarted,
  missesGatingCheck,
  type RawCheckRun,
  type RawJob,
  type RawWorkflowRun,
  requiredChecks,
  STALL_SECONDS,
  stallCandidates,
  stalledRuns,
  unprovenFailures,
  unstartedCandidates,
  withMergeState,
} from '@/pr/checks'

const TIP = 'a0cf1a39aa1d0d510e16360e98a18129a8fddc78'
const PRIOR = '5653721cbb1d0d510e16360e98a18129a8fddc78'

describe('collapseChecks', () => {
  it('should read passing when every run belongs to the tip and completed clean', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        { head_sha: TIP, status: 'completed', conclusion: 'success' },
        { head_sha: TIP, status: 'completed', conclusion: 'skipped' },
      ],
    })

    expect(reading).toEqual({
      state: 'passing',
      tip: TIP,
      matched: 2,
      foreign: 0,
      reported: 2,
      collapsed: 0,
    })
  })

  it('should read pending when every run belongs to the commit before the tip', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        { head_sha: PRIOR, status: 'completed', conclusion: 'success' },
        { head_sha: PRIOR, status: 'completed', conclusion: 'success' },
      ],
    })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 0,
      foreign: 2,
      reported: 2,
      collapsed: 0,
    })
  })

  it('should read pending on a mixed listing rather than answering off the matching half', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        { head_sha: TIP, status: 'completed', conclusion: 'success' },
        { head_sha: PRIOR, status: 'completed', conclusion: 'success' },
      ],
    })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 1,
      foreign: 1,
      reported: 2,
      collapsed: 0,
    })
  })

  it('should read pending when the listing is empty and the count says runs exist', () => {
    const reading = collapseChecks(TIP, { total_count: 2, check_runs: [] })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 0,
      foreign: 0,
      reported: 2,
      collapsed: 0,
    })
  })

  it('should read pending when the tip has no run at all yet', () => {
    const reading = collapseChecks(TIP, { total_count: 0, check_runs: [] })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 0,
      foreign: 0,
      reported: 0,
      collapsed: 0,
    })
  })

  it('should let a failure outrank a run still going', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        { head_sha: TIP, status: 'in_progress' },
        { head_sha: TIP, status: 'completed', conclusion: 'failure' },
      ],
    })

    expect(reading).toEqual({
      state: 'failing',
      tip: TIP,
      matched: 2,
      foreign: 0,
      reported: 2,
      collapsed: 0,
      failed: [{ name: '', conclusion: 'failure' }],
    })
  })

  it('should read pending when the count exceeds the rows the page returned', () => {
    const reading = collapseChecks(TIP, {
      total_count: 31,
      check_runs: [
        { head_sha: TIP, status: 'completed', conclusion: 'success' },
      ],
    })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 1,
      foreign: 0,
      reported: 31,
      collapsed: 0,
    })
  })

  it('should read pending for a queued run belonging to the tip', () => {
    const reading = collapseChecks(TIP, {
      total_count: 1,
      check_runs: [{ head_sha: TIP, status: 'queued', conclusion: null }],
    })

    expect(reading).toEqual({
      state: 'pending',
      tip: TIP,
      matched: 1,
      foreign: 0,
      reported: 1,
      collapsed: 0,
    })
  })

  it('should let the higher id decide the state when it occurs after the lower one', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          name: 'build',
          id: 1,
          status: 'completed',
          conclusion: 'failure',
        },
        {
          head_sha: TIP,
          name: 'build',
          id: 2,
          status: 'completed',
          conclusion: 'success',
        },
      ],
    })

    expect(reading).toEqual({
      state: 'passing',
      tip: TIP,
      matched: 2,
      foreign: 0,
      reported: 2,
      collapsed: 1,
    })
  })

  it('should let the higher id decide the state when it occurs before the lower one', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          name: 'build',
          id: 2,
          status: 'completed',
          conclusion: 'success',
        },
        {
          head_sha: TIP,
          name: 'build',
          id: 1,
          status: 'completed',
          conclusion: 'failure',
        },
      ],
    })

    expect(reading).toEqual({
      state: 'passing',
      tip: TIP,
      matched: 2,
      foreign: 0,
      reported: 2,
      collapsed: 1,
    })
  })

  it('should fall back to the later occurrence when a same-name pair carries no id', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          name: 'build',
          status: 'completed',
          conclusion: 'failure',
        },
        {
          head_sha: TIP,
          name: 'build',
          status: 'completed',
          conclusion: 'success',
        },
      ],
    })

    expect(reading).toEqual({
      state: 'passing',
      tip: TIP,
      matched: 2,
      foreign: 0,
      reported: 2,
      collapsed: 1,
    })
  })
})

describe('withMergeState', () => {
  const listing = (runs: readonly object[]) => ({
    total_count: runs.length,
    check_runs: runs,
  })
  const completed = {
    head_sha: TIP,
    status: 'completed',
    conclusion: 'success',
  }

  it('should read conflicted when the branch is DIRTY and no run belongs to the tip', () => {
    const reading = withMergeState('DIRTY', collapseChecks(TIP, listing([])))

    expect(reading).toMatchObject({ state: 'pending', conflicted: true })
  })

  it('should keep the run verdict when the branch is DIRTY and a run completed', () => {
    const reading = withMergeState(
      'DIRTY',
      collapseChecks(TIP, listing([completed])),
    )

    expect(reading).toMatchObject({ state: 'passing', conflicted: false })
  })

  it.each(['UNKNOWN', 'CLEAN', undefined])(
    'should not read conflicted when the merge state is %s',
    (mergeState) => {
      const reading = withMergeState(
        mergeState,
        collapseChecks(TIP, listing([])),
      )

      expect(reading).toMatchObject({ state: 'pending', conflicted: false })
    },
  )

  it('should read conflicted when the branch is DIRTY and only a prior commit has runs', () => {
    const reading = withMergeState(
      'DIRTY',
      collapseChecks(TIP, listing([{ ...completed, head_sha: PRIOR }])),
    )

    expect(reading).toMatchObject({ state: 'pending', conflicted: true })
  })
})

describe('collapseChecks over a required set', () => {
  const STATIC = '🛡️ Static Checks'
  const MAC = '🍎 macOS Unit Tests'
  const required = new Set([STATIC])
  const staticPassed = {
    head_sha: TIP,
    name: STATIC,
    status: 'completed',
    conclusion: 'success',
  }

  it('should read passing while an advisory run on the tip is still going', () => {
    const reading = collapseChecks(
      TIP,
      {
        total_count: 2,
        check_runs: [
          staticPassed,
          { head_sha: TIP, name: MAC, status: 'in_progress', conclusion: null },
        ],
      },
      required,
    )

    expect(reading).toMatchObject({
      state: 'passing',
      advisory: [],
      running: [MAC],
    })
  })

  it('should name a failing advisory run without failing the tip', () => {
    const reading = collapseChecks(
      TIP,
      {
        total_count: 2,
        check_runs: [
          staticPassed,
          {
            head_sha: TIP,
            name: MAC,
            status: 'completed',
            conclusion: 'failure',
          },
        ],
      },
      required,
    )

    expect(reading).toMatchObject({
      state: 'passing',
      advisory: [MAC],
      running: [],
    })
  })

  it('should keep the foreign-run guard ahead of the required set', () => {
    const reading = collapseChecks(
      TIP,
      {
        total_count: 2,
        check_runs: [
          staticPassed,
          {
            head_sha: PRIOR,
            name: MAC,
            status: 'completed',
            conclusion: 'success',
          },
        ],
      },
      required,
    )

    expect(reading).toMatchObject({ state: 'pending', advisory: [] })
  })

  it('should carry no advisory or running field when no required set was read', () => {
    const reading = collapseChecks(TIP, {
      total_count: 1,
      check_runs: [
        {
          head_sha: TIP,
          name: MAC,
          status: 'completed',
          conclusion: 'failure',
        },
      ],
    })

    expect(reading.state).toBe('failing')
    expect(reading).not.toHaveProperty('advisory')
    expect(reading).not.toHaveProperty('running')
  })
})

describe('collapseChecks over a required commit status', () => {
  const STATIC = '🛡️ Static Checks'
  const DEPLOY = 'vercel'
  const required = new Set([STATIC, DEPLOY])
  const listing = {
    total_count: 1,
    check_runs: [
      {
        head_sha: TIP,
        name: STATIC,
        status: 'completed',
        conclusion: 'success',
      },
    ],
  }

  it('should read passing when the required status succeeded beside the run', () => {
    const reading = collapseChecks(TIP, listing, required, [
      { context: DEPLOY, state: 'success' },
    ])

    expect(reading.state).toBe('passing')
  })

  it('should read pending while the required status is pending', () => {
    const reading = collapseChecks(TIP, listing, required, [
      { context: DEPLOY, state: 'pending' },
    ])

    expect(reading.state).toBe('pending')
  })

  it('should read failing when the required status errored', () => {
    const reading = collapseChecks(TIP, listing, required, [
      { context: DEPLOY, state: 'error' },
    ])

    expect(reading.state).toBe('failing')
  })

  it('should read passing off statuses alone when the tip has no check run', () => {
    const reading = collapseChecks(
      TIP,
      { total_count: 0, check_runs: [] },
      new Set([DEPLOY]),
      [{ context: DEPLOY, state: 'success' }],
    )

    expect(reading.state).toBe('passing')
  })

  describe('with nothing required', () => {
    it.each([
      ['unread', undefined],
      ['empty', new Set<string>()],
    ])(
      'should read failing on a failed status when the rules are %s',
      (_, set) => {
        const reading = collapseChecks(TIP, listing, set, [
          { context: 'codecov/patch', state: 'failure' },
        ])

        expect(reading.state).toBe('failing')
      },
    )

    it.each([
      ['unread', undefined],
      ['empty', new Set<string>()],
    ])(
      'should read pending on a pending status when the rules are %s',
      (_, set) => {
        const reading = collapseChecks(TIP, listing, set, [
          { context: DEPLOY, state: 'pending' },
        ])

        expect(reading.state).toBe('pending')
      },
    )

    it('should read passing once the status succeeds beside a passing run', () => {
      const reading = collapseChecks(TIP, listing, undefined, [
        { context: DEPLOY, state: 'success' },
      ])

      expect(reading.state).toBe('passing')
    })

    it('should read pending on a success status with no check run yet', () => {
      const reading = collapseChecks(
        TIP,
        { total_count: 0, check_runs: [] },
        undefined,
        [{ context: DEPLOY, state: 'success' }],
      )

      expect(reading.state).toBe('pending')
    })

    it('should read pending when the status list is unread beside a passing run', () => {
      const reading = collapseChecks(TIP, listing, undefined, null)

      expect(reading.state).toBe('pending')
    })

    it('should read failing on a failed run beside an unread status list', () => {
      const reading = collapseChecks(
        TIP,
        {
          total_count: 1,
          check_runs: [
            {
              head_sha: TIP,
              name: STATIC,
              status: 'completed',
              conclusion: 'failure',
            },
          ],
        },
        undefined,
        null,
      )

      expect(reading.state).toBe('failing')
    })
  })

  it('should read an unread status list as none when a required set is read', () => {
    const reading = collapseChecks(TIP, listing, new Set([STATIC]), null)

    expect(reading.state).toBe('passing')
  })

  it('should keep a failed status outside the required set advisory', () => {
    const reading = collapseChecks(TIP, listing, new Set([STATIC]), [
      { context: 'codecov/patch', state: 'failure' },
    ])

    expect({ state: reading.state, advisory: reading.advisory }).toEqual({
      state: 'passing',
      advisory: ['codecov/patch'],
    })
  })
})

describe('requiredChecks', () => {
  it('should read the contexts of every required status checks rule', () => {
    const rules = [
      { type: 'deletion' },
      {
        type: 'required_status_checks',
        parameters: {
          required_status_checks: [
            { context: '🛡️ Static Checks', integration_id: 15368 },
          ],
        },
      },
    ]

    expect(requiredChecks(rules)).toEqual(new Set(['🛡️ Static Checks']))
  })

  it('should read an empty set when no rule requires a check', () => {
    expect(requiredChecks([{ type: 'deletion' }])).toEqual(new Set())
  })

  it('should read undefined when the answer is not a rule list', () => {
    expect(requiredChecks({ message: 'Not Found' })).toBeUndefined()
  })
})

describe('stalledRuns', () => {
  const NOW = Date.parse('2026-11-12T12:00:00Z')
  const STUCK_AT = '2026-11-11T20:19:24Z'
  const FRESH_AT = '2026-11-12T11:58:00Z'

  function run(overrides: Partial<RawWorkflowRun> = {}): RawWorkflowRun {
    return {
      id: 100,
      workflow_id: 7,
      name: 'Verify',
      event: 'pull_request',
      status: 'queued',
      head_sha: TIP,
      created_at: STUCK_AT,
      ...overrides,
    }
  }

  it('should flag a run queued past the bound with zero jobs', () => {
    const stalled = stalledRuns(
      TIP,
      [run()],
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([
      { id: 100, workflow: 'Verify', queuedSeconds: 56436 },
    ])
  })

  it('should not flag a stuck run beside a newer completed run of the same workflow and event', () => {
    const runs = [run(), run({ id: 200, status: 'completed' })]

    const stalled = stalledRuns(
      TIP,
      runs,
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([])
  })

  it('should flag a stuck pull_request run beside a newer workflow_dispatch run', () => {
    const runs = [
      run(),
      run({ id: 200, event: 'workflow_dispatch', status: 'completed' }),
    ]

    const stalled = stalledRuns(
      TIP,
      runs,
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled.map((row) => row.id)).toEqual([100])
  })

  it('should flag a stuck pull_request run beside a newer pull_request_review run', () => {
    const runs = [
      run(),
      run({ id: 200, event: 'pull_request_review', status: 'completed' }),
    ]

    const stalled = stalledRuns(
      TIP,
      runs,
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled.map((row) => row.id)).toEqual([100])
  })

  it('should not flag a queued run under the bound', () => {
    const stalled = stalledRuns(
      TIP,
      [run({ created_at: FRESH_AT })],
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([])
  })

  it('should not flag a queued run already carrying a job', () => {
    const stalled = stalledRuns(
      TIP,
      [run()],
      new Map([[100, 1]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([])
  })

  it('should not flag a run whose jobs read failed', () => {
    const stalled = stalledRuns(TIP, [run()], new Map(), NOW, STALL_SECONDS)

    expect(stalled).toEqual([])
  })

  it('should not flag a run on another commit', () => {
    const stalled = stalledRuns(
      TIP,
      [run({ head_sha: PRIOR })],
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([])
  })

  it('should not flag a run whose creation time does not parse', () => {
    const stalled = stalledRuns(
      TIP,
      [run({ created_at: 'never' })],
      new Map([[100, 0]]),
      NOW,
      STALL_SECONDS,
    )

    expect(stalled).toEqual([])
  })
})

describe('missesGatingCheck', () => {
  const REQUIRED = new Set(['🛡️ Static Checks', '🍎 macOS Unit Tests'])

  it('should read false when every required check has a running row on the tip', () => {
    const listing = {
      check_runs: [
        { head_sha: TIP, name: '🛡️ Static Checks', status: 'in_progress' },
        { head_sha: TIP, name: '🍎 macOS Unit Tests', status: 'in_progress' },
      ],
    }

    expect(missesGatingCheck(TIP, listing, REQUIRED)).toBe(false)
  })

  it('should read true when a required check has no row on the tip', () => {
    const listing = {
      check_runs: [
        { head_sha: TIP, name: '🛡️ Static Checks', status: 'completed' },
        { head_sha: PRIOR, name: '🍎 macOS Unit Tests', status: 'completed' },
      ],
    }

    expect(missesGatingCheck(TIP, listing, REQUIRED)).toBe(true)
  })

  it('should count a commit status as the row for a required context', () => {
    const listing = {
      check_runs: [
        { head_sha: TIP, name: '🛡️ Static Checks', status: 'in_progress' },
      ],
    }
    const statuses = [{ context: '🍎 macOS Unit Tests', state: 'pending' }]

    expect(missesGatingCheck(TIP, listing, REQUIRED, statuses)).toBe(false)
  })

  it('should read true with no required set only when the tip has no row', () => {
    expect(missesGatingCheck(TIP, { check_runs: [] }, undefined)).toBe(true)
  })

  it('should read false with no required set when the tip has a running row', () => {
    const listing = {
      check_runs: [{ head_sha: TIP, name: 'check', status: 'in_progress' }],
    }

    expect(missesGatingCheck(TIP, listing, new Set())).toBe(false)
  })
})

describe('stallCandidates', () => {
  it('should name only the queued newest run past the bound as worth a jobs read', () => {
    const now = Date.parse('2026-11-12T12:00:00Z')
    const runs: RawWorkflowRun[] = [
      {
        id: 1,
        workflow_id: 7,
        name: 'Verify',
        event: 'pull_request',
        status: 'queued',
        head_sha: TIP,
        created_at: '2026-11-11T20:19:24Z',
      },
      {
        id: 2,
        workflow_id: 8,
        name: 'Phase Label Gate',
        event: 'pull_request',
        status: 'in_progress',
        head_sha: TIP,
        created_at: '2026-11-11T20:19:24Z',
      },
    ]

    const ids = stallCandidates(TIP, runs, now, STALL_SECONDS).map(
      (row) => row.id,
    )

    expect(ids).toEqual([1])
  })
})

describe('collapseChecks naming the failing checks', () => {
  const STATIC = '🛡️ Static Checks'
  const MAC = '🍎 macOS Unit Tests'
  const STATIC_URL = 'https://github.com/o/r/actions/runs/1/job/11'
  const MAC_URL = 'https://github.com/o/r/actions/runs/1/job/12'

  it('should name a failing run with its conclusion and link', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          name: STATIC,
          status: 'completed',
          conclusion: 'failure',
          details_url: STATIC_URL,
        },
        {
          head_sha: TIP,
          name: MAC,
          status: 'completed',
          conclusion: 'success',
          details_url: MAC_URL,
        },
      ],
    })

    expect(reading.state).toBe('failing')
    expect(reading.failed).toEqual([
      { name: STATIC, conclusion: 'failure', url: STATIC_URL },
    ])
  })

  it('should carry a cancelled run as cancelled, sorted by name', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          name: STATIC,
          status: 'completed',
          conclusion: 'cancelled',
          details_url: STATIC_URL,
        },
        {
          head_sha: TIP,
          name: MAC,
          status: 'completed',
          conclusion: 'cancelled',
          details_url: MAC_URL,
        },
      ],
    })

    expect(reading.failed).toEqual([
      { name: MAC, conclusion: 'cancelled', url: MAC_URL },
      { name: STATIC, conclusion: 'cancelled', url: STATIC_URL },
    ])
  })

  it('should not name an older failure a newer run of the same name passed', () => {
    const reading = collapseChecks(TIP, {
      total_count: 2,
      check_runs: [
        {
          head_sha: TIP,
          id: 1,
          name: STATIC,
          status: 'completed',
          conclusion: 'failure',
        },
        {
          head_sha: TIP,
          id: 2,
          name: STATIC,
          status: 'completed',
          conclusion: 'success',
        },
      ],
    })

    expect(reading.state).toBe('passing')
    expect(reading).not.toHaveProperty('failed')
  })

  it('should keep a failing check outside the required set out of the list', () => {
    const reading = collapseChecks(
      TIP,
      {
        total_count: 2,
        check_runs: [
          {
            head_sha: TIP,
            name: STATIC,
            status: 'completed',
            conclusion: 'failure',
          },
          {
            head_sha: TIP,
            name: MAC,
            status: 'completed',
            conclusion: 'failure',
          },
        ],
      },
      new Set([STATIC]),
    )

    expect(reading.advisory).toEqual([MAC])
    expect(reading.failed).toEqual([{ name: STATIC, conclusion: 'failure' }])
  })

  it('should name a failing commit status by its context and target link', () => {
    const reading = collapseChecks(
      TIP,
      {
        total_count: 1,
        check_runs: [
          {
            head_sha: TIP,
            name: STATIC,
            status: 'completed',
            conclusion: 'success',
          },
        ],
      },
      new Set([STATIC, 'vercel']),
      [
        {
          context: 'vercel',
          state: 'error',
          target_url: 'https://vercel.com/o/r/1',
        },
      ],
    )

    expect(reading.failed).toEqual([
      { name: 'vercel', conclusion: 'error', url: 'https://vercel.com/o/r/1' },
    ])
  })
})

describe('isNeverStarted', () => {
  // The record GitHub gives a job it refused to start over billing.
  const UNSTARTED: RawJob = {
    conclusion: 'failure',
    steps: [],
    runner_id: 0,
    runner_name: '',
  }

  it('should read a failure with no step and no runner as never started', () => {
    expect(isNeverStarted(UNSTARTED)).toBe(true)
  })

  it.each<[string, RawJob]>([
    [
      'a job that failed at its first step',
      { ...UNSTARTED, steps: [{}], runner_id: 9, runner_name: 'Actions 9' },
    ],
    [
      'a job a runner took before any step',
      { ...UNSTARTED, runner_id: 9, runner_name: 'Actions 9' },
    ],
    // A job canceled in the queue has no step and no runner either.
    ['a job canceled in the queue', { ...UNSTARTED, conclusion: 'cancelled' }],
    ['a record naming no steps', { conclusion: 'failure', runner_id: 0 }],
    ['a record naming no runner', { conclusion: 'failure', steps: [] }],
  ])('should not read %s as never started', (_name, job) => {
    expect(isNeverStarted(job)).toBe(false)
  })
})

describe('unstartedCandidates', () => {
  const run = (name: string, over: Partial<RawCheckRun> = {}): RawCheckRun => ({
    name,
    id: name.length,
    head_sha: TIP,
    status: 'completed',
    conclusion: 'failure',
    app: { slug: 'github-actions' },
    ...over,
  })
  const passed = run('lint', { conclusion: 'success' })
  const names = (
    runs: readonly RawCheckRun[],
    required?: ReadonlySet<string>,
    statuses: Parameters<typeof unstartedCandidates>[3] = [],
  ): (string | undefined)[] =>
    unstartedCandidates(
      TIP,
      { total_count: runs.length, check_runs: runs },
      required,
      statuses,
    ).map((candidate) => candidate.name)

  it('should name each failed Actions run when every other check passed', () => {
    expect(names([run('tests'), run('e2e'), passed])).toEqual(['tests', 'e2e'])
  })

  it.each<[string, readonly RawCheckRun[]]>([
    [
      'another check is still running',
      [run('tests'), run('e2e', { status: 'in_progress', conclusion: null })],
    ],
    [
      'another app reported a failure',
      [run('tests'), run('scan', { app: { slug: 'some-app' } })],
    ],
    [
      'another run was canceled',
      [run('a'), run('b2', { conclusion: 'cancelled' })],
    ],
    ['the failed run carries no id', [run('tests', { id: undefined })]],
    ['nothing failed', [passed]],
  ])('should name none when %s', (_name, runs) => {
    expect(names(runs)).toEqual([])
  })

  it('should name none when a commit status failed beside the run', () => {
    expect(
      names([run('tests')], undefined, [{ context: 'ci', state: 'failure' }]),
    ).toEqual([])
  })

  it('should name none when the status list is unread and every check gates', () => {
    expect(names([run('tests')], undefined, null)).toEqual([])
  })

  it('should name none when a required check has not reported', () => {
    expect(names([run('tests')], new Set(['tests', 'build']))).toEqual([])
  })

  it('should leave out a failed run the base does not require', () => {
    expect(names([run('tests'), run('extra')], new Set(['tests']))).toEqual([
      'tests',
    ])
  })
})

describe('unprovenFailures', () => {
  const row = (
    id: number,
    name: string,
    conclusion = 'failure',
  ): RawCheckRun => ({
    id,
    name,
    head_sha: TIP,
    status: 'completed',
    conclusion,
  })
  const candidate = row(9, 'build')
  const ids = (
    earlier: readonly RawCheckRun[],
    required?: ReadonlySet<string>,
  ): (number | undefined)[] | undefined => {
    const runs = [candidate, ...earlier]
    return unprovenFailures(
      TIP,
      [candidate],
      { total_count: runs.length, check_runs: runs },
      required,
    )?.map((run) => run.id)
  }

  it('should name an earlier failure of the check that never started', () => {
    expect(ids([row(4, 'build')])).toEqual([4])
  })

  it('should name an earlier failure of a check the rerun skipped', () => {
    expect(ids([row(4, 'tests'), row(8, 'tests', 'skipped')])).toEqual([4])
  })

  // GitHub lists a skipped matrix job once, under its name before expansion.
  it('should name an earlier matrix failure whose skipped rerun has another name', () => {
    expect(
      ids([
        row(4, '20 - Unit Test'),
        row(8, '$' + '{{ matrix.version }} - Unit Test', 'skipped'),
      ]),
    ).toEqual([4])
  })

  it('should pass over a failure a newer run of the same check cleared', () => {
    expect(ids([row(4, 'tests'), row(6, 'tests', 'success')])).toEqual([])
  })

  it('should name a failure newer than the run that passed', () => {
    expect(ids([row(4, 'tests', 'success'), row(6, 'tests')])).toEqual([6])
  })

  it('should pass over an earlier run that was canceled', () => {
    expect(ids([row(4, 'tests', 'cancelled')])).toEqual([])
  })

  it('should pass over a failure on another commit', () => {
    expect(ids([{ ...row(4, 'tests'), head_sha: PRIOR }])).toEqual([])
  })

  it('should name only the failures of required checks when the base lists any', () => {
    expect(
      ids([row(3, 'macOS'), row(4, 'tests')], new Set(['build', 'tests'])),
    ).toEqual([4])
  })

  it('should answer undefined when the listing holds more than it returned', () => {
    expect(
      unprovenFailures(
        TIP,
        [candidate],
        { total_count: 101, check_runs: [candidate] },
        undefined,
      ),
    ).toBeUndefined()
  })
})
