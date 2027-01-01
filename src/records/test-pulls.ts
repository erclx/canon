import { shorten } from '@/records/counterpart'

export interface TestPullFinding {
  readonly kind: 'verification-test-pull'
  readonly subject: string
  readonly message: string
}

/** The word sits right before the noun, so "tests on a pull request" stays clear. */
const TEST_PULL =
  /\b(?:throw-?away|test|temporary|dummy)[ -](?:draft[ -])?(?:pull[ -]requests?|PRs?)\b/i

const SCRATCH_REPOSITORY = /\bscratch repo(?:sitory)?\b/i

/**
 * Reports each proof step naming a pull request opened only to test something, outside a
 * scratch repository. Takes one joined string per `## Verification` bullet.
 */
export function checkTestPulls(steps: readonly string[]): TestPullFinding[] {
  return steps
    .filter((step) => TEST_PULL.test(step) && !SCRATCH_REPOSITORY.test(step))
    .map((step) => ({
      kind: 'verification-test-pull' as const,
      subject: shorten(step),
      message:
        "names a test pull request, which its author can never delete from the project's repository. Prove the change by a unit test on the deciding script, the plan's own pull request run, a throwaway branch, then a private scratch repository, per the proof reference of canon:ci-workflow. Reword a step that opens none.",
    }))
}
