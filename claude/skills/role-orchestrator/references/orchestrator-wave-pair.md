---
title: Orchestrator wave pair runbook
description: Running a wave's rows in order through one worker and one reviewer, being when the pair runs, the test each row passes, both launch shapes, the messages that move the wave between rows, and the context read that sizes the next wave
---

Read this when the operator asks for one worker and one reviewer across a wave, or when every row of a wave passes the test below and the pair is worth offering. Every other wave launches a fresh worker per row, and a fresh reviewer too unless `.canon/dispatch/launch.md` says the wave shares one, per `orchestrator-reviewer-launch.md`.

## Contents

- [When it runs](#when-it-runs)
- [The test](#the-test)
- [The launch](#the-launch)
- [The row loop](#the-row-loop)
- [The merge](#the-merge)
- [A failed job the branch fixes](#a-failed-job-the-branch-fixes)
- [The board](#the-board)
- [A row that leaves](#a-row-that-leaves)
- [A live wave that changes](#a-live-wave-that-changes)
- [The moved rows](#the-moved-rows)
- [The wave's end](#the-waves-end)
- [Releases](#releases)
- [A limit stop](#a-limit-stop)

## When it runs

Launch a pair only on the operator's word, for one wave. Offer it when every row passes the test, and say what it trades. The pair pays one cold start per wave instead of one per row, and gives up the cold read each row would otherwise get.

On one repository and one model, two waves of six rows merged this way with one review round or none on each pull request and no rebase. That is the evidence behind the shape, and it says nothing about another model.

## The test

Every row passes all three conditions before the pair launches.

- Its pull request would pass `### The batch test` in `orchestrator-review-dispatch.md`
- Its plan grades light or medium under `## Weight`
- Its pull request is not expected past about a thousand changed lines, a bound the operator set rather than a measured one

A failing row stays out of the pair and takes its own worker and reviewer. The rows build in turn, so two rows of one wave never hold each other, and `orchestrator-dispatch.md` still checks each row against the tracks outside the wave.

## The launch

Launch the reviewer first. It waits for its first pull request, so the worker's launch can carry the reviewer's `sessionId` from the start. A worker launched without that id has nobody to ask for a re-review after a first pass that found nothing, since no review message ever reached it.

End each prompt with what `canon dispatch lines` prints for `--role reviewer` or `--role worker`. Run the checks in `orchestrator-dispatch.md` on the first row before either launch. `<n>` is the wave's label, and every other placeholder resolves as in `orchestrator-launch.md`, with `<model>` and `<effort>` picked for the heaviest row.

### The reviewer's launch

The brief names no pull request, since none is open yet.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "reviewer-<project>-wave<n>" "Run /canon:role-reviewer. You are the wave reviewer for wave <n>. Wait for the controller to message you each pull request as it opens, with its number and the sessionId of the worker holding its branch, then run /canon:review-pr on that number. Report a pull request touching a contract another track consumes to the controller and leave it unreviewed. Review each pull request as a fresh change, and carry no reading of one into the next. Your controller is the session whose sessionId is <dispatcher-id>. Resolve each addressee's current name from its id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. When a pass posts under ## Review, message the worker to run review-address, carrying your own sessionId and the number, and send it to the controller instead when the worker does not resolve. When a pass posts ## Review closed, run canon pr lift <that number> --json with run_in_background and, on its wake, message the controller with the number, the heading, the count line, and the reason the verb returned, unless that reason names the UI review as still open. Always send it when the UI review has not started, since the controller starts one on your message. Message the controller again if you stop on a question."
```

### The worker's launch

List every row of the wave in build order, each with its stem and plan path.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "worker-<project>-wave<n>" "Run /canon:role-worker. You build wave <n> of the board, one row at a time, in this order:
1. <stem>, plan <plan>
2. <stem>, plan <plan>
This wave launch is the exception to the role's one-row lifetime. Treat each row as a fresh build under its own plan, and carry no assumption from one row's code into the next. For each row, start from current main and run /canon:auto-ship on its plan, which enters a new worktree and branch. When the pull request opens, message the controller with the row stem, the number, the branch, the head sha, the CI state, and every point you departed from the plan on. Your reviewer for every row is the session whose sessionId is <reviewer-id>. Run /canon:review-address when it messages you findings, and ask it for the re-review. Start the next row only once the controller messages you that the previous one merged, and never hold two rows at once. After the last row merges, message the controller that the wave is done. Your controller is the session whose sessionId is <dispatcher-id>. Resolve each addressee's current name from its id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Message the controller again if you stop on a question."
```

### The build chain reached from prose

This worker reaches `auto-ship` from prose on every row, where `### Position zero` in `orchestrator-launch.md` keeps it at the front of a launch because a prose ask may be refused. All twelve rows of the two measured waves built this way on one model.

A refusal is sticky inside a session, so never ask that worker again. Launch a fresh worker for the rows left, with the same reviewer id.

## The row loop

One row is in hand at a time, and each step below waits on the one before it.

1. The worker builds the row from current `main` through `auto-ship` and announces its pull request.
2. Run the proof check in `orchestrator-review-dispatch.md`, then hand the pull request to the wave reviewer with the message below.
3. The reviewer and the worker exchange findings and re-reviews directly.
4. Merge per the next section, then send the worker the merge message. It leaves the merged row's worktree and starts the next row from `main`, never from the last branch.

```plaintext
Review #<number>, row <stem>, as a fresh change. The worker holding its branch is the session whose sessionId is <worker-id>. <cross-branch facts and uncaptured paths, or nothing>
```

A pull request with a drivable box still takes a UI reviewer per `## The UI reviewer` in `orchestrator-review-dispatch.md`, the wave's shared one where `.canon/dispatch/launch.md` says so and its own otherwise, since the wave reviewer reads code alone.

## The merge

The operator grants each merge. Gate it as `### Gate the line on CI at the tip` in `orchestrator-output.md` states, then merge with `canon pr merge <number>` once this read returns `already-ready`:

```bash
canon pr lift <number> --check --json
```

- Never decide from `gh pr checks`, which reads neither the reviews nor the evidence
- A `clear` reason is a draft whose lift has not run, so wait for the reviewer's close message
- An `already-ready` reason proves the reviewer's close covers the head or carried to it, so a carried rebase owes no new close
- A `review-behind` reason is a push the close does not cover, so wait for the reviewer's close at the new head

Then send the worker the merge message. On the last row, say the wave has no row left instead of naming one.

```plaintext
#<number> merged at <merge-sha>. Next row: <stem>, plan <plan>. Start it from main at <base-sha>.
```

Run the checks in `orchestrator-dispatch.md` on the next row before sending, since the merge moved the tree its plan was read against.

## A failed job the branch fixes

An advisory failure does not hold a merge, with one exception. When a job outside the required set failed on an earlier head and the branch exists to fix it, merge only once that job passes at the current head. Merging sooner ships a fix nobody saw work.

Read the job's name in the same `--check` record. Under `running` it has not settled, and under `advisory` it failed again, so the fix goes back to the worker. `orchestrator-merge-order.md` names the same exception beside its rule on informational suites.

## The board

Record each row as it starts, never the whole wave at launch, so `## In flight` shows the one row being built.

```bash
canon tasks session <worker-id> <stem> --json
canon tasks session <reviewer-id> <stem> --json
canon tasks promote <stem> --json
```

Both ids go on every row's task. The reviewer's name carries no pull request number, so the task's `Sessions:` line is how the handback and the limit-stop pass find it.

## A row that leaves

A row found failing the test after launch leaves the wave's review and stays in its build. The wave reviewer usually finds it, since it reads the diff and reports a pull request touching a contract another track consumes rather than reviewing it.

- Launch a cold reviewer for its pull request from `orchestrator-reviewer-launch.md`
- Tell the wave reviewer to leave that number, and send the worker the cold reviewer's `sessionId` for that row alone
- Keep the worker, which carries on to the next row once this one merges

## A live wave that changes

A row joins a running wave, or the wave splits, only on the operator's word. A joining row passes the same test as the launch rows. Send the worker the whole list rather than the change to it:

```plaintext
Wave <n> is now these rows, in this order, replacing every earlier list: 1. <stem>, plan <plan>. 2. <stem>, plan <plan>. Build only from this list. Finish the row in hand first when it is still listed, and stop and tell me when it is not.
```

The worker builds from the latest list alone, so a row missing from it is dropped. The rows a split moves out wait for a later wave or take workers of their own.

## The moved rows

Rewrite the `Waiting on` cell of every row a change moved, through `canon tasks block`. A row dropped from the wave otherwise still reads as queued behind it, and the next sweep cannot tell that the reason is gone.

## The wave's end

The pair ends with its wave. The next wave launches a fresh worker and reviewer, whatever room the old ones have left, and nothing is checked mid wave.

Read both sessions before retiring them, off the two ids:

```bash
canon sessions list --json
```

- Report each row's `contextTokens` to the operator, beside the number of rows the pair took
- Divide the worker's reading by its rows for the cost per row, and cap the next wave at the rows that keep that cost under 600k in total
- Treat a `null` or an absent field as unread and say so, never as zero

The 600k is the operator's cap rather than a measured limit, so lower it for a model with a smaller window. The cost per row moved by about a third between the two measured waves, which is why each wave is sized from the last one.

## Releases

A release pull request merges only at the wave's end, on the operator's word. One opening mid wave is left alone and goes unreported until then, since merging it moves `main` under the row in hand for no gain. At the wave's end it follows `orchestrator-release.md`.

## A limit stop

A usage limit stops both sessions at once, often mid row. Send each one the resume message in `orchestrator-limit-stops.md` once. The worker's record is the plan of its current row, and the reviewer's is the pull request it was last handed. Neither needs a relaunch, and the wave goes on from the same row.
