---
title: Orchestrator start builders
description: How to start queued builders in the background with canon dispatch builders, being the queue call that comes first, what each refusal asks for, how a plan-first row differs, and how to finish a launch that stopped partway
---

Run this once `orchestrator-dispatch.md` has cleared each row, to start one builder or a whole wave in the background. A talk launch keeps its own template in `orchestrator-talk-launch.md`, and a fix pass in `orchestrator-fix-launch.md`.

# Start builders

## Queue, then start

Queue each row as `orchestrator-hand-launch.md` states under `## Queue a prompt`, then name the rows in one call:

```bash
canon dispatch prompts add <task> --role worker --model <model> --effort <effort> --controller <sessionId> --json
canon dispatch builders <task> <task> --json
```

- It launches each prompt as queued, with the question tool off, and brings the lines `launch.md` saves up to date first
- The short `Controller:` line is enough, since `role-worker` reads it and owes the same messages the longer template asks for
- It records each session on its task, moves the row to `## In flight`, and clears the prompt, so run no `canon tasks session` or `canon tasks promote` after it
- A split task starts every plan it has queued, so queue only the ones to start now

A plan under `driftUnread` started without being compared with `main`, so check its files yourself.

The command reads each plan's answers and the claim on its branch. It cannot see a conflict between tracks or a wait on another row, so those checks in `orchestrator-dispatch.md` stay yours.

## A plan-first row

A row queued with `--plan-first` starts, is recorded, and moves to `## In flight` with the rest, reading `planning` until its plan is linked. Its session can still stop at the size of that plan, so put the row back on a stop, per `orchestrator-plan-build-launch.md`. It reads `inFlight: false` only when the board holds no row for it.

## When it refuses

Branch on `reason` rather than the exit code. On `held` nothing started, and `held` names every row that stopped the call with a reason of its own.

| Reason         | What to do                                                                   |
| -------------- | ---------------------------------------------------------------------------- |
| `no-prompt`    | Queue the row, then run the call again                                       |
| `no-plan`      | Fix the task's `Plan:` line, then queue the row again                        |
| `open-plan`    | Put the open question to the operator, and leave the row out until then      |
| `no-row`       | Place the row under `## Up next`                                             |
| `live`         | A session of that name already runs, so run `canon dispatch launched`        |
| `claimed`      | Read what holds the branch, as `orchestrator-dispatch.md` states             |
| `claim-unread` | Treat the branch as unverified, and hand the row over as that runbook states |

On `live` for a plan-first row, run `canon tasks session`, `canon tasks promote`, and then `canon dispatch prompts rm` instead, as its `message` spells out.

Leave a held row out to start the others now. No row starts beside a held one on its own.

## A launch that stopped partway

Some sessions already run here, so never repeat the call before reading the record. `started` names each builder that is up and recorded.

- `launch-failed`: `claude` printed no id, and the rows under `unstarted` are still queued. Call again for them only when the first one's name is absent from `canon sessions list --json`.
- `unrecorded`: the sessions under `left` run and were not fully written down. Run `canon dispatch launched --json`, which finishes the record from the queued prompt.
- A plan-first session under `left` matches only once it holds its branch, so run the three commands its `message` names
