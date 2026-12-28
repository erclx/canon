---
title: Orchestrator hand launch
description: The saved choice of where each role runs and what a spoken ask does to it, then the prompts queue `canon dispatch prompts` owns when the operator launches sessions by hand, with the calls that fill and clear it, the shape the verb writes, and how a launch is recorded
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

`.canon/dispatch/launch.md` at the main worktree root saves which roles the operator starts by hand and which sessions stay open. Read it on invocation and before each launch. It is personal, since it rests on one person's accounts and desktop, so a teammate's checkout holds its own.

```markdown
# Launch

Builders: by hand
Planner: background, kept open
Code reviewer: background, shared by the wave
UI reviewer: background, shared by the wave
```

The first of these that names a route decides where a row runs. When none does, it runs in the background, and nobody is asked.

1. The row's `Launch` cell, when it is marked `(operator)`
2. The role's line in this file
3. The route in an unmarked cell, which is this session's own pick

Each line of the file opens on `by hand` or `background`, and says after a comma what stays open.

- Take a row's route from this file when recording its pick, so the board shows where the row will run
- `shared by the wave` gives either reviewer one session per wave, per `orchestrator-reviewer-launch.md`. Without it each pull request takes its own.
- `kept open` sends later rows to one planner, per `orchestrator-planner-reuse.md`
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
| "Launched"                                 | Matches queued rows to live sessions, records and promotes each match, and names the rest              |
| "Merge wave 2 when ready"                  | Takes a grant for that wave's rows, per `### A grant naming a wave` in `orchestrator-output.md`        |
| "Merge wave 2 when ready, and the release" | Takes the same grant and adds the release, merged last                                                 |
| "Wave 2 all in background"                 | Starts that wave's remaining rows in the background, and leaves the file alone                         |

The word reaches only what the operator can settle, and a match rests on a live session.

- "Launch wave 2" clears the wait for the operator, never a dependency, so a row behind an unmerged one stays held
- On "Launched", read `canon dispatch prompts list --json` against `canon sessions list --json`, matching a worker row by its branch and any other by its `Name:` line
- On a `Name:` miss, list the unmatched live sessions beside the row and ask which is which, since a session started in the desktop app carries a title of its own
- Keep a row queued and name it in the reply once the operator says its session never started
- An unattended run leaves a `by hand` row waiting and reports it, unless the operator said background for that run

### Move a row between the two

Only a row not yet started moves. One already building stays where it runs, whatever the ask covers.

- To the background, first run `canon dispatch prompts rm <task> --role worker --json`, so the row cannot start twice
- Then run `canon tasks launch` with `--route background --override`, and dispatch the row
- To a hand launch, run `canon tasks launch` with `--route hand --override`, then queue the prompt as below

## The prompts queue

Queue every prompt the operator will paste through `canon dispatch prompts`, which owns one file at `.canon/dispatch/prompts.md`. Never write or edit that file yourself.

- The verb replaces a task and role already queued, or one plan's row on a split task, so a retried call lands once
- It refuses `malformed` on a hand edit that broke the shape rather than writing over it
- The operator opens the file, opens each session in the repository root, and pastes one fence per session
- Every `add` reads the claim on each worker branch, refusing `claimed` for a new row and dropping a queued one already launched, so a stale prompt never reaches the next paste

## Queue a prompt

Run one `add` per session, with the model and effort the launch rules pick:

```bash
canon dispatch prompts add <task> --role worker --model <model> --effort <effort> --controller <sessionId> --json
```

- `--role worker` writes `/canon:auto-ship <plan>` from the plan the task links, and refuses `no-plan` for a task linking none
- `--role planner` writes the `role-planner` then `plan-change` command for the task
- `--role reviewer` and `--role ui-reviewer` take `--pr <number>` and write the `role-reviewer` command, then `review-pr` or `review-ui`. A code reviewer takes sibling facts as lines.
- `--line <text>` adds one context line, and repeats. Carry only what `### What the brief may carry` in `orchestrator-launch.md` allows, never the answer-slot default or another fact the plan states.
- `--merge-order <text>` writes the one lead line the file carries. The verb drops it while no two queued worker plans share a file, and says so in the record.

