---
name: git-ship
description: Runs the full post-feature workflow by syncing docs, staging commits, renaming the branch, and opening a PR. Use after implementing a feature, or when asked to "ship", "ship this", or "ship it". Do NOT auto-trigger. Shipping is a decision the user takes.
metadata:
  family: ship
---

# Ship

Run the full post-feature workflow by invoking each skill in sequence using the Skill tool. After each skill returns, invoke the next step immediately in the same response.

Do not output any text between steps and do not wait for user input. Tool permission dialogs are the only interrupts allowed. The final output is `✅ Shipped`, emitted on the wake after the step 9 watch exits on `passing`, unless a wrapping caller such as `auto-ship` closes on its own block.

## Verify

Run the verify commands `CLAUDE.md` names (lint, typecheck, tests) before the sequence starts. On a failure, stop: `❌ Verify failed. Fix the reported errors and run /git-ship again with the same arguments.` Make no fix attempt, since this skill is the resume point and the user is already making the fix.

- Read the declared script names with `jq -r '.scripts // {} | keys[]' package.json` as its own call, finished before naming any verify command, since a read chained to its run cannot stop it
- Run `check:changed` when that read lists it, and `check` when it lists `check` alone, whichever one `CLAUDE.md` names, since an older seed names the full run
- A read that fails or lists neither name substitutes nothing, so run the command `CLAUDE.md` names as written
- When `CLAUDE.md` names no verify command, say so on one line and continue. A project with no suite is not a project with a failing one.

### Bound each run

Run each verify command under a time limit, so a run that never exits stops the chain instead of holding it. The limit is 20 minutes per command, unless `CLAUDE.md` states another duration beside its verify commands.

- Wrap it as `timeout <limit> <command>`, or `gtimeout` where `timeout` is absent, putting a command with shell syntax inside `sh -c '<command>'`
- Never pipe the bounded command, as into `| tail`, since a missing script or a 124 then exits as the last command does. Redirect the output to a file and read it after.
- With neither wrapper on the machine, run the command unbounded and say so on one line. Never report a bound the run did not have.
- Run it in the background where the limit outlasts a foreground shell call, and act on the wake
- Read exit 124 as a hang rather than a failure, and stop: `❌ Verify hung: <command> ran past <limit>. Narrow the parallel work or raise the limit, then run /git-ship again with the same arguments.`

A suite exiting 124 by itself reads as a hang too, which is why the stop names the command. A headless browser that starts its own process session can outlive the wrapper, so the hang stop does not prove the machine is clear.

### Why verify runs first

Verify runs ahead of the sync skills so a stop leaves the tree exactly as the user left it. Re-running a gate the caller already ran costs one command, which `check:changed` skips on content it already passed.

The path it closes has no other guard. `auto-ship` verifies at its own Step 3 and hands three of its stop points back here, so a hand fix after one of those would otherwise reach the remote with nothing re-run.

## Pre-check

Run `git diff --cached --name-only 2>/dev/null` to check for staged files. If output is empty and there are unstaged changes, run `git add -A` to stage everything before proceeding.

## Sequence

1. Invoke `canon:context-sync` to sync the context entries against session decisions and the diff
2. Invoke `canon:task-complete` to mark the outcomes the diff shipped
3. Invoke `canon:docs-sync` to sync public docs against changes since main
4. Run `git add -A` to stage any files the sync skills wrote
5. Run `canon tasks plan-reach <plan> --json`, naming this branch's plan by path or slug, and report both lists per `### Reading the reach` below. This step never stops the sequence.
6. Invoke `canon:git-stage` to commit by concern, only when `git diff --cached --name-only` prints a path. When it prints nothing, the work already reached history in slices, so continue.
7. Invoke `canon:git-branch` to rename branch to match conventional format
8. Invoke `canon:git-pr` to push branch and open pull request, passing `--draft` only when this skill's own arguments carry that exact token
9. After the PR opens, watch CI in the background, so the session stays reachable while CI runs. Read `### Watching CI` below for the commands and the wake.

A caller wrapping this sequence may act between step 8 and step 9, the one gap the order leaves open, since the pull request exists and nothing has read its checks. `auto-ship` backs up its draft there, having passed `--draft` so the pull request opens as one. A caller needing a step anywhere else is asking for a change to this body.

### Reading the reach

Read `claimed` first and say who holds each path, since that is the half a reader acts on, then say how many changed paths `undeclared` names. Branch on the record rather than the exit code, which a shell function wrapping `canon` can flatten to zero.

### Why the reach reads at step 5

The branch is whole at step 5 and nowhere earlier. Steps 1 and 3 write past what the plan declared, and no pull request exists to carry the answer until step 8.

It reports rather than acts because every crossing measured on the wave it was filed against merged clean. The undeclared list runs long enough on an ordinary branch that a gate would fire on nearly every ship.

### When the verb is absent

An installed binary carrying no `plan-reach` subcommand reports the reach unread rather than clear. Say that, and continue.

The verb ships with the CLI and this body with the plugin, so an older binary meets a missing subcommand. Reading that absence as clean would report the check passing on every branch that never ran it.

### Watching CI

Run `canon pr checks <number> --required --json` once in the foreground. When no record comes back at all, the CLI predates the verb or its `--required` flag, so read `${CLAUDE_SKILL_DIR}/references/ci-watch.md` for the fallback watch. Otherwise start this loop through the Bash tool with `run_in_background` and a 65-minute timeout:

