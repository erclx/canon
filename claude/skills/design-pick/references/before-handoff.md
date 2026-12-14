---
title: Before the handoff
description: The checks a design-pick round takes once its capture is back and before the operator sees it, being the design-taste preflight and a read of every arm against that skill's catalog of tells
---

# Before the handoff

Read at Step 3 on every round, once the capture is back and before the link goes out. A round the operator rejects as generic usually shows a look the taste skill already catalogs, and the session that drew it is the cheapest place to catch it.

Run it on a later round as on the first, since a correction can land a round in a look the first one never had.

## The preflight

The preflight is the taste skill's own last filter, run here against the round as drawn.

- Run `${CLAUDE_SKILL_DIR}/../design-taste/references/preflight.md` against the round
- Tick a box on what the composite shows, never on what an arm was meant to show
- Treat a box that cannot be ticked as unfinished work. Fix the arm and capture again before handing over.

## The tells

A tell is a look a model reaches for by default, and one arm showing it spends an option the operator needed.

- Read each arm's composite against `${CLAUDE_SKILL_DIR}/../design-taste/references/tells.md`, the whole catalog and not the ten the taste skill's body lists
- Name the tell and the arm in one line where an arm shows one, then redraw that arm and capture again
- Leave arm `0` as it is where the shipping state shows a tell, and say so beside the link, since the baseline is what the operator compares against

## What the handoff says

- Say in one line beside the link that the preflight ran and the catalog was read
- Name any box left unticked and why, since a box nobody mentions reads as a pass
