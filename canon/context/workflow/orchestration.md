---
title: Orchestration
description: The task, plan, and ready artifacts coordinating multi-session work, the board, and the dispatch, review, and reclaim steps that move a row to merged
---

# Orchestration

## Overview

`docs/workflow/operating-model.md` owns the three roles and their loop, and `canon docs operating-model` reaches it in a target. This entry covers the artifacts that make a handoff mechanical, the board, and the steps to merge. The board, tasks, and plans are gitignored, so they are undated, held by one orchestrator, and cited from no diff.

## Layout

### `.canon/tasks/`

Holds a file per task, the board `priority.md`, and `backlog/`, with `src/tasks/locate.ts` finding one in either. `canon tasks place`, `file`, `promote`, `move`, `block`, `launch`, `fold`, `split`, `waves --apply`, and `plan-link` write `priority.md`, each rendering all tables from the tasks and plans, so only `Waiting on` and `Launch` are typed.

- `priority.md` groups rows under `## In flight`, `## Up next`, and `## Needs a plan`, and `backlog/` holds decided work nobody has scheduled, which is no fourth group
- `canon tasks validate` reads and never writes, since a validator repairing a row asserts the claim it tests, and lists `## In flight` overlaps in `shared` without moving an exit code
- A blocker cell is prose, and `src/tasks/trunk.ts` settles a cited task only when a commit naming its `Pull request:` number sits on `origin/main`
- A blocker resting on judgment goes to the `untested` array and a failed `--live` read to `live` as `unread`, so the check never claims more than it settled
- A worker files no task, because `task-create` stops it before a label is claimed and placing the row is the controller's call

### `.canon/plans/`

Holds one plan per task, archived beside the task on ship.

- `canon tasks archive` moves the task, its plan, and the folder its `Ready:` line names, and the `post-merge` hook calls it with the number the merge subject carries
- A plan several live tasks hold stays live, decided by `otherTasksCitingPlan` in `src/tasks/archive.ts` and reported by `plan-citations`
- `planLineIndex` finds the first unfenced `Plan:` line. One linking several plans is a sliced task, and `canon tasks split` files the others first, trims last, and leaves the issue on the kept row
- `next-label --claim` reserves a label under `.canon/ordinal-locks/`, since a bare read lets two callers land on one answer
- The next `--claim` releases a lock above the highest task label once the roster shows its `claim.json` session gone, so a planner whose session ends before writing the task loses its label

### `claude/skills/plan-change/`

Owns the plan shape that a planner writes and a worker or controller reads.

- A question answered by narrowing scope leaves the dropped board outcome `[ ]`, so the task stays live and the merge archives no plan
- The numbered questions are coupled, so re-read every answer as one set for a later answer whose mechanism an earlier one chose not to supply
- Where a `- Suggested:` line conflicts with a Files-to-touch line for the same file, the suggestion wins and the reconciliation is reported
- A plan's file list is a measurement from the day it was written, so re-run its count before treating it as the scope
- The `coverage` search in `src/records/coverage.ts` reads pages at the main root, so from a linked worktree it still names a page the branch already fixed

### `src/tasks/`

Owns the `canon tasks` verbs that validate, archive, derive from, and write the board. `board.ts` refuses a row naming no task or one whose blocker its header cannot place, since a render would drop or rewrite it in a gitignored file, and checks a group move against the predicates `validate.ts` exports.

- `canon tasks file` checks every input before it writes, then takes its file back out when the board refuses the row. `canon tasks finding` adds a line to a task in any folder.
- `plan-branch` is the one branch derivation, called by the dispatcher and by `auto-ship` Step 0, and its type is a constant because the type is cosmetic
- `plan-answers` holds an empty `needs your call` slot no `Approved:` line defers, and an unpushed fan-in set. `approval.ts` reads `Reach:` and the `Approved:` line `approve.ts` writes by exact form.
- The overlap checks read a row's paths from its plans, since a `Touches` cell only counts them. `sharesPath` collides a folder a plan declares with every file under it on purpose.
- `plan-reach` lists what a branch wrote past its plan. Only `waves --apply` writes a split. A wave is a heading on disk and a `Wave <n>.` note in memory, restored in both readers by `wave-headings.ts`.

