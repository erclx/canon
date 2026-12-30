---
title: Orchestrator planning wait
description: How the orchestrator waits in the background on a row whose plan a planner is still writing, through canon tasks launchable, and how it branches on the record the wait ends on
---

A row whose plan a planner is still writing has nothing to dispatch yet. Run the wait in the background rather than grepping the task file on a loop, and act on the wake:

```bash
canon tasks launchable <task> --wait --json
```

The verb resolves the task's `Plan:` line and runs the `plan-answers` gate on the plan it names, re-reading every 30 seconds for up to 1800 seconds by default. It keys on the line rather than the plan file. A planner links a plan only after it validates, so a half-written plan never wakes the loop.

Two steps come before the first wait.

- Record the planner on each task it took through `canon tasks session <planner-id> <task> --json`, the way a worker is recorded, so the reap below reaches it
- Arm one wait per task when a planner took several rows, since each plan links on its own and a single wait wakes on the first

## Branch on the record

Branch on the record's `reason` rather than on the exit code, which a shell function wrapping `canon` can flatten to zero.

- `launchable`: the plan waits on nobody, so stop its planner and run `${CLAUDE_SKILL_DIR}/references/orchestrator-dispatch.md` from the candidate on, since the wait reads no branch or conflict check
  - Run `canon sessions reap <task> --json` ahead of dispatch, while the planner is the only session the task records
  - A planner `orchestrator-planner-reuse.md` holds for a row it is already recorded on reads `open-task`. Pass `--keep <sessionId>` for one not yet recorded there.
- `timeout`: read `plan` and `open` off the last reading, then act on which one held the row
  - No `plan` means nothing was linked in time, so check the planner is still live and re-arm the wait
  - A non-empty `open` names the questions holding the row, so report each label and reason to the operator, then re-arm the wait
- `several-plans`: run `canon tasks split <task> --json`. When the operator asked for one row, queue a worker per plan, per `${CLAUDE_SKILL_DIR}/references/orchestrator-hand-launch.md`.
  - On `fan-in`, leave the task whole and dispatch the set per `${CLAUDE_SKILL_DIR}/../plan-change/references/batches.md`
  - Settle what the record leaves open, being each outcome under `unplaced`, each number under `issues`, each row under `waiting`, and each `board.next` command
  - Write each new row's Launch cell with `canon tasks launch`, then run the wait again on the row to dispatch first
- Any other refusal, such as `archived` or `no-match`, means the row cannot launch as it stands, so name the reason and fall back to the human

A one-shot read without `--wait` reports `reason: unlinked`, `open`, or `launchable` at once. It suits a pass that only needs the row's state now.
