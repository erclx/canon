---
title: Backlog reference
description: When a task is parked in the backlog folder rather than rowed on the board, why the two surfaces split, and what the folder holds
---

# Backlog reference

Applies to `.canon/tasks/backlog/`, the folder parked tasks sit in. The board's groups, cells, and ordering are in `board.md` beside this file.

A task sits on the board when it would plausibly be planned within the next few waves, and in the backlog folder otherwise. Restate that judgment whenever the board is swept, since a backlogged task rises when the work in front of it lands and a board row falls when it stops being near-term.

## Why a split

A test over age or origin was the alternative, and neither predicts what gets picked next. Leaving everything on the board produces a group too long to rank.

- The split keeps the board short enough for its order to be read, at the cost of a second surface
- The trade pays only while the backlog carries no order, no groups, and no readiness claim
- A folder keeps every file loose in `.canon/tasks/` live work, which a list beside the live tasks never did

## Shape

Nothing is deleted. A parked task keeps its file, findings, and frontmatter, and only its folder changes.

- `canon tasks place <stem> --group backlog` takes the row off the board and moves the file in, and any other group moves it back out
- Both directions rewrite the links in the task and the links other tasks and the board hold to it, so never move the file by hand
- `index.md` there is generated from the files, sorted by filename, so no position in it reads as a queue
- A reason for parking a task goes under its own `## Findings`, since a generated index has no room for one

Add no fourth readiness group in place of the folder. A backlog makes no readiness claim, only that nobody has scheduled the task, a fact about attention rather than whether the work can start.

## A board from before the folder

An older board lists its parked tasks in `.canon/tasks/backlog.md`, and every `canon tasks` command still reads that list. Move it over with `canon migrate backlog-folder`, which reports first and writes under `--write`. Placing or parking a task that list holds also takes its line off, and moves any note on the line into the task's `## Findings`.
