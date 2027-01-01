---
name: ci-workflow
description: Scope boundary for pipeline structure against job contents, and the reproducibility rules under it
---

# CI workflow requirement

## Gap

Without this skill, a session chains jobs with `needs` to express reading order rather than a data dependency, so the pipeline costs the sum of its jobs. The same session splits a one-minute gate into parallel jobs, each repaying setup, so the gate gets slower while reporting no earlier.

The rest surface as flakes or stalls:

- A moving action ref changes under the project, a static cache key serves a stale toolchain, artifacts never expire, and a broad default token grants unneeded writes
- A missing manual trigger leaves a run reproducible only by pushing a commit, and a hand-started workflow merges unproved, or is proven by test pull requests nobody can delete
- A Linux-only pin flags a supported macOS job, and a browser job red on a new runner image has no sanctioned way to hold
- A Playwright install calling apt directly hangs on a stalled mirror and, unbounded, holds the runner for six hours
- A sharded suite has no one check to require, and one a failed shard skipped satisfies the ruleset

Slow jobs cost the most when nothing says when they run:

- A second platform's slow tests run on every push, so each follow-up waits for them, and a matrix added to a required job renames its check and blocks every pull request
- A fault only the slow tests show reaches the trunk under green required checks, and a project that wants it stopped has nowhere to say so
- A change no slow test can see still runs all of them, and a hand-made skip leaves a required check pending forever or passes untested code

## Must

- A job is gated only on a data dependency or a cost that justifies the wait, and checks sharing setup stay in one job until a run log puts the gate past roughly two minutes
- A sharded required check reports through one summary job that fails on a skipped shard, unless the deciding job ordered the skip
- Every action is pinned to a tag that cannot cross a major version, every cache is keyed on the version of what it caches, and every Playwright install is bounded and retried
- Every workflow carries a manual trigger unless it commits back, its token defaults to read-only with write scope on the job that needs it, and artifact upload is bounded to failures and expires
- A job runs on Linux unless the project states a platform for a layer that differs by platform, and a browser job pins its image only with a comment naming the version that lifts the pin

A change is proven without leaving anything behind:

- A workflow change follows one stated order that opens no test pull request in the project's repository, and a scratch repository is made and deleted only on the operator's word

A slow job runs where it can find something:

- A second platform's unit tests hold a pull request, and its slow tests run after the merge and before a publish, unless they fit the Linux time or the project opts in to a full run before each merge
- A slow job is skipped only when every file a pull request changes is on a safe list, and its required check always runs and passes only on success or an ordered skip

## Must not

- Own what runs inside a job, or guess a deploy command. A deploy, publish, or release step gets its `needs` wiring and the inputs the caller fills in.
- Enumerate the job set as a fixed list

## Out of scope

- Secrets, environments, and deploy targets, which live in the repository settings
- The deploy setup on a host, which `deploy-app` owns
- CI systems other than GitHub Actions, which a separate skill would own
