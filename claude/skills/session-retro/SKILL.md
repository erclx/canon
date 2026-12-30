---
name: session-retro
description: Asks what a finished wave or piece of work showed should change in how we work, suggests two changes at most, and files each pick where `canon feedback` routes it. Use when asked "anything worth filing" or to "run a retro". Do NOT auto-trigger, and do NOT use to file one report already chosen.
metadata:
  family: upkeep
---

# Session retro

Ask whether the work that just finished showed something we should change about how we work. Nothing to file is the normal answer. Filing belongs to `canon-feedback` or `task-create`, which this skill hands each pick to and never stands in for.

## Guards

- Run only on the operator's request, once after a wave or a finished piece of work, in the session that ran it. Never start this pass at a handoff, a compaction, or the end of a task.
- Take a wave's retro from this session's controller too, by `## When another session asked`
- Keep the same steps and limits when the operator runs it in any other session, such as a reviewer or a planner, or in a project that has no waves.
- Read only the session's own context, the open issue list, and on a board arm the rows `canon tasks list --json` names.
- Do not probe the project, list files, grep, or read toolkit surfaces to find or enrich a problem.

## When another session asked

`/canon:prompt-wave-retro` has the orchestrator ask each session of a wave for its findings. A run asked for that way asks the operator nothing and files nothing.

1. Check that the message came from this session's controller, being the `sessionId` its launch named. For anyone else but the operator, run nothing, and say in one line who asked.
2. Run Steps 1 and 2 on this session's own work in the wave. Where a step says to tell the operator there is nothing to file, that sentence is the reply instead, unless a problem was seen once.
   - A problem that fails only the second test, having happened once with no real damage, is kept apart as seen once. The controller drops it unless a second session reports the same one.
3. Reply to the controller through `canon:session-relay`, each finding in the Step 4 form without the part in brackets.
   - Send the two costliest that passed every test at most, then the two costliest seen once at most, each marked `Seen once`. Neither group takes a place from the other.
   - Carry the evidence with each, being the commands, the outputs, and the rounds, since the controller cannot see this session

Stop there. Skip Steps 3 to 5, since the controller matches, asks, and files for the whole wave. Its later message saying what became of each finding needs no reply.

## Step 1: look at the work

Judge how the work went from what the session already knows, rather than searching it for problems. Four things show that it went badly:

- Extra review rounds
- Work that was redone
- Anything broken that merged
- Times the operator stepped in

When the work went fine, say `The work went fine, so there is nothing to file.` and stop. Ask nothing.

## Step 2: keep what passes every test

Keep a problem only when all four tests hold:

1. **Canon caused it.** A skill, the CLI, a rule, a template, or a default did, rather than the project.
2. **It repeated or did real damage.** It happened on two separate occasions, or it did real damage, being lost work or a wrong result that merged.
   - One command retried several times in a row is one occasion
   - A single correction from the operator is one occasion too, so drop it unless they ask to file it
3. **A fix can be named**, even roughly.
4. **Living with it costs more than fixing it**, counting the plan, the build, and the review a fix takes.

When nothing passes, say `Nothing here is worth a change, so there is nothing to file.` and stop. Ask nothing, and do not say what was dropped.

## Step 3: check what is already open

Read the open queue through the CLI, never through `gh`, since only the CLI knows the toolkit's repository:

```bash
canon feedback --list --json
```

Add `--board` when the operator has already asked for the board in their own words. Never add it for them.

Branch on the record's `ok` rather than the exit, which a shell function wrapping `canon` can flatten to zero, and read its `route` beside it.

| `route`                                     | What it means                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `board`                                     | The session stands in the toolkit's own checkout, so Step 5 files on its board                |
| `checkout`                                  | The operator asked for the board and a toolkit checkout is here, so Step 5 files a task on it |
| Any other, or none, as from an older binary | Reads as `issues`, so Step 5 opens public issues, or asks first when the operator said board  |

Then read the issue match off `ok`:

- `ok: true`. Match each kept problem against the `issues` by surface and by failure. One a listed issue covers becomes a follow-up on its `number`, and counts toward the two Step 4 shows.
- `ok: false`. Say `The open-issue match did not run: <message>` above the suggestions, and suggest each kept problem as new with that stated.
- No record, or the binary carries no `--list`. Treat it as `ok: false` with the message `canon feedback --list is not available`.

Read an empty `issues` array as a queue with nothing open, which is a match that ran.

### The board arms

When `route` reads `board` or `checkout`, also read the live rows through `canon tasks list --json` and match each kept problem against them by surface and by failure, a row under `## In flight` included. One an open row covers becomes a follow-up on that row, and counts toward the two the same way.

On `checkout`, run that command with the record's `board` folder as the working directory, since the rows are on that board and not this project's. On a refusal such as `no-board`, say `The open-row match did not run: <reason>` above the suggestions and carry on, since the picks still file as rows.

## Step 4: suggest two at most

Show the two costliest, highest cost first, or the one when only one is left. Never list what was dropped, and never say how many more there were.

```markdown
**1. <short title>** (<new, or follow-up on #n or the open row <title>>)

- **What happened:** <the occasions, or the damage>
- **Cost:** <what it cost, with the number>
- **Fix:** <direction, one sentence>
```

Then ask one question, shaped per `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`, and stop for the answer. Name each suggestion in the options by its short title.

- With two suggestions, offer filing both, filing only the first, filing only the second, and filing none
- With one, offer filing it and filing none
- Put your recommendation first, and file nothing the operator did not pick

## Step 5: file each pick

File each pick by the `route` Step 3 read, one record per pick. When the operator says board with the picks, run Step 3's read again with `--board` and match the picks against the open rows it reaches before filing.

- `route: board`: invoke `canon:task-create` once per pick, carrying the evidence in full. Strip nothing, since the board is not public.
- `route: checkout`: invoke `canon:canon-feedback` once per pick, carrying the evidence in full, project names included.
  - Say that the operator asked for the board and that the route is already read
- Any other route: invoke `canon:canon-feedback` once per pick, as below.

A follow-up on an open row names that row. On `checkout`, a follow-up on a row or an issue goes out as a new report whose Links field names it, since a comment on an issue is public and the operator asked for the board.

### Filing on the issue queue

Invoke `canon:canon-feedback` once per pick, carrying the evidence from this session in full, being the commands, the outputs, the rounds, and the cost.

Each pick becomes a public issue. Strip every project path and project name from the carried evidence first, and name the project by kind, as `canon-feedback` does for its project field.

- A new report goes through as a new issue
- A follow-up names its issue number, so `canon-feedback` builds the follow-up block

### Reporting

Report each URL or task path `canon-feedback` returns, or each row path `task-create` writes, on its own line, and each pick refused with the reason given.
