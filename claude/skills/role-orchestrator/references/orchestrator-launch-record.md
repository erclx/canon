---
title: Orchestrator launch record
description: What to do once a session the operator launched by hand starts, being the one call that records each builder and moves its row, what its record leaves to do, and the model and effort check
---

Run this when a session from the prompts queue starts. Queuing the prompt itself is in `orchestrator-hand-launch.md`.

# Launch record

## Record the builders

On the pass where a session first holds a queued worker row's branch, the watch prints `LAUNCHED <label> -> <name> [<id>]`. On that line, or on the operator's word that a session launched, run one call for every row at once:

```bash
canon dispatch launched --json
```

It matches each queued worker prompt to a live session, each hand-launch row whose prompt an `add` already dropped, and each later builder of a split task. A match goes on the task's `Sessions:` line, moves the row to `## In flight`, and clears the prompt. A second run is harmless.

### What the record leaves to do

Branch on the lists rather than the exit code.

- `several` holds a row more than one live session matches, left as it was. Ask the operator which one builds it, then record that one by hand as below.
- `waiting` holds a prompt no live session runs, which stays queued. A plan-first row waits here until its session enters the plan's branch.
- `left` comes with `unrecorded` and names a builder found and not written down. Fix the cause in its `message`, then run the call again.

### By hand

The command records builders alone. A session you match yourself takes three calls:

```bash
canon tasks session <sessionId> <task> --json
canon tasks promote <stem>
canon dispatch prompts rm <task> --role worker --json
```

- On a split task, pass `--plan <path>` to `rm` so the other rows stay queued, and promote on the first launch alone
- A planner or reviewer row stays on the operator's word, then takes `rm` with its role and no promote
- A shared planner clears with `rm --shared`, on its own ready message, per `orchestrator-planner-reuse.md`
- Once a worker's pull request opens, queue `--role reviewer` for that row alone. A wave with a shared reviewer queues none.

## Check what it runs at

A session started by hand can run at the wrong model or effort, and nothing else shows it. Each row under `launched` carries `picked`, `runs`, and `runsAsPicked`, and is recorded whatever they say, since the operator may have chosen it on purpose.

- On `false`, tell the operator the session's name, what it runs at, and the pick
- Name the command to type in that session, `/model` or `/effort`, and say to confirm the pick with `s`. A name typed after either command also saves the default for new sessions.
- On `null`, it has not replied yet. Compare `picked` with its row in `canon sessions list --session <sessionId> --json` on your next turn, and say so when either is still null after a reply.

For a planner or reviewer, read the pick off the queued row in `canon dispatch prompts list --json` before `rm` clears it, never off the board. The pick names a family, so `opus` matches any version of it, and an effort matches only itself.
