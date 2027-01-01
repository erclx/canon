---
title: Orchestrator planner reuse
description: How one planner takes more than one row, being the batch launch that hands it several task files and asks for one plan per task, how that differs from a bundle row, when a live planner takes a further row, how a closed session is reopened, and the fan-in offer for a row too big for one worker
---

Run this at any of the moments below. The rules every launch shares stay in `orchestrator-launch.md`.

- Before handing a planner more than one row, whether several go to one planner at launch, on this session's judgment or the operator's ask, or a further row goes back to a live one
- When the operator wants a closed planner or reviewer back
- When a landed plan reads too big for one worker

# Planner reuse

## Several rows in one launch

The brief names every task file and asks for one plan file per task, or per bundle the operator agrees to, so the session reads the shared code once.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "planner-<project>-<batch-slug>" "Run /canon:role-planner, then offer the bundles its several-rows page describes, then one /canon:plan-change call naming every plan file for the tasks below, writing one plan file per task or agreed bundle in the order listed, or as that page orders them while an offer is unanswered, and linking it before starting the next: <task-1> <task-2>. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Message it once per three plans and on the last one, carrying each path and what its task file got wrong, and message it again if you stop on a question."
```

`<batch-slug>` names the shared surface, since the planning wait keys on each task and nothing matches a planner's name to a row. The other placeholders resolve as in the single-row shape of `orchestrator-launch.md`. End the prompt with what `canon dispatch lines --role planner` prints.

## What stays per row

A batch shares the planner and nothing downstream of it.

- This is not a bundle row. Each task keeps its own plan file, branch, pull request, and planning wait, until the operator agrees to a bundle.
- A bundle row is one plan the operator agreed to, per `### Bundle rows` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`
- Arm one wait per task, per `orchestrator-planning-wait.md`
- A flaky row inside the batch keeps the order `### A flaky row` in `orchestrator-launch.md` states, so the brief puts `/canon:plan-groundwork <task>` ahead of that task's plan

### Passing on a bundle offer

A batch planner offers the rows that could ship together before its first plan, and only the operator can agree to it.

- Put its question to the operator, and send the answer back under the `Answer at:` line `canon:session-relay` states
- On a yes, fold the other rows into the lead the planner names once the bundle's plan is linked, per `### Folding a filed row` in `${CLAUDE_SKILL_DIR}/references/orchestrator-filing.md`
- When the operator is away, tell the planner so. One whose every row sits in an offered group has ended its turn on the offer, and that message starts it planning each row apart.

## A row too big for one worker

A row whose measured scope passes 150 files is too big for one worker, the bound being the largest member one measured sweep built in one session, at 151 files. Offer the operator a fan-in rather than waiting to be asked for one.

A filed row carries no extent, so the count first exists in the plan its planner lands. Read it there, from the paths under `## Files to touch`, or from the measured count the plan records when that list names a set rather than each path.

- Hold that plan's build dispatch while the offer waits, since a worker launched on it builds the row the fan-in would replace
- Put the offer under `Decisions:` in the report, naming the member count, each member's folders and file count, and the integrator
- Split by folder so no two members share a file where the tree allows, and keep each member at or under the bound
- On the operator's word, brief the planner to plan it as a fan-in set, one plan per member and one for the integrator, per `## Fan-in` in `${CLAUDE_SKILL_DIR}/../plan-change/references/batches.md`
- Launch the members together and hold the integrator until `plan-answers` reads it launchable

## An attended row

Under the attended run of `orchestrator-unattended.md`, a row to plan goes to a live talk planner first, naming the row back to it, and to a cold planner only when no talk planner is open. With `kept open` saved, `### A planner kept open` decides instead.

- Read `canon sessions list --json` for a live talk planner before launching a cold one
- Gate each landed plan through `canon tasks plan-answers <plan> --json`
- A `launchable` plan joins the queue, and one with an `open` or `deferred` entry parks, its questions batched to the operator

## Bounds