```bash
SECONDS=0; gap=30000; until canon pr checks <number> --required --json | jq -e '.conflicted == true or (.state | IN("passing", "failing")) or (.reason | IN("no-remote-branch", "ambiguous-pull", "no-branch", "rate-limited"))' >/dev/null; do if [ "$SECONDS" -ge 3600 ]; then echo "CI watch limit reached after 60 minutes"; break; fi; sleep "$(printf '%d.%03d' $((gap/1000)) $((gap%1000)))"; gap=$((gap*3/2)); [ "$gap" -gt 120000 ] && gap=120000; done; canon pr checks <number> --required --json
```

The loop exits on a terminal state, a conflict, a spent quota, or one of the three permanent refusals, and polls through anything else. One failed GitHub call such as `gh-failed` never ends the watch while CI runs.

The gap between reads starts at 30 seconds and grows by half each read up to 120, the schedule `canon pr lift` and `canon pr review-state` wait on. A green run is noticed at most about two minutes late, and a wave of watchers on one token spends a fraction of the calls a fixed gap does.

- A record carrying neither field, or an empty line from a crashed binary, waits for the next read too
- A refusal that never clears polls until the 60-minute limit, then prints the limit line rather than stopping at once
- A terminal state read on the last pass before the limit exits the loop on its test, so the limit line never prints beside it

### Why the watch reads the required checks

`--required` reads `state` over the base branch's required checks, the set `canon pr lift` gates on, so a slow job the rules leave out does not hold the watch. The record names those jobs under `running` and `advisory`, and reads `gating: every` when no rule set could be read or it requires nothing, which gates on every check as before.

### Why the loop carries its own limit

Claude Code applies the Bash tool's timeout to a background command only in an unattended session, so a local or `claude --bg` watch would otherwise poll forever. The loop checks `SECONDS` on each pass, which bash and zsh both keep, so the limit fires in every session kind.

- The tool's 65 minutes are a backstop past the loop's limit, so an unattended session reads the limit line and a final record before the tool kills anything
- The loop checks a deadline rather than the `timeout` wrapper `### Bound each run` uses. The wrapper bounds a command this skill does not write, and the deadline bounds a loop it does.

Emit `⏳ Watching CI on #<number> in the background` and end the turn, printing nothing more while the watch runs. The wake resumes this step rather than restarting at step 1, and a wake landing inside another skill, such as a `review-address` pass, goes to whichever step is waiting on CI.

### Reading the wake

Branch on the final record's fields rather than on the exit. The first matching row routes. Do not auto-fix any reading except by the one cancelled-run rerun `ci-watch.md` states. The watch line and a stop report are the two exceptions to the no-text-between-steps rule.

| Record                                                  | Route                                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `state: passing`                                        | Settle the evidence thread below, then continue to After completion on `settled`                      |
| `state: failing`                                        | Read the cancelled-run section of `${CLAUDE_SKILL_DIR}/references/ci-watch.md`, which reruns or stops |
| `conflicted: true`                                      | Stop and report the branch conflicts with its base, since no run will start. Rebase.                  |
| `reason: rate-limited`                                  | Stop, then read the refused reads in `${CLAUDE_SKILL_DIR}/references/ci-watch.md` for the reset       |
| The limit line, a `state: pending`, or no final record  | Stop on the unsettled read `ci-watch.md` states, reporting CI unsettled                               |
| A `reason` and no `state`, with no limit line before it | Read `${CLAUDE_SKILL_DIR}/references/ci-watch.md` for the refused reads                               |

### Settling the evidence thread

On a `passing` wake, run `canon pr evidence <number> --check --json` against the number step 8 returned. It reads the comments and edits none, so a comment a reviewer ticked stays as it is. Branch on `reason` and `owed` rather than the exit.

| Reading                                 | Route                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `settled`                               | Nothing is owed, as on a branch that changed no rendered surface, so continue                           |
| `owed`                                  | Run each step the `owed` list names, a stale preview as a missing one, then re-read once, as below      |
| Any other `reason`, such as `gh-failed` | Stop and report it, since an unread thread is not a settled one                                         |
| No record, or an unknown flag error     | The binary predates `--check`, so report the thread unread and continue without claiming it was checked |

On `owed`, invoke `canon:pr-evidence` with the number, which runs the evidence step first and then the preview the thread owes, and re-read with the same command. Continue only on `settled`, and stop on any other reading with the `reason` and the `owed` list, never looping back.

A refused preview step or a failed deploy leaves `preview` owed on the re-read, so that is the stop and not a retry. The read is a closing step, so the draft mark stays the only thing between steps 8 and 9, and a caller closing on its own block waits on the same wake.

## After completion

Output one line:

```plaintext
✅ Shipped
```

When the passing record's `running` or `advisory` list names a check, add a second line, since nothing else reports a check the watch stopped waiting on:

```plaintext
⚠️ Not required, still running: <running names>. Failed: <advisory names>
```

Drop whichever half lists nothing.

Emit nothing here when a wrapping caller states it closes on its own block, which then carries the second line itself. `auto-ship` is that caller and its block opens on a line naming the draft state, so emitting both reports one run twice. A caller that states no such thing gets this block, which is every direct invocation.
