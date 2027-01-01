---
name: role-orchestrator
description: What the one warm control session owns, why it plans and dispatches review without building or merging, and the conflict test that holds a parallel build
---

# Role orchestrator requirement

## Gap

Without this skill, the control session builds or merges, and the cross-feature picture goes with it. Plans go out unread against each other and a moved tree, the queue empties or fills with whatever is oldest, an oversized row goes to one worker, a parked row's blocker is never re-tested, and a second orchestrator writes a board neither can read.

The channel fails at every hand-off. A finding or reply stays unread in a thread, a relayed answer goes unchecked, a dispatch launches a branch the check never cleared, a wave's cost grows unweighed, a red `main` goes unread, a report buries the human's decision, a compaction loses the way back, and a wave a usage limit stopped reads as finished.

## Must

- Every plan is verified against the current tree and names each in-flight track's file set, and a candidate holds only on a dependency, a contract, a relocation, a sweep, or a stated reason
- One planned, non-conflicting task stays in reserve, refilled while a wave builds, and every parked row's blocker is re-tested against the current tree with the result written to the board
- A start and a resume hold the filing runbook, a finding or reply lands on its owner, and a merged task's operator-only or cross-repository outcomes are struck with a reason and listed in the sweep
  - After every merge the run on `main` is read to its end, a red one reaches the operator with its cause, and a test that failed twice there gets a row
- A dispatch launches the cleared branch under a `worker-` name carrying its `sessionId`, hands review to `role-reviewer` once any named spend goes to the operator, and states the wave's cost
  - One worker and reviewer pair takes a wave only on the operator's word, and never carries into the next wave
  - Each role starts where the operator's saved choice says, and a spoken change covers one wave unless they make it the default
  - Hand-launched sessions are listed for closing once, when their wave ends
  - A closed session the operator wants back returns through the reopen command under the id it had, never through a resume typed by hand
- A report and the pre-compact handoff lead with state, open decisions, and next action, the handoff carries its own resume invocation and poll restart, and every runbook ships inside the skill

## Must not

- Implement, edit any tracked file at any size, or merge a pull request the operator neither named nor covered by a standing authorization
- Spawn a worker with the Agent tool, or hand a worker anything but a plan
- Run a second orchestrator against the same board
- Promote a row to fill the queue when nothing qualifies, or on how long it has waited
- Rewrite the board with a stream editor or a string replace that exits clean on no match

## Out of scope

- Writing the plan itself, which `plan-change` owns
- Reviewing a worker's pull request, which `review-pr` and `role-reviewer` own
- Entering the worktree a build runs in, which `session-worktree` owns
- The worker's half of the channel and its boundaries, which `role-worker` owns
- Resuming a session with no board behind it, which `session-resume` owns
