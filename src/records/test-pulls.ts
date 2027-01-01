import { shorten } from '@/records/counterpart'

export interface TestPullFinding {
  readonly kind: 'verification-test-pull'
  readonly subject: string
  readonly message: string
}

/** The word sits right before the noun, so "tests on a pull request" stays clear. */
const TEST_PULL =
  /\b(?:throw-?away|test|temporary|dummy|scratch|sandbox)[ -](?:draft[ -])?(?:pull[ -]requests?|PRs?)\b/i

const SCRATCH_REPOSITORY = /\bscratch repo(?:sitory)?\b/i

const CODE_SPAN = /`[^`]*`/g

/** A command such as `bun run test pr-body` opens nothing, so only the prose is read. */
function opensTestPull(step: string): boolean {
  const prose = step.replace(CODE_SPAN, '``')

  return TEST_PULL.test(prose) && !SCRATCH_REPOSITORY.test(prose)
}

/**
 * Reports each proof step naming a pull request opened only to test something, outside a
 * scratch repository. Takes one joined string per `## Verification` bullet.
 */
export function checkTestPulls(steps: readonly string[]): TestPullFinding[] {
  return steps.filter(opensTestPull).map((step) => ({
    kind: 'verification-test-pull' as const,
    subject: shorten(step),
    message:
      "names a test pull request, which its author can never delete from the project's repository. Prove the change by a unit test on the deciding script, the plan's own pull request run, a throwaway branch, then a private scratch repository, per the proof reference of canon:ci-workflow. Reword a step that opens none.",
  }))
}