### `src/intake/`

Reads and answers the intake folders under `.canon/intake/`, behind the `canon intake` verbs. The drive check reads the `[drive]` table through `src/config/app.ts` by the target fallback `app-drive` states, so a change to that fallback lands in both.

- `folder.ts` refuses a selection by a named reason before it writes a slot, and its `undrawn` reason reads the rendered-surface pattern `src/records/` owns, so widening it widens the gate
- `overview.ts` rebuilds four sections and refuses one it would lose text from. Every write to the overview runs through its `editOverview`, which holds a lock.
- `agree.ts` checks each reach line it writes through the reader in `src/tasks/approval.ts`. `issues.ts` counts an agreed group as one task.
- `drive-check.ts` matches a goal, and a Behavior row through `src/design/behavior.ts`, with the bold label and trailing period stripped, so either reworded after a drive reads as unmapped and unknown
- The log axes and `readDecisions` read the drive log by exact label, such as `Drawn`. A rename in `drive-record.md` turns an axis off silently and refuses every `--decided` accept.

### `src/worktrees/`

Owns the reclaim reading behind `canon worktrees list` and `reclaim`, over worktrees and over the local branches no worktree holds. The reclaim signals every listener inside a reclaimable path ahead of the removal, through the stop in `src/listeners/`, and a machine with no listener reader removes anyway and records `stopped` as null, never zero.

- A worktree is reclaimable only with a merged pull request, a clean tree, and no live session in the roster `src/sessions/` holds, and `refusals` names every failing condition
- Ancestry to `main` cannot decide after a squash, so `members.ts` and `branches.ts` test a tip for containment in a merged head, and a branch name merged twice is tested against both heads
- The merged read is one `gh pr list` over the latest 200 merges, run through `gitEnv()` so a stray `GIT_DIR` cannot aim `gh` at another repository
- An unreadable input refuses the whole reading, and a failed branch listing skips only the branch deletes, because a false clean ends in a removal
- A planner reads `main-worktree` and an unmerged worker `no-merged-pull-request`, so the handoff retires both by hand and does so first

### `claude/skills/role-orchestrator/references/`

Holds the runbooks for moments the model cannot detect, shipped inside the skill so they resolve in a project running no install. `orchestrator-wave-pair.md` runs a wave's rows through one worker and one reviewer on the operator's word, and a wave reviewer is found by the task's `Sessions:` line, since its name carries no pull request number.

- `orchestrator-dispatch.md` launches a `## Up next` row through `claude --bg` after checking its branch, plan answers, claim, and conflicts, then promotes it to `## In flight`
- A row holds behind a track in flight only on a dependency, a changed contract, a relocation, a sweep, or a stated reason, and a shared file is no hold
- A launch names its model and effort by the cost of a miss, and a worker is named `worker-<…>` and carries the controller's `sessionId`, resolved to a name at send time
- `orchestrator-sweep.md` refills the queue and then fires `orchestrator-parked.md`, which re-tests untested blockers on a merge and walks every parked row and the backlog when idle
- A planner brief states no worktree, branch, tracked file, or board write, and skips the build checks, and a talk session takes a `-talk` suffix and is retired only on the operator's word

### `claude/skills/session-map/`

Owns the handoff the orchestrator adds sections to, at `.canon/dispatch/session-<slug>.md` beside its preferences, written only when the operator asks or a compaction is near.

- `orchestrator-handoff.md` writes the map and `orchestrator-resume.md` reads it, adding delegated decisions, `## Talk sessions held open`, the preferences file's path, and the poll restart
- One file per session keeps two writers off one path, and `isReservedStem` in `src/tasks/archive.ts` keeps the task verbs from counting an older map left in `.canon/tasks/`
- `canon records validate sessions` counts a map against the cap in `src/records/session-map.ts`, and `preferences` counts that file by `src/records/preferences.ts`. A test pins each cap to its page.
- The count drops the closing block by its exact `## Resume` heading, so renaming it in `orchestrator-handoff.md` puts the block back in the count
- `session-resume` reads its own compact note and never a map, so a map reaches the orchestrator's resume alone, which reads `.canon/tasks/` when the dispatch folder holds none

