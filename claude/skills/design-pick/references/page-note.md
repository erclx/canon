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

Add it with no device, write the document to the `path` the record reports, by `session-worktree`'s route from a linked worktree or background session, then fit it:

```bash
frameboard frame add <page>/page-note-640 --width 640 --x <x> --y <y> --root <board> --project <project> --json
frameboard frame fit <page>/page-note-640 --root <board> --project <project> --json
```

Capture the page and look at the note in both themes before handing the page address over. Hide the note for a composite that would pass 16,384px across with it, and bring it back with `--off`.

## The card

Every note shares one card, so a reader knows a note on sight. A band across the top says what it is about.

| Band class | Color | Meaning       |
| ---------- | ----- | ------------- |
| `pick`     | Blue  | Picked        |
| `open`     | Amber | Still open    |
| `info`     | Gray  | Anything else |

Each band color has that one meaning, so nothing else in a note uses blue or amber as a signal. Start from this document, and keep only the parts the note needs:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Page note</title>
    <style>
      :root {
        color-scheme: light dark;
      }
      [data-theme='light'] {
        color-scheme: light;
      }
      [data-theme='dark'] {
        color-scheme: dark;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        background: light-dark(#eceef1, #1b1f26);
        color: light-dark(#1f2328, #f0f6fc);
        font:
          20px/1.5 'Noto Sans',
          'Segoe UI',
          Arial,
          sans-serif;
      }
      h1,
      h2,
      p,
      ul,
      ol {
        margin: 0;
      }
      ul {
        padding-left: 24px;
      }
      ol {
        padding-left: 28px;
      }
      li + li {
        margin-top: 4px;
      }
      .card {
        width: 640px;
        padding: 32px 36px;
        background: light-dark(#fff, #0d1117);
        border: 1px solid light-dark(#d1d9e0, #3d444d);
        border-radius: 8px;
      }
      .band {
        margin: -32px -36px 24px;
        padding: 16px 36px;
        border-radius: 7px 7px 0 0;
        color: #fff;
        font-size: 26px;
        font-weight: 600;
        line-height: 1.3;
      }
      .pick {
        background: #1f6feb;
      }
      .open {
        background: #9a6700;
      }
      .info {
        background: #57606a;
      }
      h2 {
        margin: 20px 0 4px;
        font-size: 18px;
      }
      .call {
        margin-top: 24px;
        padding: 14px 18px;
        border-radius: 6px;
        background: light-dark(#eef1f4, rgb(33 40 48));
      }
      .last {
        margin-top: 20px;
        color: light-dark(#59636e, #9198a1);
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1 class="band open">Still open: the rename</h1>
      <p>One sentence that says the point.</p>
      <h2>A small heading</h2>
      <ol>
        <li>A step</li>
      </ol>
      <p class="call">The one thing that causes damage if missed.</p>
      <p class="last">A quiet last line.</p>
    </main>
  </body>
</html>
```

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
