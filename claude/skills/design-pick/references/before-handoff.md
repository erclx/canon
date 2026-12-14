---
title: Before the handoff
description: The checks a design-pick round takes once its capture is back and before the operator sees it, being the design-taste preflight, a read of every arm against that skill's catalog of tells, and a test of a behavior round's arms against the requirements record's non-goals
---

# Before the handoff

Read at Step 3 on every round, once the capture is back and before the link goes out. A round the operator rejects as generic usually shows a look the taste skill already catalogs, and the session that drew it is the cheapest place to catch it.

Run it on a later round as on the first, since a correction can land a round in a look the first one never had.

## The preflight

The preflight is the taste skill's own last filter, run here against the round as drawn.

- Run `${CLAUDE_SKILL_DIR}/../design-taste/references/preflight.md` against the round
- Tick a box on what the composite shows, never on what an arm was meant to show
- Treat a box a drafted arm cannot tick as unfinished work. Fix the arm and capture again before handing over.

## The tells

A tell is a look a model reaches for by default, and one arm showing it spends an option the operator needed.

- Read each arm's composite against `${CLAUDE_SKILL_DIR}/../design-taste/references/tells.md`, the whole catalog and not the ten the taste skill's body lists
- Name the tell and the arm in one line where an arm shows one, then redraw that arm and capture again

## The non-goals

A round whose arms show what the product does, such as a storyboard or a demo flow, can draw a feature the project ruled out. One storyboard arm showed such a feature through two judged rounds and an operator approval before anyone caught it.

- Read each arm of such a round against the non-goals and constraints of the requirements record, at `canon/REQUIREMENTS.md` where the toolkit installed it
- Name the arm and the line ruling its feature out where one shows it, then redraw the arm without the feature and capture again
- Skip the test on a round of looks, such as a palette or a type scale, and where the project keeps no requirements record

## The shipping state

Arm `0` shows what ships, so none of these checks redraws it.

- Leave arm `0` as it is where it fails a box, shows a tell, or shows a ruled-out feature, since the baseline is what the operator compares against
- Name that box, tell, or feature beside the link, so the operator reads the fault as the shipping state's

## What the handoff says

Say in one line beside the link that the preflight ran and the catalog was read, and on a behavior round that each arm was read against the non-goals. Whatever arm `0` failed follows it, since a box nobody mentions reads as a pass.
