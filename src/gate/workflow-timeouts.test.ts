import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

interface WorkflowStep {
  name?: string
  run?: string
  'timeout-minutes'?: number
}

interface WorkflowJob {
  'timeout-minutes'?: number
  uses?: string
  steps?: WorkflowStep[]
}

const REPO_ROOT = join(import.meta.dirname, '../..')

const WORKFLOWS_DIR = join(REPO_ROOT, '.github/workflows')

const TOOLING_DIR = join(REPO_ROOT, 'tooling')

// Canon calls the script under scripts/ci/ and a target under scripts/, so
// the basename is what names both
const INSTALL_SCRIPT = 'install-playwright-deps.sh'

const APT_SCRIPT = 'scripts/ci/apt-install.sh'

// A stack's workflows reach every target that installs it, so the gate reads
// them beside canon's own
const shippedWorkflowDirs = readdirSync(TOOLING_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(TOOLING_DIR, entry.name, 'configs/.github/workflows'))
  .filter((dir) => existsSync(dir))

const readJobs = (path: string): Record<string, WorkflowJob> => {
  const parsed = Bun.YAML.parse(readFileSync(path, 'utf8')) as {
    jobs?: Record<string, WorkflowJob>
  }
  return parsed.jobs ?? {}
}

const workflowFiles = [WORKFLOWS_DIR, ...shippedWorkflowDirs].flatMap((dir) =>
  readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => join(dir, file)),
)

// A refresh masked by `||` leaves the stale index in place, so it counts as none
const refreshesBeforeInstall = (run: string): boolean => {
  const lines = run.split('\n')
  const install = lines.findIndex((line) => /apt-get install/.test(line))
  const refresh = lines.findIndex(
    (line) => /apt-get update/.test(line) && !line.includes('||'),
  )
  return refresh !== -1 && refresh < install
}

const allSteps = (): { file: string; step: WorkflowStep }[] =>
  workflowFiles.flatMap((path) =>
    Object.values(readJobs(path)).flatMap((job) =>
      (job.steps ?? []).map((step) => ({
        file: relative(REPO_ROOT, path),
        step,
      })),
    ),
  )

// Labelled by repo-relative path, since a seed and canon's own copy can share
// a basename
describe.each(workflowFiles.map((path) => relative(REPO_ROOT, path)).sort())(
  '%s',
  (file) => {
    // A job that sets uses: calls a reusable workflow and cannot carry the key
    it('should bound every job with a timeout', () => {
      const unbounded = Object.entries(readJobs(join(REPO_ROOT, file)))
        .filter(([, job]) => job.uses === undefined)
        .filter(([, job]) => typeof job['timeout-minutes'] !== 'number')
        .map(([id]) => id)

      expect(unbounded).toEqual([])
    })
  },
)

describe('every workflow', () => {
  // A direct call reaches apt with no retry, so one stalled mirror reddens the job.
  it('should install playwright system packages only through the retry script', () => {
    const direct = allSteps()
      .filter(({ step }) => /install-deps|--with-deps/.test(step.run ?? ''))
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(direct).toEqual([])
  })

  it('should bound every retry script step with a timeout', () => {
    const steps = allSteps().filter(({ step }) =>
      step.run?.includes(INSTALL_SCRIPT),
    )
    const unbounded = steps
      .filter(({ step }) => typeof step['timeout-minutes'] !== 'number')
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(steps).toHaveLength(1)
    expect(unbounded).toEqual([])
  })

  // Hosted Ubuntu images ship Chrome and its libraries, so reaching apt fails on a mirror outage for nothing.
  it('should keep every shipped workflow off the retry script', () => {
    const calls = allSteps()
      .filter(({ file }) => file.startsWith('tooling/'))
      .filter(({ step }) => step.run?.includes(INSTALL_SCRIPT))
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(calls).toEqual([])
  })

  // A direct call meets a slow mirror with no retry and an empty sources file with no repair. Shipped workflows have no such script to call and stay out.
  it('should install apt packages in canon only through the apt script', () => {
    const direct = allSteps()
      .filter(({ file }) => file.startsWith('.github/'))
      .filter(({ step }) => /apt-get install/.test(step.run ?? ''))
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(direct).toEqual([])
  })

  it('should bound every apt script step with a timeout', () => {
    const steps = allSteps().filter(({ step }) =>
      step.run?.includes(APT_SCRIPT),
    )
    const unbounded = steps
      .filter(({ step }) => typeof step['timeout-minutes'] !== 'number')
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(steps).toHaveLength(3)
    expect(unbounded).toEqual([])
  })

  // The runner image bakes its package index, and a package superseded since leaves the mirrors, so an install on it fails 404.
  it('should refresh the apt index earlier in every step that runs apt-get install', () => {
    const stale = allSteps()
      .filter(({ step }) => /apt-get install/.test(step.run ?? ''))
      .filter(({ step }) => !refreshesBeforeInstall(step.run ?? ''))
      .map(({ file, step }) => `${file}: ${step.name}`)

    expect(stale).toEqual([])
  })
})
