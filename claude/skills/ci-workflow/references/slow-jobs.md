# Slow jobs

Two decisions keep a slow job from holding every merge, being which push it runs on and which change may leave it out. Every rule here extends `workflows.md`, whose job names the examples reuse.

## Contents

- [Second platform timing](#second-platform-timing)
- [Leaving a slow job out](#leaving-a-slow-job-out)

## Second platform timing

A second platform finds faults the first cannot, and a follow-up push pays for it again each time. Its unit tests run while the author waits, and its slow tests run once nobody does.

Only a test whose result differs by platform goes there at all, such as one driving a native window or a file watcher. A suite driving a browser stays on Linux alone, whatever its length.

| Layer on the second platform       | When it runs                                          | Holds a pull request                       |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------------------ |
| Unit tests                         | Every push, pull requests included                    | Yes                                        |
| Slow tests that differ by platform | A push to the trunk, a manual run, and before publish | Only where `[full-run]` names the workflow |

Two limits apply to the slow layer.

- Keep the slow tests on the pull request when a run log shows them finishing within the time the Linux jobs already take, since moving them then saves no wait
- Accept that a fault only the second platform shows is found after the merge, unless a full run holds it. Fix or revert it first, and add a unit test where one can catch it.

### Wiring the slow layer

A condition on the job places it, so the Linux jobs in the same file keep their triggers.

- Give the job `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'`, in a workflow whose `push` trigger names the trunk alone
- Name the job in the `needs` of every publish or release job, so a red or skipped run stops the publish
- Put the job in a reusable workflow both files call when publishing lives in its own file, since `needs` reaches no job in another workflow
- Keep the condition on the calling job in the CI file, never inside the reusable workflow. The called file reads its caller's event, so a publish started by `release` would skip the tests it waits on.
- Never require the job in the ruleset, since a skipped job reports success and the check would prove nothing on a pull request

### Holding a merge on the slow layer

A project whose trunk goes red behind green pull requests can name this workflow under `[full-run]` in `canon/config/app.toml`. `canon pr lift` and `canon pr merge` then hold each pull request until a run started by hand passes at its last commit. `canon docs app-config` lists the keys.

- Turn it on once faults only the slow layer shows have reached the trunk, since every pull request then waits for one full run and a rebase owes another
- Leave it off where a private repository is short of included minutes, or list `paths` so a docs change owes nothing
- Keep the `workflow_dispatch` condition above on every slow job, since that run is the one read
- Name the workflow and never its checks. A job inside a called workflow or a matrix reports under a name the pull request's own run never shows.

### Never add a matrix to a required job

Add the second platform as a job of its own, the way `workflows.md` shows. Turning a required job into a platform matrix renames its check, so `Unit Tests` reports as `Unit Tests (ubuntu-latest)`. The ruleset then waits on a name nothing reports, and every pull request is blocked until somebody edits the ruleset.

## Leaving a slow job out

A changelog cannot break an end to end test, so a pull request holding nothing else may skip the suite. Three jobs make that safe, being one that decides, the slow job that obeys, and the required job that reads both and every other job the slow one needs.

- List what is safe to skip, never what has to run, so a file nobody listed is always tested
- List only a file that cannot reach the tested app, such as a changelog or a license, and never a source folder, since a listed folder can hold code later
- Skip on a pull request alone. A push to the trunk, a publish, a deploy, and a manual run take every job whatever changed.
- Keep the fast jobs on every change, since a skip there saves less than the deciding job costs
- Put the condition on the job, never a `paths` filter on the workflow, since a filtered workflow leaves its required check pending and the pull request can never merge

### The three jobs

These changes apply to the base template in `workflows.md`. The shards keep their name, runner, matrix, and steps, and gain the `needs` and `if` shown.

```yaml
jobs:
  changes:
    name: '🔍 Changes'
    runs-on: ubuntu-latest
    outputs:
      run: ${{ steps.scope.outputs.run }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
      - id: scope
        run: bash scripts/slow-scope.sh "$GITHUB_EVENT_NAME"

  e2e-shards:
    needs: [changes, checks]
    if: needs.changes.outputs.run != 'false'

  e2e:
    name: '🎭 E2E Tests'
    needs: [changes, checks, e2e-shards]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - name: Require every shard, or an ordered skip
        env:
          VERDICT: ${{ needs.changes.result }}/${{ needs.checks.result }}/${{ needs.changes.outputs.run }}/${{ needs.e2e-shards.result }}
        run: '[[ "$VERDICT" =~ ^success/success/(true/success|false/skipped)$ ]]'
```

### What the required job accepts

It passes on two verdicts and fails on every other, so a fault in the deciding job never reads as a skip. It reads `checks` itself, since an ordered skip hides whether the job the shards wait on passed.

| Deciding job        | `checks` | Answer  | Slow job          | Required job |
| ------------------- | -------- | ------- | ----------------- | ------------ |
| Success             | Success  | `true`  | Success           | Passes       |
| Success             | Success  | `false` | Skipped           | Passes       |
| Success             | Success  | `true`  | Skipped or failed | Fails        |
| Success             | Failed   | Either  | Skipped           | Fails        |
| Failed or cancelled | Any      | None    | Skipped           | Fails        |

### The deciding script

Save it as `scripts/slow-scope.sh` and fill the list from the project. It answers `false` only after proving every changed file safe, and a failed read answers `true`. A manifest whose keys moved counts as changed, since order carries meaning in a field such as `exports`.

The checkout keeps its default ref, the pull request's merge commit, whose first parent is the base. A depth of 2 fetches both parents, and any other shape runs the tests.

```bash
#!/usr/bin/env bash
# Writes run=false only when every file a pull request changes is safe to skip.
# Usage: slow-scope.sh <event-name>
set -euo pipefail

without_version() {
  git show "$1:package.json" | jq -e 'del(.version)'
}

version_alone() {
  local before after
  before=$(without_version HEAD^1) || return 1
  after=$(without_version HEAD) || return 1
  [ "$before" = "$after" ]
}

all_safe() {
  local files file
  git rev-parse --quiet --verify HEAD^2 >/dev/null || return 1
  files=$(git diff --name-only --no-renames HEAD^1 HEAD) || return 1
  [ -n "$files" ] || return 1
  while IFS= read -r file; do
    case "$file" in
      CHANGELOG.md | LICENSE | .release-please-manifest.json) ;;
      package.json) version_alone || return 1 ;;
      *) return 1 ;;
    esac
  done <<<"$files"
}

run=true
if [ "$1" = pull_request ] && all_safe; then run=false; fi
echo "run=$run" >>"$GITHUB_OUTPUT"
```

### Release pull requests

A release pull request bumps a version and writes a changelog, and a release tool updates it after every merge. The script therefore skips a manifest that differs in its version alone, and a manifest moving a dependency beside the version still runs the slow job.

- Leave the lockfile off the list, since it can move a dependency. Where a release rewrites the project's own version there, compare it with that field removed, the way the script reads the manifest.
- Take the manifest off the list when a slow test reads the version, such as one checking an about screen
