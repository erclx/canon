---
title: Keep or delete
description: Files a project scaffolded under an older toolkit still holds, retired or customized, which sync leaves alone, and what keeping or changing each one takes
category: Agent surface
---

# Keep or delete

Each section is a file a project still holds after the toolkit retired or changed it. Sync leaves these as they are, so keeping or changing each one is your call. A retired rule under `.claude/rules/canon/` is the exception, and goes whether you edited it or not. The moves every project makes by hand are in [target migrations by hand](by-hand.md).

## Keep or delete the wireframes folder, your call

The wireframes record is retired, and nothing deletes what a project holds.

- `canon/wireframes/` stays yours and unaudited. Keep it as notes or delete it.
- Delete the `@canon/wireframes/index.md` line in your `CLAUDE.md` with the folder. `canon claude sync` does not rewrite it.
- `canon gov sync` removes `.claude/rules/canon/standards/wireframes.md`

## Keep or delete the retired product files, your call

The learning workspace, deck renderer, app recorder, canvas, and design install are retired with their verbs, and nothing deletes what a project holds.

- `.canon/teach/` is in use again, since `canon:teach-craft` writes lessons there. Only the old HTML in it is yours to keep or delete, and it opens as it is. <!-- canon-keep-retired -->
- `.canon/slides/` and a `demos/` folder hold sources nothing renders any more, so delete them once nothing cites them <!-- canon-keep-retired -->
- Move the `.claude/design/project/` values, `fonts/`, and `fonts.css` to the stylesheet your `canon/DESIGN.md` lead names, then delete `.claude/design/`

A reference to a retired skill takes a hand edit.

- Replace a `canon:teach-workspace` reference with `canon:teach-craft` by hand, since `canon migrate skill-names` does not rewrite it <!-- canon-keep-retired -->
- Delete a `canon:make-deck`, `canon:script-screencast`, `canon:record-screencast`, `canon:read-frames`, or `canon:video-craft` reference, since none has a successor <!-- canon-keep-retired -->
- Delete a `canon:canvas-board` reference too. Frameboard, which `canon:design-pick` drives, reads each `.canon/canvas/` folder as a project, so move a kept page under one <!-- canon-keep-retired -->

## Keep or delete the Go and PHP stack files, your call

The toolkit no longer ships the `go` or `php` stack, or their language and testing rules. Nothing deletes what a project already holds.

- `.golangci.yml`, `phpstan.neon`, `phpunit.xml`, `.php-cs-fixer.dist.php`, the smoke test seed, and the stack's `package.json` scripts and gitignore entries all stay yours
- `canon gov sync` removes the installed `lang/go.md` and `lib/testing-go.md`, or the PHP pair, and says so
- `canon gov install base` moves the governance record off the retired stack

Move tooling off it in two steps. A base write alone replaces `scripts/verify.json` with a list requiring only `check:format`, and `bun run check` then skips your typecheck, lint, and tests without a word.

1. Run `canon tooling customize scripts/verify.json` to keep your list
2. Run `canon tooling sync base --write` to record `base` as the chain

Skip both steps in a subfolder synced with `--skip base`, whose chain records `go` or `php` alone. Leave its files as they are, since a base write there lands `.husky/` and `.github/` where the repository root already owns them.

## Keep or delete the pick archives, your call

A pick no longer copies its arms out of the board. Earlier picks left a folder of images per project under `.canon/`, such as `.canon/picks/` or `.canon/landing/`, and nothing deletes or moves one.

- Keep a folder that may hold the only copy of a losing arm, since the round's board pages were deleted when the pick closed
- Delete it once nothing cites it, and leave the record folders beside it alone, such as `.canon/intake/` and `.canon/board/`
- `canon migrate record-layout` still files an older archive under `.canon/picks/`, where the same call is yours

## Keep or delete the design folder, your call

A picked design now stays on the board as a locked frame, and the toolkit reads no copy of it under `canon/design/`. Nothing deletes a file you hold there.

- Check that `.canon/board/` holds every frame and has a backup before deleting the folder, since the folder may be the only copy outside one machine
- Delete the seeded `canon/design/index.md` with it, or on its own if you keep the pictures. It still sends a session to `design-record`, which now covers `canon/DESIGN.md` alone.
- If you delete the folder, delete its sync script too, such as `design:sync` in `package.json`, and its formatter, linter, label, and `.gitattributes` entries
- If you keep the pictures, keep those, since a synced picture still needs them

The rule and the plans that name the folder change too.

- Move any bullet you added to `.claude/rules/canon/ui/design-reference.md` into `.claude/rules/project/` before you sync, since `canon gov sync` and `canon sync` delete that rule even when edited
- Cite the board frame in any open plan that names the folder, since `canon records validate plans` reports the old form as `design-folder-cited`
- Changing or deleting the old pictures owes no screenshot on a pull request

## Delete the retired Playwright deps script, your call

The web stack no longer ships `scripts/install-playwright-deps.sh`, and nothing deletes the copy a project already synced.

- No seeded workflow calls it, since both hosted Ubuntu images ship Chrome and the libraries Chromium loads, so deleting it is safe
- A workflow of your own may still call it, so search for the name before deleting
- A self-hosted runner adds `bunx playwright install-deps chromium` before the browser install

## Keep or delete the README screenshot files, your call

The web stack no longer ships `.github/workflows/readme-screenshot.yml`, `scripts/readme-screenshot.sh`, or the `readme-screenshot` script in `package.json`. Sync deletes nothing, so a copy you hold stays yours, and no later sync updates it.

- Keep all three if the workflow refreshes your README frame. The script sources `scripts/lib/preview-server.sh` and calls `e2e/screenshot.ts --print-evidence-root`, and the stack still ships both.
- Delete them together otherwise, since the workflow runs the script through the `package.json` entry
- `canon/config/config.json` may still hold a hash or a disposition for each path. Sync and `canon tooling diff` ignore both, and `canon tooling lift <path>` clears a declined or customized entry.

## Match the Playwright engines to CI, your call

The web stack's Playwright config now declares Chromium alone, the one engine the seeded workflow runs. Sync replaces an unedited config and keeps a customized one, telling you the golden changed.

- Remove the `firefox` and `webkit` entries from `projects` in a kept config to match, since CI never ran them
- Keep them only beside a workflow of your own that installs and runs each engine, since the seeded one passes `--project=chromium`