Set no cap on how many rows a batch holds. The bound is finishing before a compaction, where `role-planner` stops and names the rows left unplanned. The talk launch takes no batch variant, since a talk planner already takes a further row when one is named back to it.

## Reusing a planner

A reused session pays the context load once and ages its picture of the tree, which is why the in-flight read sits on each row. One that compacts loses the reasoning behind its earlier plans unreported, so `role-planner` stops it when the operator ends it or a compaction nears.

- Reuse rows known at launch through the batch shape above
- Name a further row back to a live planner once it is running

The session that closed a groundwork track or an app drive is the default planner of the rows its record produced, talk session or not. Name each filed row back to it, since it holds the evidence and what the operator said about the row.

- Launch a cold planner for such a row only on a close message handing off with a reason `role-planner` states, or on the operator's ask
- Hold all planning of a row any other talk session has said by message it is planning, whether by a launch or by `plan-change` here, unless the operator asks for a cold planner

### A planner kept open

A `Planner` line reading `kept open` in `.canon/dispatch/launch.md` sends each row filed later to the live planner rather than to a cold one. Name it `planner-<project>-talk`, since it serves the whole project and not its first row.

- Before naming the next row back, read how full it is by the limit `### When a wave gets another` in `orchestrator-reviewer-launch.md` states
- Past that limit it finishes the rows it holds, and another starts with no question or warning to the operator
- A row filed while it is busy waits its turn, unless the operator wants it sooner
- Start a separate planner only when the operator asks for one. A line without `kept open` leaves planner launches as the rest of these pages state.
- It ends at that limit or when the operator closes it, and a merged row's reap passes `--keep` for it, per `orchestrator-refill.md`

### Start the kept-open planner

Start one when a row needs planning and none is live or queued. The planner line says where it runs.

- In the background, launch the talk shape in `orchestrator-talk-launch.md` under the name above, with the first row as its task. It leaves the question tool on, so the operator can answer there.
- By hand, queue the prompt below with the model and effort the launch rules pick. It names no row, so the operator can paste it at any time.

```bash
canon dispatch prompts add --shared --role planner --model <model> --effort <effort> --controller <sessionId> --json
```

A planner started by hand messages this session once it is ready, so nobody has to say it launched.

- Hold every row filed before that message and queue no second planner. A `shared: true` row in `canon dispatch prompts list --json` means one is already waiting.
- On the message, record the planner's sessionId and run `## Check what it runs at` in `orchestrator-launch-record.md`, while the queued row still holds the pick
- Then run `canon dispatch prompts rm --shared --json` and send the planner the held rows by message
- Address the planner by that id and never by name, since a full planner finishing its rows and the one after it carry the same name
- Read `canon sessions list --json` for the id before each later row. When the operator closed that session, start a new one rather than messaging it.

## Reopening a closed session

A planner or reviewer the operator wants back comes through one command, never through a `claude --resume` typed here, since a wrong option there starts a copy sharing the original's transcript and write scope. The session keeps its id, so each task naming it stays right.

```bash
canon sessions reopen <name> "<instructions>" --json
```

Open the instructions on what merged or changed since it closed, then the work it is back for. It holds its old conversation and nothing of what came after.

- Pass no model or effort. A stopped session keeps its own and refuses either, and a removed one takes them from its log.
- On `live`, send the brief by message. A row carrying `stopped` waits on a usage limit, so it takes `orchestrator-limit-stops.md` instead.
- On `several`, run it again with the id the task's `Sessions:` line records
- On `no-settings`, pass the model and effort the launch rules pick for its role

### When it does not come back

A copy the command could not close can write over the original's work, so it is closed before anything else starts.

- On `copy-started`, read `copy.closed`, and run the two commands `message` gives when it is false
- On `launch-failed`, read `canon sessions list --json` for the id before trying again, since the session may have started
- On any other refusal, report its `message`. A fresh planner starts only on the operator's word, and a fresh reviewer per `orchestrator-handback.md`.
- On a CLI with no `reopen`, ask the operator to attach the session by name, then send the brief once the roster lists it live
