---
name: ci-workflow
description: Generates GitHub Actions CI workflow files with parallel jobs, emoji job names, and gated deploy stages. Use when asked to "write a CI workflow", add GitHub Actions, set up a CI pipeline, or create a `.github/workflows` file.
metadata:
  family: generate
---

# CI workflow

Generate GitHub Actions workflow files for CI pipelines. Enforce parallel job execution, emoji job naming, and gated deployment stages.

## Guards

- A request for what runs inside a deploy, publish, or release job stops at the gate, since credentials, environments, and targets are invisible here. Never guess a deploy command.
- Emit such a job with its `needs` wiring and a placeholder step, then name what the caller fills in
- The build, test, and deploy commands belong to the project. Read them from its scripts rather than asserting a second copy in the workflow.

## Workflow setup

- Include `workflow_dispatch` alongside the primary trigger, except on a commit-back workflow, where a manual run has no branch to commit onto and would pass while doing nothing.
- Set `permissions: contents: read` at the top level, and grant a write scope only on the job that needs it.
- Pin all actions to major version tags (`@v4`, never `@latest` or `@main`).
- Use `runs-on: ubuntu-latest` for every job, except one the runner platform rules below move to another platform or the runner image pin rules below hold on an earlier image.

## Runner platform

Linux stays the default. A job leaves it only for a layer whose result differs by platform, and only on a platform the project states.

Hold a pull request on that platform's unit tests alone, and run the slow tests whose result differs by platform on a push to the trunk and before a publish. A project can still hold a merge on one full run, through `[full-run]` in `canon/config/app.toml`. Read `${CLAUDE_SKILL_DIR}/references/slow-jobs.md` before adding a job there.

- Read the stated platforms from the project's requirements record or README. A platform stated in neither keeps every job on Linux.
- Keep lint, build, and browser jobs on Linux, since their result does not differ by platform. Name the layers that may leave it and never the steps they run.
- Name another runner by its `-latest` label, such as `macos-latest`, matching the `ubuntu-latest` convention above. A pinned Linux image under the runner image pin rules is the one other label.
- Resolve a macOS `$TMPDIR` or `mktemp` path with `realpath` before comparing it with a tool's output, since the `/var` to `/private/var` symlink hides the target. Treat `$RUNNER_TEMP` alike.
- Expect a macOS job to cost more per minute than a Linux one. GitHub bills the two differently, so read the rate from its billing page rather than quoting a multiplier.

## Runner image pin

The platform rules above pick the platform. This section picks the image version of the same platform, and `ubuntu-latest` stays the default for every job. A pin is an exception a job earns while its tool lags the image `ubuntu-latest` resolves to.

- Pin a browser job only when its browser install fails before any test runs on the new image, since the tool lags rather than the project. Any other failing job stays on `ubuntu-latest`.
- Pin the one failing job and leave every other job on `ubuntu-latest`, never the whole workflow
- Pin to the explicit image the job last ran green on, such as `ubuntu-24.04`, never an older one by default, since an older image adds a second move
- Put a comment beside `runs-on` naming the tool that lags, the version that lifts the pin, and the instruction to return to `ubuntu-latest` once that version is installed
- Drop the pin when editing a workflow whose pinned tool has reached the version its comment names

## Job naming

- Name jobs with emoji + title: `🛡️ Checks`, `🛡️ Static Checks`, `🧪 Unit Tests`, `📦 Build Check`, `🎭 E2E Tests`, `🚀 Deploy`, `🔍 Code Quality`, `🏷️ Release`, `🔒 Security`.

## Job granularity

- Start a new pipeline with static analysis, unit tests, and build in one job, since they share setup. A project with no run history has nothing to measure, and one job costs least to reverse.
- Keep them in one job while the gate runs under roughly two minutes. Each extra job repays checkout, dependency install, and toolchain setup, so a split at that duration costs more than it returns.
- Split once a run log puts the gate past that, then apply the dependency rules below. The run log is the trigger, since repository size and stage count answer nothing.
- Give E2E, release, and deploy their own jobs from the start. Each carries a data dependency or a gate, so this rule never folds them into the check job.

## Job dependencies

- Run independent jobs in parallel, static, unit, and build included once the gate is split.
- Use `needs` only when there is a data dependency (a job requires an artifact) or the job is prohibitively expensive relative to its gate.
- Gate E2E on whichever job uploads the build artifact, since it consumes that artifact. That job is the folded check job in a new pipeline and the separate build job once the gate is split.
- Gate release and deploy on the E2E summary job, since a shard answers for its slice alone.
- Skip a slow job only on a pull request whose every changed file is on a safe list, per the deciding job in `${CLAUDE_SKILL_DIR}/references/slow-jobs.md`.

## Sharding

One E2E machine holds every merge for the whole suite's time. A shard matrix spends more machines instead, and a ruleset then needs one check standing for all of them.

- Split E2E into a matrix job behind the job that uploads the build artifact alone, with `fail-fast: false` so one red shard never hides another. Start at two shards.
- Raise the count while a run log puts the slowest shard past about three minutes, since each shard repeats checkout, install, and the browser install.
- Read what the runner splits first. Playwright hands out whole files unless `fullyParallel` is on and Vitest always does, so one long file sets its shard's time.
- Keep the shard list and the total in step, since a total above the last index skips the specs past it and still passes.
- List the unsharded suite ahead of the shard, since a runner may pass an empty shard and an empty suite then reads green.

