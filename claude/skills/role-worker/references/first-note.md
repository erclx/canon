---
title: First note
description: What a planner, a worker, and a code reviewer reread before saying work is done, how each line of the operator's note is settled, and what the report says about the unmet ones
---

# Rereading the first note

A plan, an outcome list, and a review each check their own list, and each list is somebody's summary of what was asked. Go back to what the operator wrote and settle it one line at a time.

## When it applies

Run this only when the work changes something visible, being a screen or anything else a person looks at.

- On a change nobody can see, check the outcomes alone and skip the rest of this file
- With no note, as on a dependency bump, there is nothing to settle and the report says nothing about it

## Finding the note

The note is the operator's own words that started the work. A summary of them does not count, whoever wrote it, and a plan is one.

- Take the operator's first message when they opened this work in this session. A dispatch from another session is not the note.
- Otherwise open the task file and follow what it links, being a `## Findings` line quoting the operator, the item in the `Intake:` folder, or the `Issue:` read with `gh issue view`
- Read only the lines this task covers when one note started several tasks
- Report a note the task links but this session cannot open as unread, naming the path or the issue. Never treat it as settled.

## Settling each line

Split the note into its separate asks, then set each one beside what is there now, being the running screen, the evidence screenshots, the diff, or the plan text. A yes with nothing beside it settles nothing, since a session that has read the note can still wave a line through.

| Result   | What it takes                                                                      |
| -------- | ---------------------------------------------------------------------------------- |
| Met      | You can name what on the screen or in the plan answers the line                    |
| Left out | A reason already written down, such as a plan question, a deferral, or another row |
| Asked    | Neither holds, so the operator decides                                             |

A later answer from the operator wins over the note. A line they dropped is settled by that answer and is not unmet. Where the answer replaced a line with something else, check the replacement and name the line it replaced.

## What each role does with a line

A missed line is cheapest to fix before the work is announced, so each role settles the note first.

- **Planner:** put the line in the plan, defer it with a reason, or rule it out in a plan question
- **Worker:** build a missed line the plan already covers before the pull request opens. Report any other to the controller as a follow-up row, or ask in a talk launch.
- **Code reviewer:** raise a missed line as a finding when nothing written explains it, and hold the close. Use your own words, since the comment may be public and the note is not.

## In the report

Name each line left out or asked about, one to a line, with its reason or its question. Name each line a later answer replaced. Leave the met lines out, and say nothing when every line is met.
