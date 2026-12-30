---
title: Prototype
description: The canon prototype verb that numbers a board prototype's versions and draws the version bar in a shadow root, and the traps in what a board adds to a frame
---

# Prototype

## Overview

`canon prototype` saves each version of a clickable prototype and writes the newest to its frames on the board under a version bar. Frameboard owns the frames, so the command writes only into ones that exist. `design-pick` decides when a version goes out, and nothing here reaches the design record. Start from `canon prototype --help`.

## Home

Each product surface has one project in the board's `Prototypes` folder, and `claude/skills/design-pick/references/prototype/home.md` states how a session finds it. No verb moves an older prototype there, since copying the folder and running `build` keeps every version in under a minute.

- A move is a copy, because plans and records cite frames in the old project and deleting it would break them
- A `Look:` line copied with `versions.md` still names a frame in the old project. The command checks that name only while publishing, so an old line never refuses.
- `build` refuses a folder whose versions were numbered by hand, since it lists only versions saved in `source/`. One unchanged publish starts the list.

## Layout

### `src/prototype/`

Numbers, checks, and saves a page, then builds the frames from the newest saved version and never from the page being edited.

- `versions.ts` owns `versions.md`. A person edits that file, so the next number follows the highest line or file rather than a count.
- `publish.ts` writes the page, then its line, then the board, so a stop halfway leaves no line without a file. It creates each file only when absent, so two sessions take two numbers.
- `build.ts` lists only versions whose files exist, and builds again when another session published meanwhile
- `section-styles.ts` parses the CSS between a section's marks and follows each selector to where it lands, since `#a + .b` names the section and leaves it
- A saved copy sits one folder away from the frame it was written for, so `shownPage` rewrites its `../assets/` links

### `src/prototype/bar/`

Holds the bar's markup, styles, and script, which a build inlines into the page as a declarative shadow root.

- The shadow root keeps the bar out of `canon inventory`, which reads every element under the body, and keeps the page's rules off the bar
- `all: initial` on the bar stops inherited text styles, which cross a shadow root. Custom properties cross it too, so the bar sets each one it reads.
- A scenario runs after a reload, carried across it in `sessionStorage`, so no page has to write its own reset
- Its colors and sizes are its own and never join the design record, since the bar ships in no product

## Gotchas

- Frameboard adds its fonts and token sheet to a frame and to nothing in `assets/`, so the bar copies each `style[data-frameboard]` into an older version it opens
- Frames answer from another port than the board, so a script in a frame cannot reach the board's own page
- A `keydown` handled in the bar still reaches the page's listeners unless it is stopped, since the event crosses the shadow root
- Focusing nothing after a button turns itself off drops the focus to the page, so `render` moves it to the version button
