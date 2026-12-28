---
title: Dispatch queue
description: The hand-launch prompts queue behind canon dispatch prompts, the saved lines it puts in every prompt, the one file the verb writes, and what the orchestrator watch reads from it
---

# Dispatch queue

## Overview

Owns the queue of prompts an operator launches by hand, which the orchestrator fills before a wave and clears once each session is up. The board, the plans, and the background dispatch sit in `canon/context/workflow/orchestration.md`.

## Layout

### `src/dispatch/`

Owns the hand-launch queue behind `canon dispatch prompts`, one markdown file at `.canon/dispatch/prompts.md` that the verb alone writes and the operator pastes from. It also reads the lines saved in `.canon/dispatch/launch.md`, which no command writes, and `canon dispatch lines` prints them for a background launch.

- A hand edit to either file that breaks its shape is refused, `malformed` or `malformed-launch`, since a guess could launch the wrong row or drop a wish
- Each write sorts the rows by their task's place in `priority.md`, with a row off the board last in the order queued. A board move alone changes nothing until the next `add`, `rm`, or `refresh`.
- A row is keyed by label and role, a worker's by its plan too, and a shared `reviewer` or `ui-reviewer` by wave. A worker row whose plan the task no longer links gives way to the next `add`.
- A worker row's branch comes from `branchOfPlan`, so the watch and the dispatch check read one string. A `--plan-first` row reads its task's link and lands under `claimUnread` by label until then.
- Every `add` reads `checkClaim` on each worker branch, refusing a claimed new row and dropping a claimed queued one, while an unreadable claim keeps its row
