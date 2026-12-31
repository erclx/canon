import { describe, expect, it } from 'vitest'
import type { CheckJob } from '@/pr/checks-wait'
import { type PriorLogsApi, readPriorRuns } from '@/commands/pr/prior-logs'

const TIP = 'a'.repeat(40)
const RUN = '100'
const UNIT = '🐧 Linux Unit Tests'

const VITEST = ' Test Files  15 passed (15)\n'
const PLAYWRIGHT = 'Running 12 tests using 2 workers\n'

const going = (name: string): CheckJob => ({ name, isDone: false, run: RUN })
const done = (name: string): CheckJob => ({ name, isDone: true, run: RUN })

interface EarlierJob {
  readonly id: number
  readonly name: string
  readonly conclusion?: string
  readonly steps?: readonly { readonly conclusion: string }[]
}

interface Earlier {
  /** The jobs of each earlier successful run, newest first. */
  readonly history: readonly (readonly EarlierJob[])[]
  readonly logs?: Record<number, string>
  readonly changed?: readonly string[] | undefined
  /** Paths that fail to read. */
  readonly fails?: readonly string[]
}

/** One workflow still going on the tip as run 100, its earlier runs numbered from 1. */
function fakeApi({ history, logs = {}, fails = [], ...rest }: Earlier) {
  const logReads: number[] = []
  const answers = new Map<string, unknown>([
    [
      `actions/runs?head_sha=${TIP}&per_page=100`,
      {
        workflow_runs: [
          { id: Number(RUN), workflow_id: 9, status: 'in_progress' },
        ],
      },
    ],
    [
      'actions/workflows/9/runs?status=success&per_page=5',
      { workflow_runs: history.map((_jobs, at) => ({ id: at + 1 })) },
    ],
    ...history.map((jobs, at): [string, unknown] => [
      `actions/runs/${at + 1}/jobs?per_page=100`,
      {
        total_count: jobs.length,
        jobs: jobs.map((job) => ({ conclusion: 'success', ...job })),
      },
    ]),
  ])
  const api: PriorLogsApi = {
    json: async (path) =>
      fails.includes(path) ? undefined : answers.get(path),
    log: async (job) => {
      logReads.push(job)
      return logs[job] ?? null
    },
    changedPaths: async () => ('changed' in rest ? rest.changed : ['src/a.ts']),
  }
  return { api, logReads }
}

async function settle(
  earlier: Earlier,
  jobs: readonly CheckJob[] = [going(UNIT)],
  skip: readonly string[] = [],
) {
  const { api, logReads } = fakeApi(earlier)
  const prior = await readPriorRuns(api, { tip: TIP, jobs, skip })
  const run = prior.get(RUN)
  return {
    without: run && [...run.withoutPlaywright],
    awaited: run?.awaited,
    logReads,
  }
}

const NOTHING = { without: undefined, awaited: undefined, logReads: [] }

describe('readPriorRuns', () => {
  it('should sort a running job by whether its earlier log started Playwright', async () => {
    const jobs = [
      { id: 11, name: UNIT },
      { id: 12, name: 'e2e' },
    ]

    expect(
      await settle({ history: [jobs], logs: { 11: VITEST, 12: PLAYWRIGHT } }, [
        going(UNIT),
        going('e2e'),
      ]),
    ).toMatchObject({ without: [UNIT], awaited: ['e2e'] })
  })

  it('should read the newest log alone when several runs hold the job', async () => {
    const earlier = {
      history: [[{ id: 11, name: UNIT }], [{ id: 21, name: UNIT }]],
      logs: { 11: VITEST, 21: PLAYWRIGHT },
    }

    expect(await settle(earlier)).toMatchObject({
      without: [UNIT],
      logReads: [11],
    })
  })

  it.each(['skipped', 'cancelled'])(
    'should take an older run when the newest %s the job',
    async (conclusion) => {
      const earlier = {
        history: [
          [{ id: 11, name: UNIT, conclusion }],
          [{ id: 21, name: UNIT }],
        ],
        logs: { 21: VITEST },
      }

      expect(await settle(earlier)).toMatchObject({
        without: [UNIT],
        logReads: [21],
      })
    },
  )

  it('should take the run that skipped the fewest steps, since a skipped one may be the Playwright step', async () => {
    const skipped = { conclusion: 'skipped' }
    const earlier = {
      history: [
        [{ id: 11, name: 'e2e', steps: [skipped, skipped] }],
        [{ id: 21, name: 'e2e', steps: [skipped, { conclusion: 'success' }] }],
      ],
      logs: { 11: VITEST, 21: PLAYWRIGHT },
    }

    expect(await settle(earlier, [going('e2e')])).toMatchObject({
      without: [],
      awaited: ['e2e'],
      logReads: [21],
    })
  })

  it('should leave a job no earlier run held out of both lists', async () => {
    const earlier = { history: [[{ id: 11, name: 'static' }]] }

    expect(await settle(earlier, [going(UNIT), done('static')])).toMatchObject({
      without: [],
      awaited: ['static'],
      logReads: [],
    })
  })

  it.each([
    ['never succeeded', { id: 11, name: UNIT, conclusion: 'skipped' }],
    ['left no readable log', { id: 11, name: UNIT }],
  ])('should wait for a job that %s', async (_name, job) => {
    expect(await settle({ history: [[job]] })).toMatchObject({
      without: [],
      awaited: [UNIT],
    })
  })

  it('should drop an unexpanded matrix name another run expanded', async () => {
    const matrix = 'E2E ${{ matrix.group }}'
    const earlier = {
      history: [
        [{ id: 11, name: matrix, conclusion: 'skipped' }],
        [{ id: 21, name: 'E2E timed' }],
      ],
      logs: { 21: VITEST },
    }

    expect(await settle(earlier)).toMatchObject({
      without: ['E2E timed'],
      awaited: [],
    })
  })

  it('should read no log for a job the caller skips, nor wait for it', async () => {
    const earlier = { history: [[{ id: 11, name: '🍎 macOS Unit Tests' }]] }

    expect(await settle(earlier, [going(UNIT)], ['macos'])).toEqual({
      without: [],
      awaited: [],
      logReads: [],
    })
  })

  it.each([
    ['edits a workflow', ['.github/workflows/ci.yml']],
    ['edits a package.json', ['apps/web/package.json']],
    ['edits a Playwright config', ['web/playwright.config.ts']],
    ['has a file list that could not be read', undefined],
  ])(
    'should settle nothing when the pull request %s',
    async (_name, changed) => {
      const earlier = {
        history: [[{ id: 11, name: UNIT }]],
        logs: { 11: VITEST },
        changed,
      }

      expect(await settle(earlier)).toEqual(NOTHING)
    },
  )

  it.each([
    `actions/runs?head_sha=${TIP}&per_page=100`,
    'actions/workflows/9/runs?status=success&per_page=5',
    'actions/runs/1/jobs?per_page=100',
  ])('should settle nothing when %s fails to read', async (path) => {
    const earlier = {
      history: [[{ id: 11, name: UNIT }]],
      logs: { 11: VITEST },
      fails: [path],
    }

    expect(await settle(earlier)).toEqual(NOTHING)
  })
})
