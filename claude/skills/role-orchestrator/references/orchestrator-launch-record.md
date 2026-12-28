---
title: Orchestrator launch record
description: What to do once a session the operator launched by hand starts, being the watch line that names it, the check of the model and effort it runs at against the row's pick, and the calls that clear the queued prompt and promote the row
---

Run this when a session from the prompts queue starts. Queuing the prompt itself is in `orchestrator-hand-launch.md`.

# Launch record

## Clear the row and promote it

On the pass where a session first holds a queued worker row's branch, the watch prints `LAUNCHED <label> -> <name> [<id>]`.

On that line, or on the operator's word that a session launched, check it as `## Check what it runs at` states, then clear the row and promote it:

```bash
canon dispatch prompts rm <task> --role worker --json
canon tasks promote <stem>
```

The promote is the same call a background launch makes, and nothing else moves a hand-launched row out of `## Up next` into `## In flight`. A planner or reviewer row takes no branch the watch can match, so it stays on the operator's word, then `rm` with its role.

- A shared planner takes the same check, then clears with `rm --shared`, on its own ready message, per `orchestrator-planner-reuse.md`
- On a split task, pass `--plan <path>` to `rm` so the other rows stay queued, reading the slug off the launched session's name, and promote on the first launch alone
- `rm` answers `ok` with nothing removed for a row no longer queued, so a second clear is harmless
- Once a worker's pull request opens, queue `--role reviewer` for that row alone, since the worker's prompt is already gone. A wave with a shared reviewer queues none.

## Check what it runs at

A session started by hand can run at the wrong model or effort, and nothing else shows it. Read the pick off the queued row's `model` and `effort` in `canon dispatch prompts list --json` before `rm` clears it, then compare both with the session's row in `canon sessions list --session <sessionId> --json`.

- Never read the pick off the board, whose cells hold a worker's or planner's and lose it on a promote. A row `add` already dropped has no queued pick, so take its `Launch` cell.
- The pick names a family, so `opus` matches `claude-opus-5-6` and any other version of it. An effort matches only itself.
- On a mismatch, tell the operator the session's name, what it runs at, and the pick
- Name the command to type in that session, `/model` or `/effort`, and say to confirm the pick with `s`. A name typed after either command also saves the default for new sessions.
- Clear and promote the row either way and change nothing in the session, since the operator may have chosen it on purpose

A null is not a mismatch. A session with no reply yet reads both as null, so keep the pick you read, clear and promote the row, and compare on your next turn. When either is still null after a reply, say it could not be read.
