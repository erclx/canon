---
title: Page note
description: When a board page takes a note beside its designs, where the note sits, the banded card it is drawn in, what may go inside, and the template for a picked design
---

# Page note

Read when the operator asks for a note on a board page, and when a pick changes on a page that holds one. A page note is a frame a reader sees beside the designs. Frameboard's own `notes` verbs list requests left for a session, so never write or answer a page note through them.

## Contents

- [When](#when)
- [Where](#where)
- [The card](#the-card)
- [Inside the card](#inside-the-card)
- [A picked design](#a-picked-design)

## When

A note is the operator's to ask for, and an ask for one draws no round and asks for no pick.

- Write one only when asked, for one page or for every page of a board
- Update the note in the same step as whatever it states, such as a new pick, and say so in the reply
- Keep one note per page, so a second ask adds to the card and never makes another
- Treat the note as a copy. The topic file or the pick's own record holds the decision.

Reach the board per `board.md` beside this file, and use the project and page the ask names. Ask which page when it names none and `frameboard selection` answers nothing.

## Where

The left column is free beside every row, so adding a note moves no other frame.

- Place it 400px left of the first design, level with the top of the row it is about, so at x -1040 when that design sits at x 0
- Place it 80px under the caption, at the caption's x, on a page whose row opens on one
- Place it 400px left of the caption instead where it would reach the next row's caption, since that frame stays put
- Count its height in its row, so a later row starts below whichever ends lower

Add it with no device, write the filled card to the `path` the record reports, by `session-worktree`'s route from a linked worktree or background session, then fit it:

```bash
frameboard frame add <page>/page-note-640 --width 640 --x <x> --y <y> --root <board> --project <project> --json
frameboard frame fit <page>/page-note-640 --root <board> --project <project> --json
```

Capture the note and look at it in both themes before handing the page address over:

```bash
frameboard capture <page>/page-note-640 --root <board> --project <project> --json
```

A composite of the page refuses past 16,384px across. Where the note takes it past that, hide the note for the composite alone, and bring it back before the link goes out:

```bash
frameboard frame hide <page>/page-note-640 --root <board> --project <project> --json
frameboard frame hide <page>/page-note-640 --off --root <board> --project <project> --json
```

## The card

Every note shares one card, so a reader knows a note on sight. A band across the top says what it is about.

| Band class | Color | Meaning       |
| ---------- | ----- | ------------- |
| `pick`     | Blue  | Picked        |
| `open`     | Amber | Still open    |
| `info`     | Gray  | Anything else |

Each band color has that one meaning, so nothing else in a note uses blue or amber as a signal.

Copy `${CLAUDE_SKILL_DIR}/../design-pick/assets/page-note.html` for each note, set the band's class and text, and keep only the parts the note needs. Leave its styles as they are.

## Inside the card

The content is free, so a note about something other than a pick copies no heading from the template below.

- Draw a visual when the change can be seen and the old state is nowhere else on the page, such as old and new colors
- Write a few steps in a row as a numbered list, and draw a flow only when it branches or loops
- Use one callout at most, in the neutral tint, for the thing that causes damage if missed
- Give a drawing a text label for a screen reader, and make it with inline HTML or SVG
- Leave out decorative icons and pictures

## A picked design

Copy each line from the written decision, since the note is only as current as its last update.

```text
Band, blue: Picked: <frame>
First line: <the verdict in one sentence>
Changed: <up to three lines, or a visual, against what was there before>
Must contain: <what the build has to include, one line each>
Last line: Picked on <date>. Built by <task>, left out until a task exists.
```
