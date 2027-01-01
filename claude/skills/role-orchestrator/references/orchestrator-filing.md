---
title: Orchestrator filing
description: Whether a row should exist before it is offered or filed, what a row the orchestrator files may claim, why it carries no count or cause, and which measurements stay in the orchestrator's seat rather than going to the planner
---

# Orchestrator filing

Read from `### Filing a row` in `role-orchestrator` before this session offers a row, files one, or places a finding in another task's `## Findings`. A pass that offers and files nothing skips this file.

## Whether a row should exist

Run the test in `${CLAUDE_SKILL_DIR}/../backlog-triage/SKILL.md` under `### Step 5: pick the verdict` and `### What is not a reach` before offering or filing a row.

- A row passing it is offered with one line naming the arm it passes
- A failing row goes as one line to the owning task's `## Findings`, or to the next task on that surface. That task may archive at merge, which is the intent for bloat.
- With no such task, put the line in this session's report and nothing on the board
- An operator decision settled in groundwork or a plan is exempt, and so is an unprompted operator ask to file
- A row the operator disputes after the offer goes to `proposal-critique`

## What a row claims

A filed row carries what this seat saw and nothing it did not measure.

- A filed row states the defect and the surface it was seen on, and stops there. Its extent and cause belong to whoever plans it.
- Where the row's shape invites a count, say in a plain sentence in the task file that it was not taken
- The board's cell has no room for it, since a `Waiting on` cell caps at two clauses per `${CLAUDE_SKILL_DIR}/../task-create/references/board.md`
- A finding placed in another task's `## Findings` is filing under a second name and takes the same rule
- An unverified cause costs more than an unverified count. A count fails loudly at re-measurement, while an unchecked mechanism sends real work the wrong way.

## Filing a landed plan

The controller runs `canon tasks from-plan <plan>` on each plan a planner lands, since the planner writes no task file. The verb takes the outcomes and operator checks from the plan's `## Outcomes`, so neither session types them.

- A row already filed is filled when it holds no outcome, or only the placeholder that repeats its title
- A plan with no row gets a new task file. Pass `--intake`, `--groundwork`, and `--issue` for the origins the landing message names, then place the row through `canon tasks place`.
- Pass `--issue` only for the row that closes the issue, per `### Which row closes an issue` below
- On `already-filed`, the task holds an outcome its title did not supply, so read it against the plan and change it through `canon tasks outcome`
- On `no-outcomes`, or a CLI without the verb, write the outcomes the landing message lists with `canon tasks outcome <stem> --reword 1=<first> --add <next>`

The record of a newly filed task carries `line`, its line in the task list, from the plan's first sentence. Read it back, and fix one that does not say what the task is about, per Step 4 of `${CLAUDE_SKILL_DIR}/../task-create/SKILL.md`.

### Filing a row with no plan

Run `canon tasks file` for a row the operator agreed to before a plan exists. It claims the label, writes the task, places it, and refreshes the task list in one call, or leaves nothing behind on a refusal.

- Pass `--title`, `--problem`, and one origin of `--issue`, `--intake`, `--groundwork`, or `--origin` with the operator's words
- Pass `--group needs-a-plan --waiting '<reason, and what it ranks against>'`, or `--group backlog` to park it
- Leave `--outcome` out while the outcomes are unsettled. The title stands in, and `canon tasks from-plan` replaces it once the plan lands.
- Read back `line`, which the first sentence of `--problem` supplies, and fix it the same way when it does not say what the task is about
- On a CLI without the verb, take `### On an older CLI` in `${CLAUDE_SKILL_DIR}/../task-create/SKILL.md`

### Which row closes an issue

An issue split over several items closes with the last of them to ship. Run `canon intake issues <folder> --json` before putting a number on a task, and read each item and task under that issue.

- Pass the number when every other item under it is declined or already shipped
- Hold it back while another item is unread, waiting on a pick, or still to ship under its own row
- Check the board and its archive for an accepted item reading `holds` with no live task, since a task carrying no `Issue:` line is not seen
- Match each accepted item to its own task before trusting a free reading, since the verb counts tasks and two that cover one item read as covering two
- On a CLI without the verb, read the item headings closing on that number with `canon intake list <folder> --json`

## Filing a bundle

A ready list can name a bundle row, items that share a file or that the operator agreed to ship together. File an agreed bundle as one task with an outcome per item, one plan, and one branch.

- File a `Bundle` row reading `agreed by the operator on <date>` without asking again. A `Kept apart` row carries the same date and leaves its items as separate rows.
- Ask the operator before filing a bundle row carrying no such date, since a bundle drops per-item revert and that is the operator's call
- Leave a small fix with no shared file as its own row unless the operator agreed to the bundle, per `### Bundle rows` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`
- Cut a dropped item with the strike form, and the rest close as one pull request

### Folding a filed row

A row already on the board joins a bundle through `canon tasks fold <row> --into <lead> --json`, which moves what the row holds onto the lead and then declines it. Run it once the operator has agreed to the bundle. After a stop halfway, run it again, since it skips what the lead already holds. Read these on the record:

- `waiting` names each row still blocked on the folded one. Reword its cell with `canon tasks block`.
- `waitedOn` is what the folded row itself waited on. Add it to the lead's cell when the bundle still waits on it.
- `board` says where the lead's row sits now, and `board.next` is the command that places a lead with no row
- On `started`, the row is already being built, so leave it to ship alone
- On `plans-differ`, have a planner join the two plans into one, link it on both rows, and run the fold again

## Which measurements stay here

What the measurement decides is the test. One deciding whether a row can start stays in this seat, and one deciding how big the row is goes to the planner, since only a sizing count commits a plan to a scope this seat cannot see whole.

- This seat keeps the blocker re-test in `${CLAUDE_SKILL_DIR}/references/orchestrator-parked.md`, the branch and conflict checks before a dispatch, and the hold refill step 7 tests
- A row under `## Needs a plan` carries no `Touches` column, so filing it unmeasured owes no file set and leaves the conflict check untouched
- A position claim in that cell names the row it outranks or the class it belongs to. Never justify a rank with a count of the defect's extent.
