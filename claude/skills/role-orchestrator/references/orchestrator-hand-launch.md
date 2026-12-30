---
title: Orchestrator hand launch
description: The saved choice of where each role runs and what a spoken ask does to it, then the prompts queue `canon dispatch prompts` owns when the operator launches sessions by hand, with the calls that fill it, and the shape the verb writes
---

Run this to settle where a role's sessions start, and when the operator launches them by hand rather than through `claude --bg`. The rules every launch shares stay in `orchestrator-launch.md`.

# Hand launch

## Contents

- [Where each role runs](#where-each-role-runs)
- [The prompts queue](#the-prompts-queue)
- [Queue a prompt](#queue-a-prompt)
- [Record a launch](#record-a-launch)
- [Reporting the queue](#reporting-the-queue)

## Where each role runs

`.canon/dispatch/launch.md` at the main worktree root saves which roles the operator starts by hand, which sessions stay open, a role's model, and the lines every prompt carries. Read it on invocation and before each launch. It is personal, since it rests on one person's accounts and desktop, so a teammate's checkout holds its own.

The first of these that names a route decides where a row runs. When none does, it runs in the background, and nobody is asked.

1. The row's `Launch` cell, when it is marked `(operator)`
2. The role's line in this file
3. The route in an unmarked cell, which is this session's own pick

Read `${CLAUDE_SKILL_DIR}/references/orchestrator-saved-launch.md` before writing the file, for its layout, what each part means, and the `canon dispatch prompts refresh` call a changed line owes.

- Take a row's route from this file when recording its pick, so the board shows where the row will run
- Write the file only on the operator's word, through the main-root route `session-worktree` states, and never into the session map. The file wins where an older map differs.

### A spoken change

A change the operator speaks covers the wave it names and leaves the file as it is. "From now on", or any words making it the default, rewrites the file. Say in the reply which of the two happened.

- Store a worker's or planner's change on its row, through `canon tasks launch` with `--route` and `--override`
- On a rewrite, record the new route on every row not yet started, since a marked cell would otherwise keep the old one
- Hold a reviewer's change in this session, since no row stores one, and carry it to the map while its wave is live

### What each ask does

Each short ask reads one way, so the operator names the wave and nothing else.

| The operator says                          | What this session does                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| "Launch wave 2"                            | Clears the operator's hold, runs the dispatch checks, and queues or starts each row by the order above |
| "Launched"                                 | Runs `canon dispatch launched`, which records and moves each builder it finds, and names the rest      |
| "Merge wave 2 when ready"                  | Takes a grant for that wave's rows, per `### A grant naming a wave` in `orchestrator-output.md`        |
| "Merge wave 2 when ready, and the release" | Takes the same grant and adds the release, merged last                                                 |
| "Wave 2 all in background"                 | Starts that wave's remaining rows in the background, and leaves the file alone                         |

The word reaches only what the operator can settle, and a match rests on a live session.

- "Launch wave 2" clears the wait for the operator, never a dependency, so a row behind an unmerged one stays held
- On "Launched", run `canon dispatch launched --json` as `orchestrator-launch-record.md` states, then match a planner, reviewer, or review fixer row to a live session by its `Name:` line
- For a row nothing matches, list the unmatched live sessions beside it and ask which is which
- Keep a row queued and name it in the reply once the operator says its session never started
- An unattended run leaves a `by hand` row waiting and reports it, unless the operator said background for that run

### Move a row between the two

Only a row not yet started moves. One already building stays where it runs, whatever the ask covers.

- To the background, first run `canon tasks launch` with `--route background --override`
- Then run `canon dispatch builders <task> --json`, which starts the queued prompt and clears it, per `orchestrator-start-builders.md`
- To a hand launch, run `canon tasks launch` with `--route hand --override`, then queue the prompt as below

## The prompts queue

Queue every prompt the operator will paste through `canon dispatch prompts`, which owns one file at `.canon/dispatch/prompts.md`. Never write or edit that file yourself.

- The verb replaces a task and role already queued, or one plan's row on a split task, so a retried call lands once
- It refuses `malformed` on a hand edit that broke the shape rather than writing over it
- The operator opens the file, opens each session in the repository root, and pastes one fence per session
- Every `add` reads the claim on each worker branch, refusing `claimed` for a new row and dropping a queued one already launched, so a stale prompt never reaches the next paste

## Queue a prompt

Run one `add` per session, with the model and effort the launch rules pick. A judge's call is in `orchestrator-design-launch.md`, and a review fixer's, which names pull requests in place of a task, in `orchestrator-fix-launch.md`.

```bash
canon dispatch prompts add <task> --role worker --model <model> --effort <effort> --controller <sessionId> --json
```

- `--role worker` writes `/canon:auto-ship <plan>` from the plan the task links, and refuses `no-plan` for a task linking none
- `--role planner` writes the `role-planner` then `plan-change` command for the task. For a planner kept open, pass `--shared` in place of the task, per `orchestrator-planner-reuse.md`.
- `--role reviewer` or `ui-reviewer` takes `--pr <number>` and runs `review-pr` or `review-ui`, with sibling facts as lines for a code reviewer
- `--line <text>` adds one context line, and repeats. Carry only what `### What the brief may carry` in `orchestrator-launch.md` allows, never a plan fact or a line `add` fills in itself.
- `--merge-order <text>` writes the one lead line the file carries. The verb drops it while no two queued worker plans share a file, and says so in the record.

Branch on the record's `ok` and `reason` rather than the exit. A `dropped` row has launched, so run `canon dispatch launched --json`, which records its builder and moves the row, never a promote by hand. Report a `claimUnread` branch as unverified. A `claimUnread` label is a plan-first row waiting on its plan, per `### A task with no plan`.

The `Controller:` line the verb writes replaces the background template's message clauses, which `role-worker` and `session-relay` already own. A judge's fence keeps those clauses, since its brief matches the background one word for word. `auto-ship` Step 0 loads `role-worker`, so the fence needs nothing more.

### What the verb fills in

`add` writes two parts of a fence itself, and updates both in every queued prompt each time it runs.

- A worker prompt names, after `Controller:`, each file its plan lists that `main` changed since the commit the plan was measured against
- It reads `main` as last fetched, so run `git fetch` first. After a merge, fetch and run `canon dispatch prompts refresh`.
- A plan under `driftUnread` was not compared, so check its files yourself. `no-commit` means its `## Constraints` opens on no `Measured against` line.
- Every prompt ends on the lines `launch.md` saves for its role

### A task with no plan

Queue a plan-and-build launch from `orchestrator-plan-build-launch.md` as a worker row carrying `--plan-first`, so the queue's claim check and launch record cover it too.

- The row writes `/canon:auto-ship --plan-first .canon/tasks/<stem>.md` for a task linking no plan
- The verb refuses `bad-input` for a task already linking one, which takes the plain worker form
- Add `--any-size`, which the verb writes after the task path, only when `## The arguments after the task` in that runbook passes it
- The row carries no branch until its session links a plan, so the record names it by label under `claimUnread`
- The watch matches the row only once the plan lands, so record its launch the same way from then on

### A task split into several plans

A task linking one plan per slice takes one worker row per plan, since each plan is its own branch and pull request. Run one `add` per plan, naming it:

```bash
canon dispatch prompts add <task> --role worker --plan <path> --model <model> --effort <effort> --controller <sessionId> --json
```

- `--plan` takes a path or a slug, and refuses `no-plan` for a plan the task does not link
- Without it the verb refuses `no-plan` and lists the linked plans, since a guess launches the wrong branch
- The rows sit under one task heading, told apart by the plan in the fence and the slug in `Name:`
- A reviewer row stays one per task, so clear the first slice's before queuing the next one's

### A reviewer shared by the wave

A shared reviewer of either kind is queued when the wave launches, before any pull request exists, so every hand prompt sits in the one file.

```bash
canon dispatch prompts add --wave <n> --role <reviewer|ui-reviewer> --model <model> --effort <effort> --controller <sessionId> --json
```

- The row takes no task and no `--pr`, and sits under its own `## wave-<n>` heading
- The session waits for messages, so hand it each pull request as `orchestrator-reviewer-launch.md` states, and start no second reviewer when the first one opens
- Clear it with `canon dispatch prompts rm --wave <n> --role <role> --json` once it is live, and record its sessionId on every row of the wave with `canon tasks session`

### The shape the verb writes

An H1, then the optional merge-order line, then an H2 per task as `## <label>: <title>` and an H3 per role. Each H3 carries `Model:`, `Effort:`, and `Name:` lines and a `text` fence with the command at position zero, per `### Position zero` in `orchestrator-launch.md`.

- `Saved lines:` counts how many of the fence's last lines came from `launch.md`, then a checksum of them, and is left out when none did
- An empty queue reads `No prompts waiting.` and carries no lead line

````markdown
# Dispatch prompts

Merge order: <label-a> first, then <label-b>.

## <label-b>: <title>

### Worker

Model: opus
Effort: high
Name: worker-<project>-<slug>
Saved lines: 1 <checksum>

```text
/canon:auto-ship .canon/plans/feature-<slug>.md
Controller: <sessionId>
Main changed these files of the plan since it was written, so read them as they are now: <file>.
<branch-a> edits the section of <file> this plan leaves alone. Rebase over it when told.
Do not wait on the macOS tests.
```
````

### The session name

The `Name:` line is the name the background form passes to `-n` for the same row, so a hand-launched session reads in `claude agents` the way a background one does.

- The operator starts the session with `claude -n "<name>"`, or runs `/rename <name>` in a session already open
- Never add the rename to the fence, since a pasted prompt runs as one message and a `/rename` line after the command never runs
- A worker takes its plan's slug, and a planner or plan-first worker the task stem past its label
- A shared planner takes `talk`, a reviewer its pull request number or `wave<n>`, and a review fixer `fix-` and its numbers
- A row an older binary queued carries no `Name:` line and still reads as valid

## Record a launch

Two things are owed when the prompt is queued, before any session starts.

- Start the watch in `orchestrator-watch.md` when a wave queues a worker prompt, if it is not running already
- Write the row's `Launch` cell with `--route hand`, since the promote carries its model and effort into the `Session` cell

Once a session starts, read `${CLAUDE_SKILL_DIR}/references/orchestrator-launch-record.md` for the call that records it, and what its record leaves to do.

## Reporting the queue

Report the file in the turn that queues to it by its path, then one line per row naming its label and the roles it carries, read from `canon dispatch prompts list --json`. Paste no fence into the reply unless the operator says to write it in the chat, since the operator copies from the file and a second copy in chat goes stale at the next `add`.
