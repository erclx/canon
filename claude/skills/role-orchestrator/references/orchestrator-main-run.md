---
title: Orchestrator main run
description: How to read the runs a merge starts on main, what a red one owes the operator, and when a failing test becomes a row
---

# Reading the run on main

Part of `role-orchestrator`'s after-merge checklist. The session reads this file after every merge, whoever ran it. A pull request passes its checks against the `main` it was tested on, so two that pass apart can fail together.

A merge is settled once its runs have ended and you have read how. Until then, report it as merged with its run on `main` still going.

## The read

1. Find the runs the merge started. Take the full commit from the pull request, since `--commit` matches nothing on a short one.

   ```bash
   gh pr view <number> --json mergeCommit --jq .mergeCommit.oid
   gh run list --branch main --commit <sha> --json databaseId,workflowName,status,conclusion
   ```

   - Look again after a minute when none is listed yet
   - For several merges in one wave, read each merge's own runs, since a later merge can start fewer workflows and hide an earlier failure

2. Wait on each run with `gh run watch <id> --exit-status`, started with `run_in_background`. Keep launching, reviewing, and refilling meanwhile, since only the report on that merge waits.
3. On a failure, read `gh run view <id> --log-failed`. Tell the operator the job, the failing test, and the merge that started the run, with the cause the log shows and what you suggest.
4. Hold any merge that touches the failing area, and any release, with `canon pr hold <number>` until the operator answers. Other merges go on.
   - A wave run with `--release` can merge the release before these runs end. Tell the operator then that it shipped over a red `main`.

### When no run is listed

A second empty look has two meanings, so read which workflows start on a push to `main` before reporting either.

- When none does, or the merge changed only paths they skip, say that nothing is owed and move on
- When one should have started, tell the operator that its run is missing, since an absent run is no pass

## A rerun

Rerun a run once, with `gh run rerun <id> --failed`, when it was canceled, or when it failed before any test ran on a cause outside the code such as a network error. Then wait on it again.

- Send any other failure to step 3, a broken build and a second failed try included
- When a later merge canceled the run, read that merge's run of the same workflow instead, and name both merges it covers
- Report a pass on a rerun after a test failed as exactly that, never as clean. The failure still counts as one for that test.

## A test that failed twice

File a row for a test that has failed twice on `main`, however far apart, and never answer the second failure with a rerun alone. Plan it per `### A flaky row` in `orchestrator-launch.md`, which measures the cause before a fix is planned.

- On any failed test, look for an earlier failure in the logs of the runs `gh run list --branch main --status failure` lists
- A run that passed on a rerun leaves that list, so find those with `gh run list --branch main --limit 500 --json databaseId,attempt`, where `attempt` is above 1
- Read the first try of one with `gh run view <id> --attempt 1 --log-failed`
- Look for a live row on that test first, and add the new failure there with `canon tasks finding` when one exists
- Never put the failure down to a slow machine, since a real fault that fails now and then looks the same
