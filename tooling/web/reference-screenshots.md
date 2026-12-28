# Tooling web reference: screenshots

This file continues the web reference, which holds the rest of the stack.

## Screenshot cases

The starter `e2e/home.spec.ts` is seeded once. Sync copies it into a project that has none and leaves it alone after, so grow it freely.

- Edit the `CASES` in the seeded `e2e/capture/cases.ts` or a per-feature `e2e/capture/cases/*.ts`, one entry per output file, since sync overwrites the `e2e/screenshot.ts` harness
- Move cases from `e2e/screenshot.ts` to `e2e/capture/cases.ts` before a sync, and set `EVIDENCE_ROOT = 'evidence'` to keep an existing baseline
- Expect each case crossed with `VIEWPORTS`, written to `screenshots/<hostname>/<section>/<width>--<theme>.png`, so local and deployed runs stay apart
- `VIEWPORTS` holds 390, 768, 1280, and 1536, the last swept alone. A case also fails the run at 320 on a sideways scroll or a clipped control.
- Set `excludeViewports` to skip a width, naming `320` to defer the reflow check

## Device classes

The harness reads the `[device-classes]` table in `canon/config/app.toml`, or in `canon/config/device-classes.toml` for a project that has not run `canon migrate app-config`, and a project with no table captures every width as before. It needs Bun to parse the file, which `bun e2e/screenshot.ts` already runs it under.

- A case captures at its `deviceScope`, naming a table under `[device-classes.scopes]`, or at the `default` when it names none, and a scope the config lacks exits 1
- A width outside the case's classes takes no frame, with phone under 600, tablet from 600 to 839, and desktop from 840, 1536 included
- A case leaving phone out also skips the 320 reflow check, and a config the reader refuses, such as a name outside phone, tablet, and desktop, exits 1
- Committed frames at a width the config drops stay under `EVIDENCE_ROOT` until the project deletes them
- A `Device classes:` line left in `canon/DESIGN.md` is read by nothing. Move its classes into `default` with a `why`.

## Screenshot sections

- Set `evidence: true` to also write `<EVIDENCE_ROOT>/<section>/<width>--<theme>.png` at 390, 768, and 1280. `EVIDENCE_ROOT` defaults to `e2e/evidence`.
- Name `sections` on a case, one `{ name, selector }` per addressable part of the route, each written as its own frame beside the whole-page one
- Expect a section frame at `screenshots/<hostname>/<section>/<name>/<width>--<theme>.png`, plus the same path under `EVIDENCE_ROOT` where flagged
- Expect a selector matching nothing to be reported and skipped, since a seeded list may name sections the page lacks, and test that they resolve in the project owning the selectors

## Screenshot masks

- List under `mask` the selectors painted over in every frame, for a value that moves with no code change, so a double capture compares the rest
- Expect a mask skipped and reported where an opaque element, such as a dialog, covers its element's center, since the bar is drawn above every layer
- A dimmed backdrop does not count as cover, and the reading taken before the whole-page frame holds for the section frames

## Screenshot settling

- Expect `reducedMotion: 'reduce'`, and each named section scrolled into view so an `IntersectionObserver` fires and `loading="lazy"` frames load before the page returns to the top
- Expect fonts, images, and same-origin frames waited out on a bounded condition, since a second `networkidle` does not re-arm for a load a scroll started
- Expect a section frame to drop floating chrome (`position: sticky` or `fixed`), while the whole-page frame is shot first and keeps its chrome

## Screenshot workers

`bun run screenshot` captures with several workers, each its own process and browser. The default is half the machine's threads, at most eight, and never more workers than captures.

- Set `SCREENSHOT_WORKERS=1` for one capture at a time, or another number up to eight
- Expect every session on the machine to share eight slots under `~/.cache/canon/capture-slots`. A run starts on whatever is free, waits when nothing is, and takes over a slot whose run has died.
- Expect one worker under `--require-base-url` or against an address off this machine, so a live site is never loaded by several at once
- Expect a capture that fails to be listed at the end while the rest go on, and the run to exit 1

### An app that saves files

Workers sharing one server see each other's saves, which changes pictures. Name what the preview saves in the `[preview]` table of `canon/config/app.toml`, and each further worker gets its own server on its own copy.

```toml
[preview]
writes = ["data"]
keep = ["data/.run"]
env = "DATA_ROOT"
```

- The server has to save under the folder `env` names, `CANON_PREVIEW_ROOT` by default, and `bun run preview` has to take its port from `PREVIEW_PORT` or `WORKTREE_PORT_OFFSET`
- List under `keep` what a running server writes about itself, such as its address or lock, since a copy leaves those out
- Copies keep file times and are made before the first capture, from the folder `env` already names or else the project
- An app in a subfolder reads the `[preview.targets.<name>]` table whose `root` is that folder
- In `setup`, read `SCREENSHOT_BASE_URL` and the `env` variable for the server and its files, since each worker sets its own
- Calling `e2e/screenshot.ts` without `scripts/screenshot.sh` runs one worker for such an app, since nothing would end the further servers

## Screenshot run flags

- `SCREENSHOT_FILTER` keeps cases whose `<section>/<width>--<theme>` label contains a comma-separated term, and exits 1 listing the labels on no match
- `--check-console-clean` exits 1 with the list if any `console` error fired, turning the capture into a smoke check
- `--require-base-url` exits 1 before launching a browser when `SCREENSHOT_BASE_URL` is unset, so a deployment script cannot capture `localhost`
- `--print-device-classes` prints the default classes as a comma list, such as `desktop`, and `--print-device-classes=<scope>` prints a scope's, both before a browser launches
- Either print exits 1 on a config it refuses or a scope it lacks
- With a base URL, every flagged case is skipped so a production smoke run writes nothing to the committed path, and zero cases run exits 1

## Screenshot evidence

- Expect the sweep under `screenshots/` to be ignored and only a flagged case's `EVIDENCE_ROOT` output tracked, so a target's first capture is the baseline it commits
- Size a case's `sections` list against the frames each later change regenerates, since a case naming sections commits a folder per section
- Run the capture after a surface changes, component files included, per the `ui-craft` skill's capture reference, unless the production build strips the component out

## Screenshot scripts and workflows

- `scripts/screenshot.sh` sources `scripts/lib/preview-server.sh`, builds, serves on `PREVIEW_PORT`, waits for the port, and ends every server it or the harness started on exit
- `.github/workflows/verify.yml` runs `static-checks`, `unit-tests`, `build-verify`, and two `e2e-shards` started on the build alone, with `e2e-tests` failing unless every shard passed. `unit-tests` installs Chromium and runs `test:browser` only when the project defines that script.
- Require `🎭 E2E Tests` in the ruleset and never a shard, since a shard's check name changes with the count
- Read `governance/rules/tooling/ci-workflow.md` for when a workflow's commit-back is right and when a report is

## Screenshot on a taken port

`screenshot` assigns `PREVIEW_PORT` from `scripts/worktree-port.sh`, so a value set by hand before the run is overwritten.

- Set `WORKTREE_PORT_OFFSET` to move a run off a taken port, since it moves the preview and the screenshot port together
- Expect a hand-set `PREVIEW_PORT` on a direct `bash scripts/screenshot.sh` call to wait on a port nothing serves, since the preview binds its own derived port