Branch on the record's `ok` and `reason` rather than the exit. Treat a `dropped` row as launched and run `canon tasks promote <stem>` for it, as `## Record a launch` states, and report a `claimUnread` branch as unverified. A `claimUnread` label is a plan-first row waiting on its plan, per `### A task with no plan`.

The `Controller:` line the verb writes replaces the background template's message clauses, which `role-worker` and `session-relay` already own. `auto-ship` Step 0 loads `role-worker`, so the fence needs nothing more.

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
- Clear it with `canon dispatch prompts rm --wave <n> --role <role> --json` once it is live, and record its sessionId on every row of the wave

### The shape the verb writes

An H1, then the optional merge-order line, then an H2 per task as `## <label>: <title>` and an H3 per role. Each H3 carries `Model:`, `Effort:`, and `Name:` lines and a `text` fence with the command at position zero, per `### Position zero` in `orchestrator-launch.md`. An empty queue reads `No prompts waiting.` and carries no lead line.

````markdown
# Dispatch prompts

Merge order: <label-a> first, then <label-b>.

## <label-b>: <title>

### Worker

Model: opus
Effort: high
Name: worker-<project>-<slug>

```text
/canon:auto-ship .canon/plans/feature-<slug>.md
Controller: <sessionId>
<branch-a> edits the section of <file> this plan leaves alone. Rebase over it when told.
```
````

### The session name

The `Name:` line is the name the background form passes to `-n` for the same row, so a hand-launched session reads in `claude agents` the way a background one does.

- The operator starts the session with `claude -n "<name>"`, or runs `/rename <name>` in a session already open
- Never add the rename to the fence, since a pasted prompt runs as one message and a `/rename` line after the command never runs
- A worker takes its plan's slug, a planner or plan-first worker the task stem past its label, and a reviewer its pull request number or `wave<n>`
- A row an older binary queued carries no `Name:` line and still reads as valid

## Record a launch

Start the watch in `orchestrator-watch.md` when a wave queues a worker prompt, if it is not running already. On the pass where a session first holds a queued worker row's branch, it prints `LAUNCHED <label> -> <name> [<id>]`.

On that line, or on the operator's word that a session launched, check it as `### Check what it runs at` states, then clear the row and promote it:

```bash
canon dispatch prompts rm <task> --role worker --json
canon tasks promote <stem>
```

The promote is the same call a background launch makes, and nothing else moves a hand-launched row out of `## Up next` into `## In flight`. A planner or reviewer row takes no branch the watch can match, so it stays on the operator's word, then `rm` with its role.

- On a split task, pass `--plan <path>` to `rm` so the other rows stay queued, reading the slug off the launched session's name, and promote on the first launch alone
- The promote carries the model and effort from the row's `Launch` cell into its `Session` cell, so write that cell with `--route hand` when the prompt is queued
- `rm` answers `ok` with nothing removed for a row no longer queued, so a second clear is harmless
- Once a worker's pull request opens, queue `--role reviewer` for that row alone, since the worker's prompt is already gone. A wave with a shared reviewer queues none.

### Check what it runs at

A session started by hand can run at the wrong model or effort, and nothing else shows it. Before the promote, which drops the `Launch` cell, read `model` and `effort` on the session's row in `canon sessions list --session <sessionId> --json` and compare both with that cell.

- The cell names a family, so `opus` matches `claude-opus-5-6` and any other version of it. An effort matches only itself.
- On a mismatch, tell the operator the session's name, what it runs at, and the pick
- Name the command to type in that session, `/model` or `/effort`, and say to confirm the pick with `s`. A name typed after either command also saves the default for new sessions.
- Promote the row either way and change nothing in the session, since the operator may have chosen it on purpose

A null is not a mismatch. A session with no reply yet reads both as null, so promote the row and compare on your next turn against the pick its `Session` cell now carries. When either is still null after a reply, say it could not be read.

## Reporting the queue

Report the file in the turn that queues to it by its path, then one line per row naming its label and the roles it carries, read from `canon dispatch prompts list --json`. Paste no fence into the reply, since the operator copies from the file and a second copy in chat goes stale at the next `add`.
