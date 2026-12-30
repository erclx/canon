---
name: records-tidy
description: What the tidy skill is for, the pileup and the lost evidence it closes, and what it must never remove
---

# Records tidy requirement

## Gap

Without this skill, finished design rounds, old video versions, and stray folders stay under `.canon/` for good. `canon records prune-tmp` reaches scratch alone, and `canon records size` reports a folder's weight and offers nothing.

A session asked to clear the folder by hand guesses which round is old from a date that filing a project moves. It deletes scratch a saved record still points at, and it never says that no backup holds scratch or video clips. The operator then learns a file was the only copy once it is gone.

## Must

- Only what the operator picked is removed, and an unclear answer removes nothing
- A scratch file a saved record needs is saved with that record, with every path to it corrected, before its scratch is removed
- Each line offered says what the backup holds, before the operator picks
- A design round or folder a record points at names that record, and one a live plan uses is never offered
- The close names what went, the space it freed, and how to restore what the backup holds

## Must not

- Start on anything but the operator typing its name
- Offer groundwork, intake, plans, tasks, or any other folder canon writes, beyond single design rounds and videos
- Reach `canon records prune-tmp --write` with no path, which deletes every old file no record names
- Suggest which design round is old
- Work around a removal that a command refused

## Out of scope

- Deleting old scratch without a walk through the rest, which `canon records prune-tmp` owns
- Removing merged worktrees, which `git-worktree` owns
- Archiving a shipped task or its plan, which `task-complete` owns
- Setting up the records backup, which `canon records push` explains when it refuses
