---
title: Several rows
description: How a planner handed several rows offers the ones that could ship together before its first plan, being what it reads first, how it groups them, how it asks, and what it does with an answer or with none
---

# Several rows in one launch

Read this when a launch or a message hands this session more than one row, before writing the first plan. Each pull request costs its own review and merge, and only the operator can trade that against reverting each fix alone.

## When to skip the offer

Go straight to the plans, one per row, and ask nothing in these cases:

- One row is left to plan
- The launch, or a later message from the operator, already says how the rows ship. Follow it, since a second question reopens a settled one.
- No group forms under `## Group the rows`

A brief asking for one plan per task by default settles nothing. Only the operator's word on these rows does.

## Read before offering

Group on the files each row touches and never on its title, since two titles can sound alike and share nothing.

1. Read every row's task file, its `## Findings` included.
2. Open the source each one names, far enough to list the files it would change and grade its weight. The full read for a plan comes later.
3. Run the in-flight read once, and note any row another branch holds.

## Group the rows

A group becomes a bundle row, which `### Bundle rows` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md` defines.

- Group small fixes that change the same file
- Group fixes with no file in common only when each is light alone and they serve one surface or purpose
- Suggest a large or risky row on its own even when it shares a file, and give the reason
- Leave out a row that waits on another branch or on groundwork, since it would hold the rest back

## Ask once

Put every group in one question before the first plan is written, by the route the launch leaves open:

- A talk launch asks here the way `${CLAUDE_SKILL_DIR}/references/talk-session.md` states, and a hand launch with no live controller through the structured question surface
- Any other launch sends the question to its controller, which passes back the operator's answer

### What the question says

For each group, state:

- The rows, each by its label and what it fixes in a few words
- The files they share, or that they share none
- That one revert takes all of them
- The pull request count with the bundle and without it
- Any row suggested on its own, and why

## Act on the answer

Check an answer another session passes on per `${CLAUDE_SKILL_DIR}/../session-relay/references/relayed-go.md` before using it.

- Use the operator's grouping when it differs from the one offered
- Write one plan per agreed bundle and one per remaining row, naming every file in the one `plan-change` call
- Record the agreement as a settled question in the bundle's plan, as `### Bundle rows` asks
- Link the bundle's plan on each of its rows, and tell the controller which row leads. Folding the others into it is a board write this role does not make.

## When no answer comes

The operator may be away, so an open offer never stops the rows it does not cover. A dismissed question counts as no answer yet.

1. Plan the rows in no offered group first, in the order the launch gave.
2. Look for the answer again before starting on a grouped row.
3. With none by then, write a plan for each grouped row on its own. Never bundle on silence.
4. Say in the announcement that the offer went unanswered, and name the rows it covered.

### Every row is in a group

With no other row to plan first, the steps above would lapse the offer before anyone read it. End the turn on the offer instead, saying what it waits on. A controller answers either way, and its word that the operator is away starts step 3. An offer asked here waits for the operator.

### A late yes

A yes that arrives later still counts for rows no worker holds yet. Join their plans into one and link it on each row with `canon tasks plan-link <task> <plan> --replace`.
