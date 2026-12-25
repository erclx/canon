---
title: Design
description: DESIGN.md as a generated record, the token module and component layer it renders from, the token preview the landing page embeds, and the reference folder `bun run design:sync` writes
---

# Design

## Overview

`canon/DESIGN.md` holds visual intent, being a short Overview, one-line rules, and a table naming what each role is for. This repository's record is generated from `src/design/tokens.ts` by `canon design regen`, and the `design` gate stage checks it for drift. A target writes its record by hand with no values.

The same stage drift-checks the landing page's token preview, and that drift is what paints a `src/design/` change, since the `[painted]` table of `canon/config/app.toml` leaves those sources unpainted.

## Layout

### `src/design/`

Owns the token module, the component layer, the renderers, the markdown parser, and the contrast reading. `behavior.ts` reads the record's `## Behavior` rows for both `canon intake drive-check` and `canon records validate plans`, so the two match a row one way.

- `tokens.ts` holds the values and `REVIEWED`, which the record's frontmatter renders. Its values come from the sheets in `canon/design/foundations/`, and its accent is the mark's pip pair.
- `components.ts` holds the component layer, since the record keeps CSS class names out. `template.ts` reads its rules, the preview, and the favicon from `templates/`.
- `document.ts` renders and `regen.ts` writes the record. `css.ts` builds the stylesheet, `budget.ts` counts prose, and `audit.ts` with `themes.ts` checks tokens per theme.
- `parse.ts` and `render.ts` write the token preview the landing page embeds, and `prose()` reads only Overview, Motion, and Iconography, so no other rule reaches it
- `renderDesignDoc` has no verb, and `bun run web:previews` is its only caller, so `render.ts` is live even with nothing in `src/` importing it

### `src/design/fixtures/`

Holds the config texts both device class readers are tested on, each read as `canon/config/app.toml` and as the `device-classes.toml` before it. A grammar change lands in both readers and here.

- `device-classes.ts` reads the table through `src/config/app.ts` for `canon design classes`, the lift, and the gate
- The shipped harness `tooling/web/configs/e2e/screenshot.ts` carries its own copy, since a target cannot import the CLI

### `canon/design/`

Holds the accepted frames landed before picks stayed on the board. A new pick is a locked board frame a plan cites by path, never copied here. `bun run design:sync` writes the folder from the board at the main worktree root through Frameboard's `references sync`, run from the `frameboard` on PATH, the same install that serves and checks the board.

- `frames.json` maps each `<group>/<name>` to a board frame as `<project>/<page>/<frame>`. `canon indexes regen` writes `index.md` from the hand-written `<group>.md` beside each folder.
- Each frame links `assets/<project>/`, holding every font and script it loads, so two projects' assets of one name land apart. oxfmt and oxlint skip it.
- The sync removes a file below the folder's first level that no mapping writes. `--check` names it as stray and exits 14, while a PNG whose bytes alone differ only warns.
- The output rests on two unpinned installs, the `frameboard` on PATH and the checkout's oxfmt, which formats each frame. A stale `node_modules` reads as drift, so run `bun install` first.
- CI never runs the check, since `.canon/board/` is gitignored and CI holds no copy, so drift between board and record surfaces only when a session runs the sync

### `canon/design/landing/`

The one group nested a level, a folder per section to mirror `web/src/components/sections/`, each frame keyed `landing/<section>/<width>` in `frames.json`.

- The width is `desktop`, `tablet`, or `phone`, and no file repeats its section's name, which the folder-echo gate fails
- Frameboard 0.31.0 is the floor for a nested key. An older `frameboard` on PATH refuses one, or writes the flat shape back.
- A frame here links `../../assets/`, one `../` per level below `canon/design/`

### Other folders

The skills and docs around the module each own one slice.

- `claude/skills/design-record/` owns the record's standard and the reference folder's, and the steps that carry a pick's values into the record and keep the folder a project already has
- `claude/skills/design-taste/` owns the layer model, the coherence locks, and grey-boxing, and `governance/rules/ui/craft.md` routes rendered-surface and `canon/DESIGN.md` edits to it
- `assets/brand/mark.svg` is the one authored icon, and `src/design/favicon.ts` renders the favicon, the preview's icon, and the README `mark-color` pair from it
- `examples/project/DESIGN.md` is an intent record for an invented project, with no committed capture, held by the record-examples gate stage
- `canon design --help` owns the `canon design` flags, and `docs/workflow/visual-design-workflow.md` the plan, build, and review loop

## Gotchas

- `canon design regen` resolves outputs from `PROJECT_ROOT`, the installed package in a target, and refuses there rather than writing into `node_modules`
- `table()` in `src/design/parse.ts` reads only the first table under a section, so the shadow table under Shapes and the timing table under Motion never reach the borders parse or the preview
- oxfmt wraps `web/src/styles/tokens.css` at 80 columns, so a wider value fails the `design` stage, and skips `src/design/templates/`, whose reflow would change the committed favicon and preview
- The `ui-craft` capture reference reads breakpoints from the record's `## Layout` as text, and the `capture widths` test is its only check, so the phone query shares the figure's 640
- A code-span cell keeps its backticks in `design.css` and paints nothing, and a non-hex value such as `ANSI 33` emits no `style`, so write a color cell as a bare hex
