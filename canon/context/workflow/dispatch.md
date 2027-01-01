---
title: Dispatch queue
description: The prompt queue behind canon dispatch prompts, the lines it fills in, and the commands that start builders and a reviewer, hand over a pull request, and record builders
---

# Dispatch queue

## Overview

Owns the queue of prompts an operator launches by hand or `canon dispatch builders` starts in the background, which the orchestrator fills before a wave, and the commands that run a wave's launches and handovers. The board, the plans, and the background dispatch sit in `canon/context/workflow/orchestration.md`.

## Layout

### `src/dispatch/`

Owns the queue behind `canon dispatch prompts`, one markdown file at `.canon/dispatch/prompts.md` that the dispatch commands alone write and the operator pastes from. It also reads the lines and the wave limit saved in `.canon/dispatch/launch.md`, which no command writes, and `canon dispatch lines` prints them for a background launch.

- A hand edit to either file that breaks its shape is refused, `malformed` or `malformed-launch`, since a guess could launch the wrong row or drop a wish
- Each write sorts the rows by their task's place in `priority.md`, with a row off the board last in the order queued. A board move alone changes nothing until the next `add`, `rm`, or `refresh`.
- A row is keyed by label and role, and a worker's by its plan too. A row with no task takes its own key, being a wave, a topic, pull requests, or the shared planner's command, so no task clears it.
- A worker row's branch comes from `branchOfPlan`, so the watch and the dispatch check read one string. A `--plan-first` row reads its task's link and lands under `claimUnread` by label until then.
- Every `add` reads `checkClaim` on each worker branch, refusing a claimed new row and dropping a claimed queued one, while an unreadable claim keeps its row

### `src/dispatch/judge.ts`

Holds the checks and the brief of a judge's row, which belongs to no task and is keyed by its design session's topic. A test compares the brief with the background launch's in the runbook, so an edit to one alone fails.

### `src/dispatch/fixer.ts`

Holds the checks and the brief of a review fixer's row, which belongs to its pull requests and to no task. A test compares the brief with the background launch's in the runbook, as for a judge.

- The label carries the numbers, so `list` and `rm --pr` read them back from it and the file needs no line of its own
- A number already in another fixer row is refused as `overlap`, since two sessions would edit one worktree
- `add` reads nothing from GitHub, so the session finds each branch itself and stands back from one a live session holds
- `launched`, `builders`, and the watch read worker rows alone, so a fixer is recorded and cleared by hand

### `src/dispatch/plan-drift.ts`

Reads which files a plan lists that main changed since the plan's `Measured against` commit. `prompts.ts` writes them as one line after `Controller:`, found again by how it opens, so the queue file keeps its shape and an older canon still reads it.

- It never fetches, so the line is as current as this checkout's `origin/main`
- A plan naming no commit takes no line, and a failed git read keeps the old one. Both land under `driftUnread`, so an unread plan never reads as unchanged.

### `src/dispatch/roster.ts`

Gives `canon dispatch start`, `builders`, `handover`, and `launched` the live sessions of this project alone. Each has a file of its own and refuses when no roster can be read, since an empty one would start a second reviewer or drop a builder.

- `start.ts` checks everything before `claude --bg` runs, since nothing takes a session back. A failure after that names the session, so a retry never starts another.
- `builders.ts` holds the whole call on one bad row. It clears a prompt last, so `launched` can finish a record that failed, and moves a plan-first row at launch too, which then reads `planning`.
- `handover.ts` writes a message and never sends it, since only a session can message a session. It takes its GitHub reads from `src/commands/dispatch.ts`, so its tests reach no network.
- `launched.ts` tries the branch, the queued name, then the command in the log, each over every row before the next, so a weaker match never takes a session a stronger one placed
- A plan-first row matches by its branch alone, since its session can still stop at the size of the plan it wrote
