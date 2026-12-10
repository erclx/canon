---
name: git-ship
description: What the ship chain is for, the gaps it closes, and why it does not implement or review
---

# Git ship requirement

## Gap

Without this skill, the post-feature sequence runs from memory. Doc sync gets skipped, or runs after staging has closed so its output never reaches a commit. A session chaining by hand narrates between steps, which turns one flow into a conversation and invites a decision at every boundary.

The sequence also reaches the remote on work nothing re-checked. This skill is where an `auto-ship` stop resumes, so a fix the user makes by hand after a failed verify is pushed with no suite run against it. A chain that ends on its CI watch line, or never reads the evidence thread, reports done on a pull request still owed a result.

## Must

- The verify commands run first under a time limit, a scoped gate only where the project declares it, a failure or hang stops, and no commands or no wrapper is said rather than read as a pass
- Each step runs through the Skill tool in the stated order, with staging after the sync skills write, and the chain reaches the pull request on a branch already committed
- Steps print nothing beyond a stop report and the watch line, and the body names a wrapping caller's one action point, its one forwarded argument, and when the closing block stays unemitted

### The watch

The chain is done only once CI and the evidence thread have answered.

- CI is watched in the background until a terminal state or its own limit, which reports it unsettled in any session. A failure stops naming the check, unless every run was cancelled, which reruns once.
- The watch settles on the base branch's required checks where a rule set names them, and names any other check still running or failed in its report rather than waiting on it
- Done is reported only once `canon pr evidence <number> --check --json` reads `settled`, re-read once after running what it owed, and a binary lacking `--check` reads as unread

## Must not

- Auto-trigger
- Fix a failing check or attempt a fix for a failing verify
- Implement or review
- Report the chain done before the CI watch exits

## Out of scope

- Implementation and review, which `auto-ship` chains ahead of this same sequence
- The behavior of each step, which the skill it invokes owns
