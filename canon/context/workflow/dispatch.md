---
title: Dispatch queue
description: The hand-launch prompts queue behind canon dispatch prompts, the one file the verb writes, and what the orchestrator watch reads from it
---

# Dispatch queue

## Overview

Owns the queue of prompts an operator launches by hand, which the orchestrator fills before a wave and clears once each session is up. The board, the plans, and the background dispatch sit in `canon/context/workflow/orchestration.md`.

## Layout

### `src/dispatch/`

Owns the hand-launch queue behind `canon dispatch prompts add`, `rm`, and `list`, one markdown file at `.canon/dispatch/prompts.md` that the verb alone writes and the operator pastes from.

- The parse refuses `malformed` on any line out of the fixed order rather than rewriting it, since a guessed hand edit could launch the wrong row
- A row is keyed by label and role, a worker's by its plan too, and a shared `reviewer` or `ui-reviewer` by wave. A worker row whose plan the task no longer links gives way to the next `add`.
- A worker row's branch comes from `branchOfPlan`, so the watch and the dispatch check read one string. A `--plan-first` row reads its task's link and lands under `claimUnread` by label until then.
- Every `add` reads `checkClaim` on each worker branch, refusing a claimed new row and dropping a claimed queued one, while an unreadable claim keeps its row
- The merge-order line survives only while two queued worker plans share a declared path, read through `readDeclarations`
