import { describe, expect, it } from 'vitest'
import type { AppTableRead } from '@/config/app'
import {
  fullRunOf,
  fullRunSettingOf,
  type FullRunSetting,
  owesFullRun,
  type RawFullRun,
} from '@/pr/full-run'

const HEAD = '9b1f2c3d4e5f60718293a4b5c6d7e8f901234567'
const EARLIER = '1111111111111111111111111111111111111111'
const START = 'gh workflow run verify.yml --ref feat/x'
const WORKFLOW: FullRunSetting = { workflow: 'verify.yml', paths: [] }

const url = (id: number) => `https://github.com/acme/widgets/actions/runs/${id}`

function run(extra: Partial<RawFullRun> = {}): RawFullRun {
  const id = extra.id ?? 1
  return {
    id,
    event: 'workflow_dispatch',
    head_sha: HEAD,
    status: 'completed',
    conclusion: 'success',
    run_attempt: 1,
    html_url: url(id),
    ...extra,
  }
}

function read(runs: readonly RawFullRun[], branch = 'feat/x') {
  return fullRunOf({
    setting: WORKFLOW,
    branch,
    head: HEAD,
    runs,
  })
}

function table(value: unknown): AppTableRead {
  return {
    kind: 'table',
    value,
    source: 'canon/config/app.toml at origin/main',
    spell: (key) => `full-run.${key}`,
  }
}

describe('owesFullRun', () => {
  const NARROWED: FullRunSetting = { workflow: 'verify.yml', paths: ['src/**'] }

  it.each<[string, FullRunSetting, readonly string[], boolean]>([
    ['any change with no paths named', WORKFLOW, ['docs/a.md'], true],
    ['a change under a path', NARROWED, ['docs/a.md', 'src/b/c.ts'], true],
    ['a change outside every path', NARROWED, ['docs/a.md'], false],
  ])('should read %s', (_name, setting, changed, owes) => {
    expect(owesFullRun(setting, changed)).toBe(owes)
  })
})

describe('fullRunOf', () => {
  it('should name the command that starts a missing run', () => {
    expect(read([])).toEqual({ state: 'missing', next: START })
  })

  it('should quote a branch name a shell would read as more than a word', () => {
    expect(read([], 'feat/$(id)')).toEqual({
      state: 'missing',
      next: "gh workflow run verify.yml --ref 'feat/$(id)'",
    })
  })

  it.each<[string, RawFullRun]>([
    ['a run that passed on an earlier commit', run({ head_sha: EARLIER })],
    ['a canceled run', run({ conclusion: 'cancelled' })],
    ["the pull request's own run", run({ event: 'pull_request' })],
  ])('should read %s as missing', (_name, only) => {
    expect(read([only])).toMatchObject({ state: 'missing' })
  })

  it.each(['queued', 'in_progress', 'waiting'])(
    'should read a %s run as running',
    (status) => {
      expect(read([run({ status, conclusion: null })])).toEqual({
        state: 'running',
        run: url(1),
      })
    },
  )

  it.each(['failure', 'timed_out', 'startup_failure', 'skipped', 'neutral'])(
    'should read a run that ended %s as failed',
    (conclusion) => {
      expect(read([run({ conclusion })])).toEqual({
        state: 'failed',
        run: url(1),
        next: START,
      })
    },
  )

  it('should read a run that passed as passed', () => {
    expect(read([run()])).toEqual({
      state: 'passed',
      run: url(1),
      isRerun: false,
    })
  })

  it('should take the newest of two runs, whatever order they are listed in', () => {
    const passed = run({ id: 1 })
    const failed = run({ id: 2, conclusion: 'failure' })

    expect(read([passed, failed])).toMatchObject({ state: 'failed' })
  })

  it('should say a run that passed on its second attempt took a rerun', () => {
    expect(read([run({ run_attempt: 2 })])).toMatchObject({
      state: 'passed',
      isRerun: true,
    })
  })

  it('should say a pass took a rerun when an earlier run failed at the same commit', () => {
    expect(
      read([run({ id: 2 }), run({ id: 1, conclusion: 'failure' })]),
    ).toMatchObject({ state: 'passed', isRerun: true })
  })

  it('should keep a failed run standing under a newer canceled one', () => {
    expect(
      read([
        run({ id: 2, conclusion: 'cancelled' }),
        run({ id: 1, conclusion: 'failure' }),
      ]),
    ).toMatchObject({ state: 'failed', run: url(1) })
  })
})

describe('fullRunSettingOf', () => {
  it('should read no table as absent', () => {
    expect(fullRunSettingOf({ kind: 'absent' })).toEqual({ kind: 'absent' })
  })

  it('should read the workflow with its paths', () => {
    expect(
      fullRunSettingOf(table({ workflow: 'verify.yml', paths: ['src/**'] })),
    ).toEqual({
      kind: 'set',
      setting: { workflow: 'verify.yml', paths: ['src/**'] },
    })
  })

  it('should read a table with no paths as owing the run on every change', () => {
    expect(fullRunSettingOf(table({ workflow: 'verify.yml' }))).toEqual({
      kind: 'set',
      setting: { workflow: 'verify.yml', paths: [] },
    })
  })

  it.each<[string, unknown, string]>([
    ['no workflow', { paths: ['src/**'] }, 'full-run.workflow'],
    [
      'a workflow written as a path',
      { workflow: '.github/workflows/verify.yml' },
      'full-run.workflow',
    ],
    [
      'paths written as one string',
      { workflow: 'verify.yml', paths: 'src/**' },
      'full-run.paths',
    ],
    ['a value that is no table', 'verify.yml', 'full-run'],
  ])('should name what is wrong with %s', (_name, value, named) => {
    expect(fullRunSettingOf(table(value))).toMatchObject({
      kind: 'broken',
      message: expect.stringContaining(named),
    })
  })

  it('should read a config that does not parse as broken rather than absent', () => {
    expect(
      fullRunSettingOf({
        kind: 'unparsable',
        source: 'canon/config/app.toml at origin/main',
        detail: 'is not valid TOML',
      }),
    ).toEqual({
      kind: 'broken',
      message: 'canon/config/app.toml at origin/main is not valid TOML.',
    })
  })
})