### `claude/skills/role-orchestrator/`

Owns the orchestrator body and requirement, which state the dispatch policy.

- Controller names the session that dispatched this one, usually the orchestrator, so it is a relation and renaming the orchestrator role would leave it alone
- `orchestrator-preferences.md` holds the rules for `.canon/dispatch/preferences.md`, read before each write, since a handoff runbook loads too late for a line written mid-wave
- `.canon/dispatch/launch.md` holds each role's route and model and a wave's size, on the operator's word. The map is written at a handoff alone, so a fresh orchestrator would miss a choice kept there.
- After any change to the shared-file policy, search every spelling in the body, its requirement, each runbook, and two workflow docs, including `wiring seam`, `serialize`, and `shared file`
- Check a peer's claim about what a merge did against its commits, since an add followed by a remove reads as an untouched file in the net diff

### `src/pr/poll/`

Holds `canon pr poll`, which reads GitHub through the `canon pr` readers in process. Its `--wait` exits only on a line that routes to an act or its cap, holding the rest for the next exit, and `--reported` cuts those lines to the four no session messages.

- The poll keeps its baseline at `.canon/tmp/pr/poll/baseline.txt` under the main worktree root, read as the first twelve space-separated fields, and `--no-record` skips the write
- `RESPONSE` needs a new reply count and a reply newer than the last pass, and `canon pr review-state` is the only parser of the `review-pr` and `review-ui` markers
- A code finding is a thread on its line, replacing the link-only choice of #2195, which left the problem, the code, and the fix in three places
- `STALE` and `OVERLAP` read the base from the pull request's diff against `git merge-base`, and `OVERLAP` merges only pairs sharing a written path
- `canon pr poll --check <number>` rereads base and head without writing, since the draft lift cannot trust a baseline as old as the last run

### `src/sessions/watch.ts`

Holds `canon sessions watch`, which reads the open pull requests, the roster, and the dispatch queue in process every `INTERVAL_S` seconds and writes nothing.

- It fires `WORKER-STOPPED` past `STALL_THRESHOLD_S` and `LAUNCHED` on a queued worker branch, and a failed read keeps the last good baseline rather than ending the loop
- `pass` is pure and `runWatch` takes its reads and sleep as arguments, so `src/sessions/watch.test.ts` drives both without a clock or a network

### Other folders

The remaining surfaces each own one slice.

- `.canon/ready/` holds only archived folders under `archive/`, which `canon tasks archive` still moves and retargets for an older task's `Ready:` line
- A posted finding reaches the worker as a message from the reviewer, who receives the re-review request directly, so the controller hears only a close, a refusal, or a block
- The controller falls back as sender for an unreachable side, as `orchestrator-handback.md` states, and the poll's after-finding rule skips a pass a live reviewer sent on
- A go passed between sessions is checked on both sides through `claude/skills/session-relay/references/relayed-go.md`, and each role's own reference says what a match starts, never a merge or paid run
- `crossSessionInbound` stays unset, since `hold` and `refuse` break the worker handback and `accept` bounds nothing

## Gotchas

- A plan carried as an intro link rather than a `Plan:` line is skipped silently by the `git-pr` number write, so the merge archives no plan
- `canon tasks archive` retargets only the closing task's `Plan:` line, so a sibling row in `priority.md` keeps a stale Touches cell until the next board verb re-derives it
- A review's `commit.oid` is the head at submission, so a `SEEN` with `source` reading `fallback` may cover a commit the pass never read
- `src/gate/boundaries.ts` bans only `wiki/` in the Skill paths measure, so a skill citing a toolkit-only path passes clean
- `OPERATOR_CALL_PHRASES` in `src/records/validate.ts` covers two paraphrases of the operator-call phrase, so a third reads `launchable: true`
