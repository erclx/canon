---
title: Judging design rounds
description: What a judge beside a design session reads before any round, the pick it returns per round, rule rounds, the correction when no arm passes, product questions, and the verdict table's columns
---

# Judging design rounds

Read when the outcome is a design session's drawn rounds, the judge's first task. The design record and the operator's earlier picks are the criteria, and the design session sends each round.

`design-pick` and `app-drive` draw the rounds, and `${CLAUDE_SKILL_DIR}/../design-pick/references/judge.md` states how a round reaches the judge and the operator, so reach neither procedure from here.

## Read the context before any option

A judge reading the options alone agreed with the operator on about 13 of 21 recorded picks. Given the design record and the earlier picks first, it agreed on 18. Read both before opening the first round.

- Read `canon/DESIGN.md`, whose rules outrank taste
- Read the operator's earlier decisions as precedent, being each `Decision (operator)` line in the drive log the launch names
- Start on `DESIGN.md` alone when the launch names no log, as for a standalone pick, and mark a round `close call` when the record alone cannot decide it
- Read each decision the design session reports during the run before the next round, since a pick made an hour ago is precedent for this one
- Never build a profile of the operator's taste from those lines, since few carry a reason and a profile would invent one

## Judge a round

A round arrives as the finding it settles, the arms by frame name, and the options capture's path. Read every arm at every width before picking. A composite too wide to read whole takes each arm's frames one at a time, as `frameboard capture <page>/<frame> --theme <theme> --json`.

Reply with three parts, and a fourth when the round needs one:

- **Pick:** the arm's frame stem with the width dropped, such as `craft-pill-row`, or the current set to keep the surface as shipped
- **Reason:** one line naming what decided it, being a `DESIGN.md` rule or an earlier pick
- **Confidence:** `clear` or `close call`
- **Notes:** optional. A fix the pick needs before it ships, a case the arm left undrawn, or a missing arm to draw next, each naming its criteria line, or marked as the judge's read when none does

A note never moves the pick or the confidence, since the agreement figure above measures picks alone. Carry one on any reply, a `close call` or a correction included.

Mark the round `close call` whenever any of these holds:

- No rule and no earlier pick decides between the arms
- The capture cuts a frame, or the difference sits below a scrolling frame's first screen, so part of the round went unseen
- Two arms pass alike and only taste separates them

### A rule round

A round the design session names a rule round carries case frames named `arm-<id>-<case>-<px>`, per `${CLAUDE_SKILL_DIR}/../design-pick/references/rule-rounds.md`. Read every case frame of every arm before picking, and drop the case with the width when naming the pick.

- Mark the round `close call` when an arm lacks its smallest, largest, or short case frame, naming the missing case
- Mark it `close call` when an arm rests on a fixed pixel value no `canon/DESIGN.md` line backs, naming the value as a question for the operator

### When no arm passes

Send a correction in place of a pick when every arm breaks a rule or an earlier pick, naming the arm and the change, such as `B, at full width`. The design session redraws that round and sends it again, so nothing reaches the operator before the redraw.

## Answer a product question

The design session sends a product question no drawn round settles, with its options and what each changes. Reply with the option this session would suggest and one line naming the rule or earlier pick behind it, or `no read` when neither decides it.

The design session puts the question to the operator with that read as its suggestion, so write no verdict-table row for it and never answer the operator.

## The verdict table

Write the verdict table at the path the launch names, being the design session's own `evidence/` or its scratch when it keeps none, filling one row per round as its verdict goes out.

The table carries the columns `Round`, `Lean`, `Pick`, `Confidence`, `Reason`, `Notes`, and `Operator`. The design session fills `Lean` before it sends a round and `Operator` at its batch review, and this session fills the rest, leaving `Notes` empty on a reply that carried none.

- Fill the row the design session opened for the round, or add the row when none is there
- Keep every `Lean` and `Operator` cell as the design session wrote it, since a lean read after the verdict is no lean
