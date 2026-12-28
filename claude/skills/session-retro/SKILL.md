---
name: session-retro
description: Lists this session's toolkit friction as a ranked shortlist, matched against what is open, and files each pick where `canon feedback` routes it. Use when asked "anything worth filing" or to "run a retro". Do NOT auto-trigger, and do NOT use to file one report already chosen.
metadata:
  family: upkeep
---

# Session retro

Turn what this session cost into toolkit feedback with evidence behind it. The scan, the filter, and the issue match run here. Filing belongs to `canon-feedback` or `task-create`, which this skill hands each pick to and never stands in for.

## Guards

- Run only on the operator's request. Never start this pass at a handoff, a compaction, or the end of a task.
- Read only the session's own context, the open issue list, and on a board arm the rows `canon tasks list --json` names.
- Do not probe the project, list files, grep, or read toolkit surfaces to find or enrich a candidate.

## Step 1: collect candidates

Read the session for friction that actually happened, being each of these that the session holds:

- An extra session, a relaunch, or a second worker on one row
- An extra review round, or a fix the review sent back
- A wait, such as a stalled verb, a timeout, or a check waited on by hand
- A wrong output a later step had to repair, or a refusal from a verb, a gate, or a hook
- An operator intervention, being a correction, a repeated question, or a manual step

Write each as one line naming what happened and what it cost. A friction the session only imagines is no candidate.

When the session holds none, say `No toolkit friction in this session, so nothing to propose.` and stop. Never stretch a candidate to fill the list.

## Step 2: filter

Read `${CLAUDE_SKILL_DIR}/references/filter.md` on reaching this step, for the six tests, the order they run in, and the shortlist's shape. Test 5 needs the issue list from Step 3, so run tests 1 to 4 first.

Record the first test each dropped candidate fails. A candidate dropped without its test reads as one that was never weighed.

## Step 3: match the open feedback issues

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

- `ok: true`. Match each surviving candidate against the `issues` by surface and by failure. A candidate a listed issue covers becomes a follow-up on its `number`, unless the issue is an open digest.
- `ok: false`. Say `The open-issue match did not run: <message>` above the shortlist, and propose every survivor as new with that stated.
- No record, or the binary carries no `--list`. Treat it as `ok: false` with the message `canon feedback --list is not available`.

Read an empty `issues` array as a queue with nothing open, which is a match that ran.

### The board arms

When `route` reads `board` or `checkout`, also read the live rows through `canon tasks list --json` and match each surviving candidate against them by surface and by failure, a row under `## In flight` included. A candidate an open row covers becomes a follow-up on that row, unless the row is an open digest.

On `checkout`, run that command with the record's `board` folder as the working directory, since the rows are on that board and not this project's. On a refusal such as `no-board`, say `The open-row match did not run: <reason>` above the shortlist and carry on, since the picks still file as rows.

### An open digest

An issue or row carrying the phrase `minor friction digest` is an open digest, which covers no candidate under test 5 in `filter.md`. A candidate matching one of its lines has now recurred, so it graduates.

- Show it under `## Worth filing` as a report of its own, labeled graduated from that digest, since graduating lifts it over the floor
- Leave the open digest as it is, adding no follow-up to it
- A candidate matching nothing in it reads as new, so it sorts by the floor like any other

## Step 4: present the shortlist

Run tests 5 and 6 on each survivor, then merge by surface and sort by the cost floor per `filter.md`. Show the reports, the digest, and the dropped list in the shape it fixes, and stop for the operator's pick. File nothing the operator did not pick.

### Asking for the picks

Ask for one choice whose first option is the suggested set, shaped per `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`. Suggest the reports worth filing now, and name every survivor by its short title, so the operator picks by the names the list shows.

- Name the digest as in the set or left out, since it files a record too and goes out only on the operator's word
- Beside the set, offer two options, going through the reports one by one and filing none. Read none as the answer for every survivor, and ask nothing more.
- Go one by one only when the operator picks that option. Give each survivor its own question, four to a call, highest cost first and the digest last.
- Leave a survivor unasked there only when the operator stops the questions, and say which ones those were

## Step 5: file each pick

File each pick by the `route` Step 3 read, one record per pick. When the operator says board with the picks, run Step 3's read again with `--board` and match the picks against the open rows it reaches before filing. A picked digest is one record holding every digest line, never one record per line.

- `route: board`: invoke `canon:task-create` once per pick, carrying the evidence in full. Strip nothing, since the board is not public.
- `route: checkout`: invoke `canon:canon-feedback` once per pick, carrying the evidence in full, project names included.
  - Say that the operator asked for the board and that the route is already read
- Any other route: invoke `canon:canon-feedback` once per pick, as below.

A follow-up on an open row names that row. On `checkout`, a follow-up on a row or an issue goes out as a new report whose Links field names it, since a comment on an issue is public and the operator asked for the board.

### Filing on the issue queue

Invoke `canon:canon-feedback` once per pick, carrying the candidate's evidence from this session in full, being the commands, the outputs, the rounds, and the cost.

Each pick becomes a public issue. Strip every project path and project name from the carried evidence first, and name the project by kind, as `canon-feedback` does for its project field.

- A new report goes through as a new issue
- A follow-up names its issue number, so `canon-feedback` builds the follow-up block
- A project-only candidate the operator picks anyway goes to the project's own board through `task-create`, never to the toolkit

### Filing a digest

File a picked digest in the fields `filter.md` fixes under `## Digest`, so `canon feedback` or `task-create` gets a surface, an observation, and a fix for every line. File a graduated pick as a new report, carrying the open digest's number or row title as evidence that it recurred.

### Reporting

Report each URL or task path `canon-feedback` returns, or each row path `task-create` writes, on its own line, and each pick refused with the reason given.
