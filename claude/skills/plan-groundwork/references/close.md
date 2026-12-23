---
title: Groundwork close routes
description: The question a talk launch asks before close Step 1, the route close Step 4 takes to record a track's conclusion, read from the origin record, and how close Step 7 plans that conclusion in the closing session or names the handoff
---

# Groundwork close routes

Applies to close mode of `plan-groundwork`, ahead of Step 1 and at Steps 4 and 7. Read it before Step 1, since a talk launch asks a question there and Step 7 keys on the route Step 4 took.

## Ask before closing on a talk launch

A talk launch is one whose own brief says it is a talk session. Each launch sets or removes the `Talk: yes` line under `## Origin` in `README.md` to match its brief, so an earlier session's line never holds a later close. The operator is still working in a talk launch, so a close the session decides alone gets reverted.

- Ask the operator once whether the track is done, through the structured question surface, before writing `06-decision.md`
- Skip the question when the operator already said so in the session, which includes asking for the close. A brief chaining the close or a plan after it does not count.
- Until they say yes, keep working notes in a topic file at `02` through `05`, never in `06-decision.md`
- After a no, go on with the track and wait for the operator to call it done, rather than asking again
- Close without asking on any other launch, since nobody may be there to answer

## Close routes

Read the route from the origin record in `README.md`, never from the launch string, which a compaction drops. A launch names a controller only by a `Controller: <sessionId>` line. A roster name prefix is no test, since a controller can carry any name.

| Launch named             | Step 4 does                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| A task                   | Writes the conclusion into that task as a `Groundwork:` origin line and a finding, and creates no second file |
| A controller and no task | Writes no task file and claims no label, and hands the conclusion to the controller, which places the row     |
| Neither                  | Writes one task file in `.canon/tasks/` and places its row through `task-create` Step 4                       |

The handoff rides the close announcement `role-planner` already owes, as one message, since a second one is a second thing the controller reconciles. It carries the track path, the decision in one line, and the origin lines a task file would open with.

A track opened from an intake item cites the item for the verdict rather than restating it. Its origin lines carry `Intake:` with the item number beside `Groundwork:`, on the handoff and in a new task file alike, so the row files from the item's bundle. A new task file takes the shape `${CLAUDE_SKILL_DIR}/../task-create/references/tasks.md` fixes.

## Planning the conclusion

The session that measured holds the evidence, so it plans the row by default rather than leaving a cold planner to re-read the same code. Skip this step when the conclusion is to do nothing, and hand off instead when the bar `role-planner` states under `### Planning what this session measured` holds.

| Step 4 route             | Step 7 does                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| A task                   | Invokes `canon:plan-change` on that task                                                       |
| A controller and no task | Says in the close announcement that this session is planning, and waits for the row named back |
| Neither                  | Invokes `canon:plan-change` on the task file Step 4 wrote                                      |

Under a controller, plan only the row it names back, invoke `canon:plan-change` on it, and write no task file. The close announcement says one of two things, that this session is planning or that it hands off and why, so the controller never launches a second planner beside this one.

- A launch that already chains `plan-change` after the close runs it once, here
- An item Step 5 routed through `plan-intake` is planned only once its `You:` slot is answered and its row is named back
- Each plan is written under `plan-change`'s own write scope, which the rule above does not reach
