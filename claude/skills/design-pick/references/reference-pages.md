---
title: Reference pages
description: How a page that shows states or rules rather than options is laid out on the board, covering one frame per state, the groups and their sections, text documents, and what the page leaves out
---

# Reference pages

Read before drawing a page nobody picks from, such as the thirty states of one component or the rules a set of screens follows. `drawing.md` beside this file lays out rounds of options, and states drawn as arms read as a choice that is not being offered.

## Frames

Draw one frame per state, so each can be found by name, marked, and linked on its own.

- Name it `<kind>-<state>-<px>`, such as `error-offline-1280`
- Label it inside the frame with its state, since a composite draws no captions
- Fit it with no device, unless the state is a whole screen
- Draw at the widest width, and at phone too only where the state changes the layout there
- Keep a text document, such as a list of rules, as one frame rather than one per rule

## Groups

Group the frames by kind, such as loading, errors, and selection, and give each kind a section of its own.

- Put a group's states side by side, 80px apart, and wrap the row before it passes 16,000px
- Stack the groups down the page in the order a person meets them
- Wrap each group in a section named `<kind>`, and leave a text document in one named for its topic
- Space the groups per `## Spacing from section boxes` in `sections.md` beside this file, which holds for any stacked groups
- Continue on `<page>-2` past 16,000px tall, starting it on a whole group

## What it leaves out

The page records what is, so nothing on it asks for an answer.

- Draw no arm ids, no arm `0`, and no `picked` or `muted` tone
- Ask no pick question over it, and hand it over as a page to read
- Open a round on a page of its own when a state turns out to need a decision
