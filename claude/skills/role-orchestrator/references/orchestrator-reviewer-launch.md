---
title: Orchestrator reviewer launch runbook
description: The launch shapes that start a reviewer rather than a builder, being the code reviewer, the UI reviewer driving a pull request's checklist, the batch shapes holding several small pull requests, and one reviewer of either kind shared by a wave of separate builders
---

Run this once `orchestrator-review-dispatch.md` has sent a pull request to a dispatched reviewer. The build, review-address, and planning shapes, and the rules every launch shares, stay in `orchestrator-launch.md`.

End every reviewer prompt on this page with what `canon dispatch lines --role <reviewer|ui-reviewer>` prints, for the lines the operator saved.

## Contents

- [Dispatch to review a pull request](#dispatch-to-review-a-pull-request)
- [Dispatch to drive a pull request's checklist](#dispatch-to-drive-a-pull-requests-checklist)
- [Dispatch a batch to one reviewer](#dispatch-a-batch-to-one-reviewer)
- [Share one reviewer across a wave](#share-one-reviewer-across-a-wave)
- [Share one UI reviewer across a wave](#share-one-ui-reviewer-across-a-wave)

## Dispatch to review a pull request

`review-pr` is a single pass rather than a role, so a launch naming it alone reaches no `role-reviewer` and owes no message. Reach the role first on this launch, the way the planning shape in `orchestrator-launch.md` reaches `role-planner`. `orchestrator-review-dispatch.md` decides whether a pull request takes this shape at all.

No branch and no worktree are entered here. The reviewer reads the pull request at the head `review-pr` resolves and writes the comment and its body file alone. A reviewer the operator launches by hand takes the `### Reviewer` H3 that `orchestrator-hand-launch.md` states.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "reviewer-<project>-<number>" "Run /canon:role-reviewer, then /canon:review-pr <number>. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. When the pass posts under ## Review, message the worker holding the branch to run review-address, carrying your own sessionId, and send it to the controller instead when no worker resolves. When it posts ## Review closed, run canon pr lift <number> --json with run_in_background and, on its wake, message the controller with the heading, the count line, and the reason the verb returned, unless that reason names the UI review as still open or missing. Message the controller again if you stop on a question."
```

- `<number>` is the pull request's number, and the brief pins no head, since `review-pr` resolves it and stamps the covered range in its marker
- `<model>` and `<effort>` come from `## Pick the model` in `orchestrator-dispatch.md`, which states the test for a reviewer as for every other role
- `<dispatcher-id>` and `<project>` resolve the same way they do in `orchestrator-launch.md`
- Append the cross-branch facts after the controller clause, per `### What the brief may carry` in `orchestrator-launch.md`, and the uncaptured clause below when the proof check listed paths
- Check `canon sessions list --json` before launching for a live `reviewer-<project>-` session whose trailing numbers include `<number>`, and message it instead when one holds the pull request

### The uncaptured clause

A pull request the proof check read with `uncaptured` paths launches its reviewers anyway, per `### Launching on uncaptured paths` in `orchestrator-review-dispatch.md`. Append this after the controller clause, listing each path as the record spells it, since the lift matches a waiver only on that spelling:

```plaintext
The evidence check lists these painted paths as uncaptured: <path>, <path>. For each, either write a - **Waived capture:** `<path>`: <reason> line in your pass or file a capture finding naming it, since canon pr lift refuses painted-uncaptured on any path left with neither.
```

A batch shape prefixes the clause with the number it belongs to. The UI reviewer takes no such clause, since a capture waiver is the code review's word alone.

### Record the reviewer on the task

A reviewer writes no task file, so this session names it on the task the pull request closes, through the sessionId the launch output carries:

```bash
canon tasks session <reviewer-id> <task> --json
```

Record the UI reviewer below the same way after its launch, and a batch reviewer on every task its batch closes, one call per task. An `unregistered` refusal on the launch's short id, or `no-name` on a full id, means the reviewer exited before the read. Rerun with its full id, `--name`, and the name the launch passed to `-n`.

### The channel clauses

The channel clauses restate what `role-reviewer` holds, so a reviewer whose plugin cache predates that body still sends the dispatch itself. The worker reads the reviewer's sessionId off that message and sends its re-review request back to it, since a reviewer holds the trunk branch and no branch lookup finds it.

## Dispatch to drive a pull request's checklist

`review-ui` is the second pass `role-reviewer` may run, so this shape reaches the role first the way the code reviewer's does. `orchestrator-review-dispatch.md` decides whether a pull request takes it, and it runs beside the code reviewer rather than after it.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "reviewer-ui-<project>-<number>" "Run /canon:role-reviewer, then /canon:review-ui <number>. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. When the pass posts under ## UI review, message the worker holding the branch to run review-address, carrying your own sessionId, and send it to the controller instead when no worker resolves. When it posts ## UI review closed, run canon pr lift <number> --json with run_in_background and, on its wake, message the controller with the heading, the count line, and the reason the verb returned, unless that reason names the code review as still open or missing. Message the controller again if you stop on a question."
```

`<model>` comes from the UI reviewer line in `## Pick the model` in `orchestrator-dispatch.md`, which states the default and the one escalation with its measured reason. `<effort>` comes from `### Effort` under that heading. `<number>`, `<dispatcher-id>`, and `<project>` resolve the same way they do in `orchestrator-launch.md`.

- The prefix reads `reviewer-ui-` so a roster read for `reviewer-<project>-<number>` never matches it, and the two passes stay two sessions
- Carry no cross-branch facts, since the UI reviewer reads no diff and no code verdict

### What the UI brief may carry

Name an address only when the evidence record carries no `preview` and no `local` field, as `Drive <url>.` after the controller clause. An address the record holds is the one the pass reads first, and a second in the brief is a second source for one fact.

Name a CLI config path the same way when the operator keeps a GPU recipe for this machine, since the pass renders in software otherwise.

## Dispatch a batch to one reviewer

`orchestrator-review-dispatch.md` decides when small pull requests share a reviewer pair. The batch shapes run the single shapes above once per number, in the order the name lists them.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "reviewer-<project>-<n1>-<n2>" "Run /canon:role-reviewer, then run /canon:review-pr once for each of <n1> <n2>, in that order, posting each verdict on its own pull request and never one comment across the set. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. When a pass posts under ## Review, message the worker holding that pull request's branch to run review-address, carrying your own sessionId and the number, and send it to the controller instead when no worker resolves. When a pass posts ## Review closed, run canon pr lift <that number> --json with run_in_background and, on its wake, message the controller with the number, the heading, the count line, and the reason the verb returned, unless that reason names the UI review as still open or missing. A re-review request names one number, so re-run that pass alone. Message the controller again if you stop on a question."
```

- The name lists every number, so the live check and the handback match a number among the trailing ones
- `canon pr lift` runs once per number on that number's close, so a closed pull request lifts while another in the batch stays open
- Append each pull request's cross-branch facts after the controller clause, prefixed with its number, and its uncaptured clause the same way

### The UI batch shape

The UI reviewer takes `reviewer-ui-<project>-<n1>-<n2>` and `review-ui` once per number, with the code shape's clauses for that family. Name only the pull requests whose evidence record carries a `drivable` count above zero, since a pass on one without a checklist stops on arrival and one holding only taste boxes binds no UI gate.

- The model and the effort follow `## Pick the model` and `### Effort`, as for the single UI shape
- `canon pr lift` runs once per number on that number's `## UI review closed`, unless the reason names the code review as still open or missing

## Share one reviewer across a wave

Take this shape when the `Code reviewer` line of `.canon/dispatch/launch.md` reads `shared by the wave`. Each row keeps a worker of its own, unlike the pair in `orchestrator-wave-pair.md`, and one reviewer reads every pull request they open.

Launch it from `### The reviewer's launch` in `orchestrator-wave-pair.md` when the wave's first pull request opens, with two changes to that brief:

- "the wave reviewer" becomes "the shared code reviewer"
- The sentence on a contract becomes "Review a pull request touching a contract another track consumes, and report it to the controller too."

When the role runs by hand, its prompt is queued with the wave per `orchestrator-hand-launch.md`, so start none here. Hand over each pull request with the message under `## The row loop` in `orchestrator-wave-pair.md`.

### What the shared reviewer takes

It takes every pull request of the wave, a heavy or `risk: high` row and one of any size included, since only the limit below starts another. The batch test does not bar a row.

- Record it on every row of the wave with `canon tasks session <reviewer-id> <stem> --json`, a row joining later included, so a merged row's reap skips it while another row is live
- Hand over a `risk: high` row with its plan's risk reason and a pointer to that plan's Review focus, so the reviewer looks harder there
- It stays the wave's reviewer when the builders launch in parts, and ends with the wave

### When a wave gets another

Read `contextTokens` on the reviewer's row in `canon sessions list --json` before handing over the next pull request, never partway through one. Start another only at 90 percent of the point where that session's compaction runs, which sits a little below its auto-compact window.

- Take the window from `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, then the `--autocompact` flag, then the highest-precedence settings file setting one, capped at the model's own window
- Inside one settings file, the model's entry under `modelSettings` wins over `autoCompactWindow`
- With none set, take the model's default from Claude Code's model configuration docs, which also list the sessions given a larger one
- Read the point compaction runs at for that window from the same docs, since no `canon` command reports either and both move

Crossing that limit adds a reviewer and stops none.

- Past it, or on the reviewer's message that a compaction is near, it finishes the pull requests it holds and their re-reviews
- Start the next one, or queue its prompt when the role runs by hand, and never ask or warn the operator about how full a session is
- Read an absent or `null` figure as unread, and rely on the reviewer's own message
- Both carry one name, so address each by its sessionId, and record the new one on each row whose pull request it will take
- The last one recorded takes new pull requests, and the first keeps only its re-reviews

## Share one UI reviewer across a wave

Take this shape when the `UI reviewer` line reads `shared by the wave`. It follows the shared code reviewer, the limit and the record on every row included, and is always a session of its own, since neither pass may hear the other's result.

In the background it starts when the wave's first pull request with a drivable box is ready. By hand its prompt is queued with the wave.

```bash
claude --bg --model <model> --effort <effort> --disallowedTools AskUserQuestion -n "reviewer-ui-<project>-wave<n>" "Run /canon:role-reviewer. You are the shared UI reviewer for wave <n>. Wait for the controller to message you each pull request, with its number and the sessionId of the worker holding its branch, then run /canon:review-ui on that number. Drive one at a time, posting its verdict and stopping its server before you open the next. Your controller is the session whose sessionId is <dispatcher-id>. Resolve each addressee's current name from its id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. When a pass posts under ## UI review, message the worker to run review-address, carrying your own sessionId and the number, and send it to the controller instead when the worker does not resolve. When a pass posts ## UI review closed, run canon pr lift <that number> --json with run_in_background and, on its wake, message the controller with the number, the heading, the count line, and the reason the verb returned, unless that reason names the code review as still open or missing. Message the controller again if you stop on a question."
```

### What the shared UI reviewer takes

It drives one pull request at a time, so hand over the one next in merge order first.

```plaintext
Drive #<number>, row <stem>. The worker holding its branch is the session whose sessionId is <worker-id>.
```

- A heavy or `risk: high` row takes no UI reviewer of its own, since this pass reads no code
- A re-review asked for while it drives another waits its turn, and the reviewer tells the worker so
