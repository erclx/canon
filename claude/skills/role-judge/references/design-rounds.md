---
title: Judging design rounds
description: What a judge beside a design session reads before any round, the requirements read a behavior round adds, the pick it returns per round, rule rounds, the correction when no arm passes, the arm a ruled-out feature drops, product questions, and the verdict table's columns
---

# Judging design rounds

Read when the outcome is a design session's drawn rounds, the judge's first task. The design record and the operator's earlier picks are the criteria, with the requirements record beside them for a round that shows product behavior, and the design session sends each round.

`design-pick` and `app-drive` draw the rounds, and `${CLAUDE_SKILL_DIR}/../design-pick/references/judge.md` states how a round reaches the judge and the operator, so reach neither procedure from here.

## Read the context before any option

A judge reading the options alone agreed with the operator on about 13 of 21 recorded picks. Given the design record and the earlier picks first, it agreed on 18. Read both before opening the first round.

- Read `canon/DESIGN.md`, whose rules outrank taste
- Read the operator's earlier decisions as precedent, being each `Decision (operator)` line in the drive log the launch names
- Start on `DESIGN.md` alone when the launch names no log, as for a standalone pick, and mark a round `close call` when the record alone cannot decide it
- Read each decision the design session reports during the run before the next round, since a pick made an hour ago is precedent for this one
- Never build a profile of the operator's taste from those lines, since few carry a reason and a profile would invent one

### A surface the record does not cover

Read `${CLAUDE_SKILL_DIR}/../design-taste/SKILL.md` with its `references/kinds.md` and `references/tells.md` when `canon/DESIGN.md` says nothing about the surface a round draws. They rank under the record and the earlier picks and above taste. Say in **Reason** which of them decided.

### A round that shows product behavior

A round shows product behavior when its arms depict what the product does, as a storyboard, a demo flow, or a prototype does. A round of looks, such as a palette, a type scale, or a layout, shows none and keeps the two reads above alone, which are the reads the agreement figure was measured on.

- Read the requirements record's goals, constraints, and non-goals before judging a behavior round, at `canon/REQUIREMENTS.md` where the toolkit installed it
- Rank the record with `canon/DESIGN.md` above taste, so an arm showing a feature it rules out is never the pick
- Judge the round on the two reads above where the project keeps no requirements record, and raise no `close call` for the missing file

## Judge a round

A round arrives as the finding it settles, the arms by frame name, and a folder of pictures, one per frame and theme, with a tall frame cut into sections. Read every arm at every width before picking, from that folder.

Capture a frame that came without a picture, giving the board's own folder, since the bare command finds no board from the repository root:

```bash
frameboard capture <page>/<frame> --root <main-root>/.canon/board --project <project> --out <folder> --json
```

Write no script to cut or resize a picture. Ask the design session for a sections capture when a frame is too tall to read, and mark the round `close call` when a capture is refused, such as on a missing font.

Reply with three parts, and a fourth when the round needs one:

- **Pick:** the arm's frame stem with the width dropped, such as `craft-pill-row`, or the current set to keep the surface as shipped
- **Reason:** one line naming what decided it, being a `DESIGN.md` rule, an earlier pick, or a `design-taste` line where neither covers the surface
- **Confidence:** `clear` or `close call`
- **Notes:** optional. A fix the pick needs before it ships, a case the arm left undrawn, or a missing arm to draw next, each naming its criteria line, or marked as the judge's read when none does

A note never moves the pick or the confidence, since the agreement figure above measures picks alone. Carry one on any reply, a `close call` or a correction included.

Mark the round `close call` whenever any of these holds:

- No rule, earlier pick, or `design-taste` line decides between the arms
- The capture cuts a frame, or the difference sits below a scrolling frame's first screen, so part of the round went unseen
- Two arms pass alike and only taste separates them

### A page a stranger reads

A round drawing a landing or pricing page arrives with a list of its claims, each beside what proves it. By then this session knows the product, so a plain read passes lines a stranger cannot follow.

- Run the cold read in `${CLAUDE_SKILL_DIR}/../ui-craft/references/page-copy.md` on each arm, closed tabs and menus included, with `copy.md` beside it
- Ask the design session for the claim list when none came, and mark the round `close call` until it does
- Put each line that fails in **Notes**, quoting it and naming the flag

### A rule round

A round the design session names a rule round carries case frames named `arm-<id>-<case>-<px>`, per `${CLAUDE_SKILL_DIR}/../design-pick/references/rule-rounds.md`. Read every case frame of every arm before picking, and drop the case with the width when naming the pick.

- Mark the round `close call` when an arm lacks its smallest, largest, or short case frame, naming the missing case
- Mark it `close call` when an arm rests on a fixed pixel value no `canon/DESIGN.md` line backs, naming the value as a question for the operator

### When no arm passes

Send a correction in place of a pick when every arm breaks a rule or an earlier pick, naming the arm and the change, such as `B, at full width`. The design session redraws that round and sends it again, so nothing reaches the operator before the redraw.

An arm of a behavior round showing a feature the requirements record rules out, as a non-goal or by a constraint, drops out of the pick whatever the other arms do. Pick among the rest, so one ruled-out arm never holds the whole round.

- Name the excluded arm in **Notes** with the feature and the line that rules it out, so the design session and the operator both see which arm was dropped and why
- Send the correction above in place of a pick where every other arm fails too, naming the ruled-out arm with the rest

## Answer a product question

The design session sends a product question no drawn round settles, with its options and what each changes. Reply with the option this session would suggest and one line naming the rule or earlier pick behind it, or `no read` when neither decides it.

The design session puts the question to the operator with that read as its suggestion, so write no verdict-table row for it and never answer the operator.

## The verdict table

Write the verdict table at the path the launch names, being the design session's own `evidence/` or its scratch when it keeps none, adding one row per round as its verdict goes out. The file holds that table alone.

The table carries the columns `Round`, `Lean`, `Pick`, `Confidence`, `Reason`, `Notes`, and `Operator`. The design session fills `Lean` after the verdict and `Operator` once the operator answers, and this session fills the rest, leaving `Notes` empty on a reply that carried none.

- Leave `Lean` empty in a new row, never ask for it, and keep every `Lean` and `Operator` cell as the design session wrote it
- Give a numbered change a row reading `change <n>` in `Round` and `agree` or `disagree` in `Pick`, with its reason and no confidence
- Give a round judged again a new row under the first, reading `<round>, build <n>` in `Round`, or `<round>, redraw` for still frames, and leave the first row as it was
- Leave an older file holding a findings table too as it stands, and start `findings.md` for new findings
