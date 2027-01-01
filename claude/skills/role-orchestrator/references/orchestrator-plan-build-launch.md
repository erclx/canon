---
title: Orchestrator plan-and-build launch
description: The launch that hands a row to one session that writes its plan and then builds it through auto-ship --plan-first, the 5-file bound and weight stop with the --any-size override, the --stop-after-plan argument, the waiting message the session sends on an open call, which dispatch checks bind when no plan exists at launch, and how the row moves from launch to a stop
---

# Dispatch to plan and build a row

A row that reads small goes to one session that plans and builds it, rather than a planner and then a cold worker re-reading the same files. `auto-ship --plan-first` writes and links the plan before its first edit, and review stays a separate session.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "worker-<project>-<slug>" "/canon:auto-ship --plan-first <task>
Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Message it when the plan lands, carrying its path, and when the pull request opens, carrying the number, the branch, the head sha, the CI state, and every point you departed from the plan on, and message it again if you stop on a question."
```

`<task>` and `<slug>` resolve off the row the way the planning shape in `orchestrator-launch.md` resolves them, and the rest as its build shape does. Record the worker on its task as the build shape does, then promote the row per `## Where the row sits`. End the prompt with what `canon dispatch lines --role worker` prints.

A row queued with `--plan-first` starts through `canon dispatch builders` instead, per `orchestrator-start-builders.md`.

## The arguments after the task

Each argument goes after `<task>`, and the session reads them in the order below.

- `--stop-after-plan` ends the run once the plan is announced, for an operator who reads the plan before a build
- `--any-size` builds the plan whatever its file count and weight
  - Pass it whenever the operator asked for the row planned and built in one session
  - Leave it off a row this session routed here because it read small

## Reading a row as small

Judge the row from its task file, since no plan exists yet. A fix naming up to 5 files, with no finding of an open cause, reads small. The session's own test on the plan it writes is the check.

- It builds a plan touching 5 files or fewer whose weight is not heavy, and stops linked and unbuilt on either reading past that
- A question carrying a suggestion holds nothing, since a blank answer accepts it, and the plan announcement names each one the session executes

## Which checks bind here

None of the three checks in `orchestrator-dispatch.md` can run at launch, since each reads a plan. `### A row its intake holds` in `orchestrator-refill.md` does bind, since it reads the task.

- The plan-answer gate runs in the session on the plan it wrote
- The branch check runs in the session on the same plan, which stops on a claim or an unverified reading
- The conflict check runs on the announced plan, since its file list is the first this session can compare. Message the session to stop on a hold. It reads its messages before the worktree entry.
- A row reading `planning` states no files, so name it as unread rather than clear when another row is checked against it

### Where the row sits

Run `canon tasks promote <task>` once the worker is recorded, which moves the row from `## Needs a plan` straight to `## In flight`. Its Touches cell reads `planning`, then `building` with the file count once the session links its plan, and nobody types either word.

Put the row back when the session stops before it builds, since a row in flight claims a session is working on it:

| The stop                                              | Command                                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| A plan is linked, `--stop-after-plan` included        | `canon tasks place <task> --group up-next --waiting "<what it waits on>"`   |
| No plan, as when `canon tasks flight` reads `stopped` | `canon tasks place <task> --group needs-a-plan --waiting "<need and rank>"` |

Two rules hold whichever way the row goes:

- Write the Launch cell with `canon tasks launch` on a row put back under `## Up next`, since a row that skipped that group carries no pick
- Leave a row in flight when you answer a size stop with `/canon:auto-ship <plan>` at once, since that message starts the build. Promote it again if you had put it back.

### An open call

A question marked as needing the operator's call holds the session on `canon tasks launchable <task> --wait`, bounded at the verb's default of 1800 seconds. The session messages this controller with the open slot before the wait starts.

- Put the question to the operator and have the answer written in the plan's slot, which ends the wait on `launchable`
- A wait reading `timeout` stops the session with the plan linked, so relaunch onto the same task once the slot is answered
