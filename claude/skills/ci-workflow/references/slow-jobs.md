# Slow jobs

Two decisions keep a slow job from holding every merge, being which push it runs on and which change may leave it out. Every rule here extends `workflows.md`, whose job names the examples reuse.

## Second platform timing

A second platform finds faults the first cannot, and a follow-up push pays for it again each time. Its unit tests run while the author waits, and its slow tests run once nobody does.

| Layer on the second platform   | When it runs                                          | Holds a pull request |
| ------------------------------ | ----------------------------------------------------- | -------------------- |
| Unit tests                     | Every push, pull requests included                    | Yes                  |
| Slow tests, such as end to end | A push to the trunk, a manual run, and before publish | No                   |

Two limits apply to the slow layer.

- Keep the slow tests on the pull request when a run log shows them finishing within the time the Linux jobs already take, since moving them then saves no wait
- Accept that a fault only the second platform shows is found after the merge. Fix or revert it ahead of new work, and add a unit test for it where one can catch it.

### Wiring the slow layer

A condition on the job places it, so the Linux jobs in the same file keep their triggers.

- Give the job `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'`, in a workflow whose `push` trigger names the trunk alone
- Name the job in the `needs` of every publish or release job, so a red or skipped run stops the publish
- Put the job in a reusable workflow both files call when publishing lives in its own file, since `needs` reaches no job in another workflow
- Never require the job in the ruleset, since a skipped job reports success and the check would prove nothing on a pull request

### Never add a matrix to a required job

Add the second platform as a job of its own, the way `workflows.md` shows. Turning a required job into a platform matrix renames its check, so `Unit Tests` reports as `Unit Tests (ubuntu-latest)`. The ruleset then waits on a name nothing reports, and every pull request is blocked until somebody edits the ruleset.