### The summary job

A required check waits on one name, and a shard's name changes with the count.

- Add one job that `needs` the shards, runs on `if: always()`, and fails unless `needs.<shards>.result` is `success` or a skip the deciding job ordered
- Never leave that job to be skipped itself, since GitHub lets a job a failed dependency skipped satisfy a required check
- Give it the name the ruleset already requires, and require no shard

## Artifacts

- Upload artifacts on `if: failure()` only. Set `retention-days: 7`.

## Bun stack

- Use `oven-sh/setup-bun@v2` with `bun-version: latest`.
- Install with `bun install --frozen-lockfile`.
- Cache Playwright browsers keyed on the Playwright version string, never a static key.
- Bound each Playwright install step, 10 minutes on the system packages and 5 on the browser. A stalled apt mirror hangs rather than fails, and an unbounded job waits out the six-hour default.
- Install the system packages through a script that kills and retries a stalled attempt, never a direct `install-deps` or `--with-deps`, since a bound alone turns the hang red.

## Commit-back

A workflow that pushes a regenerated file onto the pull request branch takes these on top of the setup above.

- Set the concurrency group on the ref so a newer push cancels the run committing onto a stale head.
- Set `HUSKY: 0` on the commit step when the runner lacks a tool a hook shells out to.
- Fail a template's first step while a path list still holds its placeholder, so an unfinished install fails loudly rather than never firing.

### What it commits

A commit-back push lands on a branch someone else reviews, so it carries only what the branch itself moved.

- Commit only a file a deterministic step regenerates from source, and only when this branch's change moved it.
- Report the diff instead when an outside input can move the file, such as a build-time count or a font.
- Run the diff check before the commit step, so an unchanged file pushes nothing.
- Skip a pull request from a fork with `github.event.pull_request.head.repo.full_name == github.repository`, since the default token cannot push to a fork's branch.

## Steps

- Keep an inline `run:` step to five lines and one guard that exits or writes an output. Move other branching, a loop, trap, or function to a script, which runs on a laptop and under shellcheck.
- Put the script at `scripts/<name>.sh`, or a `.ts` file for a Bun project, and call it after `actions/checkout`, since the runner holds no copy before that.
- Pass inputs as arguments or `env`, never spliced into the script text, so a branch name with a quote or `$(...)` in it cannot run.
- Keep `permissions` and secrets on the workflow step, with the script reading its token from `env`.
- Open the script with `set -e` at least, since the runner gives a `run:` step `bash -e` and a script called directly gets no flags.

## Comparison workflows and proof

Read `${CLAUDE_SKILL_DIR}/references/comparison.md` before writing a workflow that compares two commits, such as a performance run. Read `${CLAUDE_SKILL_DIR}/references/proof.md` before proving any workflow change, since nobody can delete a test pull request and a hand-started workflow runs only from the default branch.

## Template

Load `${CLAUDE_SKILL_DIR}/references/workflows.md` for the base workflow template. Adapt it to the project's stack, test commands, and build output. Add or remove jobs as needed. The template already carries the folded shape, and the split beside it applies once the granularity rule above calls for it.

Read `${CLAUDE_SKILL_DIR}/references/adopted.md` only when extending this guidance or arguing against a rule in it. It records which external sources were adopted, which declined, and why.

## Validation

Before responding, verify:

- `workflow_dispatch` is present alongside the primary trigger, and absent from a commit-back workflow.
- The top-level `permissions` reads `contents: read`, and every write scope sits on a job.
- All actions pinned to major version tags, no `@latest` or `@main`.
- A new pipeline folds static, unit, and build into one job, and a gate a run log put past two minutes gives them no `needs` so they run in parallel.
- Every name in a `needs` matches a job declared in the same file. The E2E shards name the artifact producer, the summary job names the shards, and release and deploy name the summary job.

### Artifacts, names, and deploys

Before responding, also verify:

- Artifacts upload on `if: failure()` only with `retention-days: 7`, under a name carrying the shard where shards upload.
- Job names use emoji + title format.
- Every job runs on `ubuntu-latest`, except one that targets a platform the project states and runs a layer that differs by platform, or a browser job pinned under the runner image pin rules.
- Deploy, publish, and release jobs carry a placeholder step and a named handoff, never a guessed deploy command.
- Bun projects use `oven-sh/setup-bun@v2` with `bun install --frozen-lockfile`.

### Shards

Before responding, also verify:

- The summary job runs on `if: always()`, passes on `success` or on a skip the deciding job ordered, and is the one E2E name a ruleset requires.
- The shard list runs from one to the total, with no gap.
- A slow job that can be skipped lists what is safe rather than what must run, and the required job fails when the deciding job, or any job the slow one needs, did not succeed.

### Commit-back

Before responding on a commit-back workflow, also verify:

- The job skips a fork's pull request, diffs before it commits, and never pushes to the trunk.

### Pinned runners

Before responding, also verify:

- Every pinned `runs-on` carries a comment naming the lagging tool, the version that lifts the pin, and the instruction to return to `ubuntu-latest`.

### Steps

Before responding, also verify:

- No `run:` step passes five lines or carries more than one exit-or-output guard, a loop, a trap, or a function. A step that does calls a script, with its inputs as arguments or `env`.
- Every Playwright install step carries `timeout-minutes`, and the system packages install through a retried script.
