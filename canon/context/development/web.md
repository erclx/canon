---
title: Web
description: The canon.erclx.com landing page, its composition and build-time reads, the deploy and social card, and the pull request visual checks and baseline
---

# Web

## Overview

Owns `web/`, the Astro app behind the `canon.erclx.com` landing page, and the images the page and the README carry. The page is one route, a first screen over Practices, Checks, How it works, Agents, and Install. It ships to no target, so the application-code non-goal in `canon/REQUIREMENTS.md` does not reach it.

## Layout

### `web/src/`

Holds the page, whose one build-time read is the skill catalog the agent list opens on `/`. A section sheet sits under its id, since its script writes markup a scoped style never reaches, and the nav and footer sheets sit under their root class. `components/markup.test.ts` fails on a style block, a script body, or SVG written inline.

- `components/` holds a folder per section, `site-nav/`, `site-footer/`, `session-list/`, and the `copy-button/` two sections share, each splitting `index.astro` from its style, script, and icons
- `content/copy.ts` holds the copy, each string cited to `README.md` or marked as a paraphrase, gated by `readmeCitations`
- `content/` also holds the agent list's invented sessions, the five practices with each quote's ledger row and skill line, and the real test on the first screen, copied from the commit it names
- `lib/` reads the catalog in `skills.ts` through `canon-cli.ts`, and `scene.ts` holds a moving view while a reader points at it, types in it, or pauses it
- `styles/global.css` maps roles onto `tokens.css` in `@layer base` beside the `.wrap` width and the `.part` spacing, and `base.astro` embeds Geist and Geist Mono

### `web/`

Beside `src/`, holds the tests, the social card route, and the files served as they are.

- `e2e/` owns the Playwright suite, which runs on all three browsers
- `card-src/` owns the social card route and the session list route the README loop is filmed from, served by `card.config.mjs` as `bun run web:card` on 4421 plus `WORKTREE_PORT_OFFSET`
- `web:card:check` runs the shipped exclusion check, which fails a build carrying `og-card-marker` or a built page under an `og-card` path and passes an image of that name
- `public/og-image.png` is a symlink to the social card in `assets/frames/`, which the site serves at its root
- `public/previews/` holds committed renders written only by `scripts/core/regen-web-previews.ts`, and `.oxfmtrc.jsonc` ignores the folder

### `assets/`

This repository's self-portrait for a visitor who never opens the source, where `examples/` holds filled-in records for a reader learning each record's shape.

- `evidence/home/` is the committed baseline of the page, one folder per section holding a frame per theme at the two widths `capture-home.sh` keeps
- `frames/` holds the social card and its stamp
- `loops/` holds the `readme` pair, filmed off the agent list by `capture-readme-loop.ts`, and the launch film
- `merge/` and the whole-page frames come from a `workflow_dispatch` artifact on `main`, since a local capture falls back to another font
- Every README image ships as a `<name>` and `<name>-light` pair behind a `<picture>`

### `assets/evidence/home/`

A pull request that changes the page commits the frames its own CI run rendered, so the review compares the new page and `main` never carries an old one. The steps sit in the `internal-web` skill's sync checklist.

- The capture job uploads the frames as `landing-page-capture` and keeps them 7 days
- `refresh-capture-frames.yml` refreshes the frames on `main` when a change outside the page moved them, such as a skill's first sentence. That pull request commits none.
- The refresh starts only on a push touching `web/` or `capture-home.sh`, or by dispatch, so a move from elsewhere waits for the next one

### `.github/workflows/`

Holds the two workflows that build and check the page.

- `deploy-site.yml` publishes the page. `pr-visual-checks.yml` runs the e2e job and a capture job that reports drift and never commits, since it runs pull request code on a read-only token
- The two files carry literal copies of the same path globs, which the `visual-path-globs` stage compares
- The visual copy adds `tooling/web/configs/e2e/**` through `VISUAL_ONLY_GLOBS`
- Both lists hold `web/**`, `assets/**` minus `assets/evidence/**`, `src/design/**`, `claude/skills/*/SKILL.md`, and the deploy workflow file
- Skill bodies are in both lists because the agent list shows each name and first sentence. Rules and `examples/` are out until a change makes the page read them.

### `web/.htmlvalidate.cjs`

Holds the `html-validate` rules for the built page. It sits under `web/` so release-please excludes it, and a config edit there also triggers the deploy workflow.

- The `pr-visual-checks.yml` e2e job lints the built `web/dist/index.html` through `web/.htmlvalidate.cjs`, found by walking up from the file, so the page and its sheets are linted only after a build
- Each rule set to `off` in `web/.htmlvalidate.cjs` carries its reason beside it, so a rule turned off with no reason reads as a defect someone left standing

### Other folders

Two folders outside `web/` shape what the page renders and captures.

- `src/design/` owns the tokens `web/` reads, and `canon/context/features/design.md` covers it
- `scripts/core/regen-web-favicon.ts` writes `web/public/favicon.svg`, the mark on a tile, and the README `mark-color` pair, since an image has no CSS context and `currentColor` paints black
- The nav and the card inline the mark and color its pip from `FAVICON_COLORS`, never `--color-accent`
- `tooling/web/configs/e2e/` owns the screenshot harness, which shoots each section with reduced motion, and `css.test.ts` pins its widths to the record's Layout line in `src/design/tokens.ts`
- The root `package.json` overrides `css-select`, `css-what`, and `domutils` to fixed versions Astro's `svgo` does not ask for yet. Drop them once `svgo` depends on `css-select` 7 and `css-what` 8.

## Gotchas

- `lib/canon-cli.ts` and the `web:*` scripts run `bun src/cli.ts` rather than `canon` on PATH, so a worktree build never reads another checkout's catalogs
- `web/` has no `package.json` and sits outside the `types` stage, so `bun run web:build` through `astro check` is its only typecheck
- A root `src/` module importing through `@/` cannot load from a `web/` config, which aliases `@` to `web/src`, so the card route spells its `@font-face` itself
- The social card stamp digests the capture address, so an edit to `card-src`, `copy.ts`, the mark, or `FAVICON_COLORS` leaves the PNG stale until `bun run web:card` re-captures both themes
- `compressHTML: true` in both Astro configs keeps the space beside an inline tag, which Astro 7 drops by default and so breaks the install command
