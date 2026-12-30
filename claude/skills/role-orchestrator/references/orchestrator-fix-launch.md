---
title: Orchestrator fix launch
description: How to start a session that answers posted reviews on one or several open pull requests, in the background or by hand, being the checks first, the two templates, the queue call, the worktree its builder left, and how it is recorded
---

Run this when a posted review needs answering and no live session holds the branch, whether the build ended or its session is gone. Where one does hold it, message that session per `orchestrator-handback.md` instead. The rules every launch shares stay in `orchestrator-launch.md`.

# Fix launch

## Before the launch

One fix session can take several pull requests, one after another. Give it those whose builders have ended and whose fixes are small, in merge order.

- Run `canon sessions list --branch <branch> --json` for each pull request. A live session on the branch, idle or not, takes the review itself.
- Then look in `canon sessions list --json` for a live fixer already holding the number, per `## While it holds several`, which that branch read misses
- Queue or launch a number once, since two sessions would edit one folder
- Pick the model and effort against the findings in hand, per `## Pick the model` in `orchestrator-dispatch.md`
- Read the `Review fixer` line of `.canon/dispatch/launch.md` for where it runs. With no such line it runs in the background.

## In the background

`review-address` is a single pass, not a chain, so a launch naming it alone reaches no `role-worker` and owes no message. The brief reaches the role first. For one pull request:

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "worker-<project>-fix-<number>" "Run /canon:role-worker. You fix the review findings on pull request #<number>. Read its head branch off the pull request. If canon sessions list --branch <branch> --json shows another live session on it, leave it alone and tell the controller. Otherwise enter that branch's own worktree through EnterWorktree with its path, adding the worktree from the branch when the folder is gone. If EnterWorktree refuses over a leftover lock, work in the folder directly with Bash, Read, and Edit. Then run /canon:review-address on that pull request alone. If its review is not posted yet, wait for the controller to say it is. Your controller is the session whose sessionId is <dispatcher-id>, and your reviewer is the session whose sessionId is <reviewer-id>. Resolve each current name from its id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Message the reviewer when the address pass finishes, asking it to re-review and carrying what was addressed and the PR's CI state, and send that to the controller instead when the reviewer's id resolves to no live session. Message the controller if you stop on a question."
```

For several, name every number in the brief and in `-n`. The message clauses stay the same:

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "worker-<project>-fix-<n1>-<n2>" "Run /canon:role-worker. You fix the review findings on these pull requests, one after another in this order: #<n1>, #<n2>. Taking several is the exception to the role's one branch. For each one, read its head branch off the pull request. If canon sessions list --branch <branch> --json shows another live session on it, leave it alone, tell the controller, and take the next. Otherwise enter that branch's own worktree through EnterWorktree with its path, adding the worktree from the branch when the folder is gone. If EnterWorktree refuses over a leftover lock, work in the folder directly with Bash, Read, and Edit. Then run /canon:review-address on that pull request alone, and take the next once it has asked for the re-review. If a review is not posted yet, do the others first and wait for the controller to say it is. Carry no assumption from one branch into the next. Your controller is ..."
```

- `<dispatcher-id>`, `<project>`, `<model>`, and `<effort>` resolve as `orchestrator-launch.md` states, and the ellipsis stands for the clauses above
- `<reviewer-id>` is the sessionId the reviewer's own message carried. Where no local reviewer is live, drop its clause and send the finished message to the controller.
- Leave `<branch>` as written, since the session fills it in from each pull request
- End the prompt with what `canon dispatch lines --role fixer` prints

## By hand

Queue the prompt for the operator to paste, with one `--pr` per pull request in the order to take them:

```bash
canon dispatch prompts add --role fixer --pr <n1> --pr <n2> --model <model> --effort <effort> --controller <sessionId> --json
```

- The row names no task and sits under its own `## fix-<n1>-<n2>` heading
- Add `--line "Your reviewer is the session whose sessionId is <reviewer-id>."` when one is live
- The same numbers queued again replace the row. On `overlap`, another queued row names one of them, so remove that row first.
- `canon dispatch launched` and `canon dispatch builders` read worker rows alone, so neither finds nor starts this one

Once the session is live, clear the row with `canon dispatch prompts rm --pr <n1> --json`, which matches a row on any number it names.

## The worktree its builder left

The session works in the folder of the original build, `.claude/worktrees/<slug>/`, or adds one from the branch when it was cleaned up.

- `EnterWorktree` with a `path` enters a folder whose builder has ended. When it refuses over a lock that session left, the brief has the fixer work in the folder directly.
- A session working that way never moves its registered branch off `main`, so `canon sessions list --branch` reports nothing holding the branch. Check the task's `Sessions:` line before a second launch.
- A builder that came back to life holds its branch again. The fixer leaves that pull request alone and says so, so message the builder.

## While it holds several

A session registers one branch at a time, so a fixer on its second pull request reads as gone from the first. `canon sessions list --branch` then returns nothing for a pull request it still answers for, and a second launch there puts two sessions in one folder.

- Read its full `sessionId` off its row in `canon sessions list --json` once it registers, since the 8 characters a launch prints match nothing below
- Hand that full id to the reviewer of each number it holds, since a pull request with no task records it nowhere
- Send an open re-review on any of its numbers to that id while `canon sessions list --session <sessionId> --json` returns a row
- With the id lost, match the number among the trailing ones of a live `worker-<project>-fix-` name, which lists every number it took
- Start another fixer on a number only once neither read finds a live one

## Record it on each task

Run `canon tasks session <id> <task> --json` once per task its pull requests close, with the 8-character id a background launch printed or the full id of a session started by hand. A pull request with no task takes no record.
