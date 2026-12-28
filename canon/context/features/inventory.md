---
title: Inventory
description: The route and frame walks behind canon inventory, the focus and value readers they run, and the traps in keyboard modality and the dark read
---

# Inventory

## Overview

`canon inventory` walks every route a project declares, or the board frames `--frames` names by address or file, and reports one computed property per element, grouped by the answer rather than by the component. The command reports a listing and gates nothing. Start from `canon inventory --help`.

`focus` reads the ring the `ui-craft` keyboard reference states rules against, over a project's routes alone. `color`, `font-size`, `radius`, `shadow`, and `duration` read every rendered element, and a frame listing closes on its distinct count against `canon/DESIGN.md`. `text-style` reads text by role and closes on notes instead.

## Layout

### `src/inventory/`

Reads the project's config or resolves the frame files, runs a subject's reader over each target in the browser, and groups the rows.

- A project declares its routes and each subject's query in `inventory.toml` at its root, and this repository carries none, so the verb refuses with `no-config` here
- The toolkit ships the reader and the project ships the query, and a config naming no subject refuses rather than falling back to a built-in query
- Every way the walk yields no rows is a refusal, being a missing config, a server nobody started, or a query matching nothing on any route
- The focus reader reports rest against focus rather than the focused style alone, and names an element the browser refuses to focus apart from one with no ring
- A route answering 404 contributes zero elements, so the per-route line separates an empty page from one not being served

### `src/inventory/values.ts`

The value subjects and the frame input add a second walk beside the route one.

- The five value subjects share one reader in `values.ts`, and `scale.ts` writes the record's values in the same normalized form, so a change to one side's form is a change to both
- A record naming properties and holding no value compares against what the frame computed for them, in both themes
- A frame walk needs no config and refuses `focus`, whose element query only a project declares
- A frame's dark read sets `data-theme` and emulates the dark scheme, then finishes every CSS transition, since a transition on a color would otherwise report a value between the two themes

### `src/inventory/properties.ts`

Reads what a frame's sheets ask for and whether anything answers, so a total built on a missing color never reads as a measurement.

- A name counts as undefined only where a rendered element uses it with no fallback and no other rule overrides that use, and an alias is followed to the name behind it
- Only a served address reaches the sheets a board layers on a frame, and the browser keeps a linked sheet's rules from a page opened as a file
- A frame is read at the width its name ends in, as `arm-1-390`, and any other at 1280
- `text-style.ts` reads each style in the page and `style-notes.ts` compares them outside it, one frame at a time

### Other folders

The browser helpers and the step driver sit beside the walk.

- `src/browser/` owns the engine helpers every browser-driving command needs, and the pin and argument rewrite behind `canon browser`, the agent CLI `review-ui` drives through
- `agentCliFile` in `src/browser/` reads the package folders for the pinned tool, since Bun's `require.resolve` downloads the latest release of an absent package
- `src/driver/` owns `canon drive`, which runs a plan of steps and probes against a running page for `design-pick`, `ui-craft`, and `review-ui`
- Every product launch spreads `SANDBOXED` from `src/browser/engine.ts`, so a kernel refusing the sandbox reads as `sandbox-blocked` rather than a launch without it

## Gotchas

- A `:focus-visible` ring only shows in keyboard modality, so the walk presses Tab once per route and the reader blurs that focused element before it reads rest state
- A subject reader is serialized to source and evaluated in the page, so a helper declared at module scope typechecks and then throws there
- Only two of the four `keyboard.md` focus rules are measurable from computed style, since the 3:1 rule needs a background the walk lacks and a clipped ring shows in no computed property
- The axe bundle sets `window.axe`, `doT`, and `_encodeHTML` as it loads, so the `axe` probe restores only what that load changed, and a default run leaves it out
- A test for the server-unreachable refusal needs a port the kernel handed out and released, because a low reserved port fails in the engine first
