---
title: Look rounds
description: How a round that decides a whole page's look draws each arm from header to footer beside its device frames, covering when it applies, the names, the placing, and the height limit
---

# Look rounds

Read before the first frame of a round that decides how a whole page looks, such as its direction, palette, or type across every section. A device frame opens on the first screen alone, so the operator is asked about a page most of which they cannot see.

A round about one section, a component, or an app screen that fits its window draws as `drawing.md` beside this file states and needs none of this.

## The frames of an arm

Each arm shows the page twice, whole for the look and in its devices for the first screen.

- One whole-page frame from header to footer, at the widest width the round draws, with no device and no `--scroll`, fitted after it is written
- One device frame at each of the round's widths, added with `--device on --scroll` as every arm's is
- Write the same document into all of them, so the whole page and the first screens never differ
- Draw arm `0` the same way, since the shipped page is what the others are read against

Name the whole-page frame `arm-<id>-page-<px>`, which reads as a pick of its arm. The device frames keep `arm-<id>-<px>`.

### Every section filled

Draw every section the page ships with, in page order. A section the round leaves alone keeps its shipped content in the arm's look, since an empty band reads as a design choice.

## Placing them

The whole page leads the group, and the device frames follow it on the same top line.

- Put the whole-page frame at the group's x
- Start the first device column 160px past its right edge, and space the rest per `### Inside a group` in `drawing.md`
- Count the whole-page frame in the group's width when a row wraps
- Wrap all of them in the arm's section

A whole page is tall, so a few arms can pass the height limit. Keep the rule in `### A row that outgrows the page`, which continues the round on the page's `-2` at a row boundary, and never crop a page to fit.

## Before it goes out

- Name both kinds of frame in the question, the whole page first, and mark them all with `frameboard show`
- Measure a page holding a full-width picture on wide screens, per `## Wide screens` in `widths.md` beside this file
