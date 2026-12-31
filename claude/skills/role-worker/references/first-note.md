---
title: First note
description: What a planner, a worker, and a code reviewer reread before saying work is done, how each line of the operator's note is settled, and what the report says about the unmet ones
---

# Rereading the first note

A plan, an outcome list, and a review each check their own list, and each list is somebody's summary of what was asked. Go back to what the operator wrote and settle it one line at a time.

## When it applies

Run this only when the work changes something visible on a rendered surface. A typo, a comment, or a reworded CLI message is not one, and takes the outcome check alone with the rest of this file skipped.

| Role          | What counts as visible                                                               |
| ------------- | ------------------------------------------------------------------------------------ |
| Planner       | The plan changes a rendered surface                                                  |
| Worker        | `canon design classes --changed --json` returns a non-empty `painted` list           |
| Code reviewer | The pull request carries an `## Evidence` comment, or changes a page or a stylesheet |

## Finding the note

The note is the operator's own words that started the work. A summary of them does not count, whoever wrote it, and a plan is one.

- Take the operator's first message when they opened this work in this session. A dispatch from another session is not the note.
- Otherwise open the task file and look for a `## Findings` line quoting the operator, then follow its `Groundwork:`, `Intake:`, and `Issue:` lines, reading an issue with `gh issue view`
- Read only the lines this task covers when one note started several tasks

### When no note turns up

A missing note and a fully met one would otherwise read the same in the report.

- Report the note as not found, naming each place you looked, and never treat it as settled
- Report a linked note this session cannot open the same way, naming the path or the issue
- As the code reviewer, give it one line in the review comment and close without it. It is never a finding, since the worker cannot produce a note that does not exist.
- Say nothing for work nobody asked for in words, such as a dependency bump

## Settling each line

Split the note into its separate asks, then set each one beside what is there now, being the running screen, the evidence screenshots, the diff, or the plan text. A yes with nothing beside it settles nothing, since a session that has read the note can still wave a line through.

| Result   | What it takes                                                                         |
| -------- | ------------------------------------------------------------------------------------- |
| Met      | You can name what on the screen or in the plan answers the line                       |
| Left out | A reason already written down, such as a plan question, a deferral, or a task finding |
| Asked    | Neither holds, so the operator decides                                                |

A later answer from the operator wins over the note. A line they dropped is settled by that answer and is not unmet. Where the answer replaced a line with something else, check the replacement and name the line it replaced.

## What each role does with a line

A missed line is cheapest to fix before the work is announced, so each role settles the note first.

- **Planner:** put the line in the plan, defer it with a reason, or rule it out in a plan question
- **Worker:** build a missed line the plan already covers before the pull request opens. Any other is a follow-up row, or a question in a talk launch.
  - Write that line and why it was left out with `canon tasks finding <task> "<line and reason>"`, as well as reporting it to the controller, since the reviewer never sees that message
- **Code reviewer:** raise a missed line as a finding when neither the plan nor the task's `## Findings` explains it. Use your own words, since the comment may be public and the note is not.

## In the report

Name each line left out or asked about, one to a line, with its reason or its question. Name each line a later answer replaced. Leave the met lines out, and say nothing when a note was found and every line is met.
