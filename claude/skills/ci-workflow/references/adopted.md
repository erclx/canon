---
title: Adopted and declined
description: Which external sources on pipeline structure this skill adopted, which it declined, and why, so a later session extends the position instead of re-deriving it
---

# Adopted and declined

External sources were read and filtered rather than imported. This file is the record, and a later session extending the skill adds to it rather than re-arguing an item settled here.

It covers the sharding, summary job, slow job, hand-started workflow, and proof rules. The rest of the body predates it and cites nothing yet.

## Adopted for where a suite runs

[Fowler, Continuous Integration](https://martinfowler.com/articles/continuousIntegration.html) keeps the commit build quick, since "The commit build is the one that has to be done quickly", and sends slower suites to later stages, where "Additional machines can run further testing routines on the build that take longer to do".

Adopted as end to end in its own job, behind the build alone and split across machines. What a push runs is `test-craft`'s half of the same source.

## Adopted for sharding

The two runners split a suite differently, which is why the body asks for the split unit before a count.

- [Playwright, Sharding](https://playwright.dev/docs/test-sharding): "Without the fullyParallel setting, Playwright Test defaults to file-level granularity, meaning entire test files are assigned to shards"
- [Vitest, Improving performance](https://vitest.dev/guide/improving-performance): "Vitest splits your test files, not your test cases, into shards"
- [GitHub, Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax): with `fail-fast` on, its default, "GitHub will cancel all in-progress and queued jobs in the matrix if any job in the matrix fails"

House choice: two shards to start and about three minutes for the slowest shard as the trigger to raise the count, since a fresh scaffold has a handful of specs and each shard repeats checkout, install, and the browser install.

## Adopted for the summary job

Each source settles one half of why the job runs always and reads the result itself.

- [GitHub, Troubleshooting required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks): the dependent job "is skipped and may not block merging", so "Use always() with needs for required checks that depend on other jobs."
- [GitHub, Contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts): `needs.<job_id>.result` takes "success, failure, cancelled, or skipped", so the job accepts `success`, or a `skipped` the deciding job ordered, rather than listing the failing values

## Adopted for second platform timing

[Fowler, Continuous Integration](https://martinfowler.com/articles/continuousIntegration.html) backs slow tests after the merge, with "Since the secondary build may be much slower, it may not run after every commit". The same page asks that a later failure lead to "new tests in the commit build that would have caught the bug", which is why a trunk fault earns a unit test.

House choice: unit tests alone hold the pull request on the second platform, and slow ones stay on it where they finish within the Linux time.

## Adopted for skipping a slow job

[GitHub, Troubleshooting required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks) says a job skipped by a conditional "reports "Success"", so the required job always runs and reads the deciding job's answer rather than trusting the skip.

House choice: a list of safe files rather than of tested ones, and a manifest differing in its version alone counted as safe, since a release pull request is the case that keeps coming back.

## Adopted for a hand-started workflow

Two GitHub pages give the limit and the way around it.

- [GitHub, Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows): `workflow_dispatch` "will only trigger a workflow run if the workflow file exists on the default branch"
- [GitHub, Workflows](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflows): GitHub looks for "workflow files that are present in the associated commit SHA or Git ref of the event", so a push runs its own branch's file

House choice: the comparison shape, from a web app whose first design took 18.5 minutes for one round and whose proof took hand-edited pushes.

## Adopted for proving without a test pull request

GitHub's pages settle what each step leaves behind and what it costs.

- [GitHub, Removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository): "GitHub Support won't remove non-sensitive data", so a test pull request stays
- [GitHub, Deleting a workflow run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/delete-a-workflow-run): "You can delete a workflow run that has been completed, or is more than two weeks old", so a throwaway branch leaves nothing
- [GitHub, Billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage): "The cost of eligible runner usage draws from the included compute usage", so a private scratch repository spends minutes
- `gh repo delete --help`: "Deletion requires authorization with the `delete_repo` scope", so the operator grants it

Two more settle what the scratch repository holds.

- [GitHub, Secrets](https://docs.github.com/en/actions/concepts/security/secrets): "Secrets are variables that you create to use in GitHub Actions workflows in an organization, repository, or repository environment", so a copied repository starts with none
- [GitHub, Duplicating a repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/duplicating-a-repository): "you must create the new repository" before a push to it, so the copy is made first

House choice: the order itself, cheapest and least visible step first.

## Declined

Each item below stays out for the reason given.

- **A merged report job.** Playwright merges blob reports from every shard into one. Each shard's own report answers which spec failed, and a merge job adds a second aggregate beside the summary.
- **A path filter on the workflow.** It is the shortest way to skip a run, and GitHub says the "Associated checks stay in a "Pending" state and block merging", so a required check never reports.
- **Requiring each shard.** GitHub can require every shard by name, and a shard's name carries the count, so raising it leaves the ruleset waiting on a name that never reports again.
- **Vitest's `--shard` by default.** It splits an even file count with no regard to duration, so a suite with a few long files gains less than the count suggests.
- **How a comparison measures.** Rounds, noise runs, and medians run inside the job, which this skill's requirement keeps out.
