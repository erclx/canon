---
title: Visual design workflow
description: How canon plans, builds, and reviews a UI, from the design reference a plan cites to the browser pass that holds a pull request open
category: Workflow
---

# Visual design workflow

Canon runs a UI feature through one loop. A plan cites the design, a worker builds against it and captures what it painted, and two independent reviews check the result. A project with no graphical design tool runs all of it, since the design lives in prose and in frames on a local board.

Drafting that design is in [design authoring](design-authoring.md), and the skills by moment are in the [skill map](skill-map.md).

## Plan

`canon:plan-change` reads `canon/DESIGN.md` before it places a UI change. It loads `canon:design-taste`, which decides the layer order a surface is designed in, the coherence locks that keep it consistent, and the model defaults to reach past.

- The plan carries a `## Design references` section naming the accepted design for each surface it builds for the first time, or `None identified.` when there is none.
- A frame is the target only for the build of its own pick. A later change to a built surface cites none and builds against `canon/DESIGN.md`.
- An entry names the picked board frame by its path under `.canon/board/`. `canon:design-pick` locks it, and `canon:design-record` carries its values and interactions into `canon/DESIGN.md`.

## Build

The worker opens each cited reference, light and dark, before its first edit to that surface. It takes sizes, spacing, and colors from the frame HTML rather than the image, and reports a reference that does not resolve instead of building without it.

The worker never edits a cited board frame, since the reviews compare the build against it. A new layout, color, or component goes back to a design round.

- The `craft` rule fires on the files the worker edits and loads `ui-craft` for behavior and `design-taste` for look.
- The `ui-craft` capture reference has the worker capture the full page in every theme the surface ships, against a preview server and never a dev server.
- It sets the widths too, being each breakpoint in `canon/DESIGN.md` or 390, 768, and 1280 for a layout case, checked for sideways scroll at 320, and one width for a state case.
- The `[device-classes]` table in `canon/config/app.toml` drops the widths of every class the changed surface leaves out, and the 320 check with phone. `canon design classes --changed` prints them.

## Self-check

Before the pull request opens, the worker runs two checks.

- `canon:ui-checklist` writes the boxes a reviewer reads beside the captures. Each box is one observable behavior, and a box that needs eyes carries a `(taste)` mark.
- `canon:pr-evidence` posts the captures and the checklist on the pull request as one comment, which the reviews read. A changed screen shows before and after side by side.
- The links to the running branch take a comment of their own, deleted when the pull request closes.

`canon drive <url> <run>` covers states a first render cannot reach. A run file walks a page through named interactions and measures each state, with probes such as these:

- `focus` reads where keyboard focus lands and whether it shows
- `details` reads disclosure state
- `axe` runs the accessibility engine, and `layout` reads uneven spacing, overlapping controls, a cut one, content off the right edge, and text past its own box, each only when named

Run `canon drive --help` for the step kinds and the run file shape. A run file naming `"colorScheme": ["light", "dark"]` drives every viewport once per theme, and each pass and finding then carries its `colorScheme`. A run naming none renders the page's default theme alone.

Name `widths` in place of `width` to find what breaks between the widths a design was drawn at. `canon drive` then resizes one loaded page through the range and reports a finding held across neighboring widths once, with the widths it held at. An answer of 400 or above is refused unless the run sets `expectStatus`.

## The evidence reel

A reel is a short animated clip of the change working, played under the summary in the pull request description. A still shows a state and a reel shows the path to it, so a reviewer sees what a press did rather than inferring it from two frames.

### When a reel is owed

`canon:pr-evidence` films the reel in the same step that posts the captures. A reel holds one width, so the checklist decides how many a pull request gets.

- A checklist holding a drivable box owes one reel per width its drivable boxes name.
- A box naming no width films once at 1280.
- A width where nothing can be filmed posts a skip with a reason in place of a reel.

`canon pr lift` settles each width on its own, through a reel at the head, a skip no builder can change, or a waiver in a standing review. A skip whose cause a builder can fix, such as a missing target or a server that is not running, leaves the width unsettled until the fix lands.

A project declaring fewer device classes owes no reel at a width its classes leave out. `canon design classes --changed` prints the classes a change owes.

### What the camera does

An evidence reel holds the whole page on each press, since a reviewer reads it for what changed. `canon:pr-evidence` writes `"push": false` on every beat and asks for the zoom only where the change is too small to read at full frame.

Where a beat does zoom, `canon:ui-film` owns the camera rules, and a reader sees three of them.

- It zooms in along the glide onto a press and lands as the cursor arrives.
- It holds one zoom across presses in the same area rather than pulling out and in between them.
- It pulls out when the page scrolls, since the content moves under it.

### Controls on a beat

Two keys in a beat of the take plan change the camera, and `canon take --help` carries the rest.

- `push` turns the zoom on or off. It defaults to off under 768, where a push crops a phone's single column, and either value overrides the default.
- `hand: false` marks a beat no person drives, such as an agent editing the page. The steps still run, the camera holds wide, and no cursor is drawn.

### A reel and a composed film

An evidence reel is a record for the reviewers. The worker films it, and a 30 second limit stops a runaway one. A composed film is a product video with captions and an edit, made through `canon:ui-film` from the same `canon take` verb. This section covers the first only, and `canon:ui-film` covers the second.

## Review

Two reviews run beside each other and finish on their own clocks.

- `canon:review-pr` reads the code and the stills in the evidence comment, and posts under `## Review`.
- `canon:review-ui` never reads the diff. It drives each checklist box in the running app through `canon browser`, which runs the pinned `@playwright/cli`, and posts under `## UI review`.
- Every box gets one verdict, being pass, fail, needs eyes, or not driven. A close with boxes not driven holds the lift until its own body waives that count.
- A page that shows its start state only behind a token or a signed-in route names that path as `access` in the `[drive]` table of `canon/config/app.toml`, and the pass opens its address behind it.
- The pass refuses rather than download a browser. Install it once per machine with `canon browser install-browser chromium` yourself, since the seeded settings deny that command to a session.

After the boxes, `review-ui` sweeps every route they reached:

- console errors on each route
- sideways overflow at each width a box named
- the `focus`, `details`, and `axe` probes through `canon drive`, in light and dark

## What holds a review open

A UI review stays open while the branch owes a fix. Four things owe one:

- a failed box
- a sweep finding, being a console error, an overflow, a page that did not load, or an axe violation of a gated class
- a box the page kept the pass from driving
- an evidence reel that shows the wrong state or fails to show a box it films, read off stills of the posted reel

Two kinds of result report without holding the review open.

- A taste box needs eyes, so the pass captures both themes and leaves the call to you. A checklist holding only taste boxes gets no UI reviewer at all, and the lift does not wait for one.
- Every other probe result, and every axe `incomplete`, is a reading to confirm, since each probe carries a known class of false finding.

At the time of writing, the gated axe classes are contrast, target size, accessible names, labels, alt text, document title and language, valid ARIA, and nested interactive controls. A rule leaves the list on its first false finding, so `canon drive --help` and the `review-ui` skill carry the current one.

## How a review reads

A red, yellow, or green callout says how the pass went, and the count of boxes sits under it. What holds the review open follows, then what needs you, and the passed boxes and how the pass was run sit in folds.

A later pass drives every box again and writes out what changed, with a link to the earlier pass that proves the rest. A close takes the callout off the earlier open reviews and posts as `## UI review closed`. The reviewers lift the draft mark on their close, and you merge.
