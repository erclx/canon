---
title: Tooling
description: The golden configs and seeds a project inherits, the stack layering and manifests that decide what sync injects, the seed gates, the web capture harness, and the end-to-end verify
---

# Tooling

## Overview

Owns the golden configs a project inherits, layered across a `base` to `web` to framework chain where each layer ships only its own slice. A stack is a folder of configs, seeds, a manifest, and a reference, and sync discovers a new one unaided. Sync replaces only a config the project left alone, and copies a seed once.

## Layout

### `tooling/<stack>/`

Holds one stack: a `manifest.toml`, a `reference.md` with any `reference-<topic>.md` beside it, `configs/`, and `seeds/`. A stack that stands alone sets `extends = ""` and layers onto a root already carrying another. `shippedCommentCaps` fails a file in either past a comment cap, touched or not, since every synced target fails on it.

- Adding a stack means copying the closest one from `canon tooling list`, filling its manifest and reference, adding configs and seeds, and running `bun src/cli.ts tooling verify <name>`
- A manifest block injects one thing. `[dependencies.dev]` and `[scripts]` add only what is missing, `[gitignore]` and `[gitattributes]` add a group, and `[scaffold] prepare` runs on the starter.
- `runtime` is reserved and read by nothing. `scaffold` is read by `canon tooling verify`, `canon tooling scaffold`, `canon tooling list`, and `sandbox/tooling/upstream.ts`.
- `python` extends `base` directly and runs on `uv`, so its starter writes no `package.json` and the stack's `scaffold/` overlay lands a minimal one
- A script changes only through `[scripts.override]`, as `vite-react` forces `--max-warnings 0` onto the scaffold's oxlint, and the drift scan reads a stale override as `drifted`

### `tooling/astro/`

Holds the one stack that lints with ESLint and formats `.astro` files with Prettier, since oxlint parses no `.astro` file and oxfmt loads no Prettier plugin.

- `lint` and `lint:fix` are overridden back to `eslint`, and every other file takes oxfmt
- Its `.oxfmtrc.json` repeats base's options because scan takes a child config over the parent's whole file
- `configs/src/components/dev/` holds a query-parameter switcher between candidate treatments as an `.astro` shell, a `.ts` script, and a `.css` file, shipped under the application-code proof
- `configs/src/components/site-head.astro` writes the head tags from `src/site.ts`, a `web` seed, and its `[scaffold] prepare` wires the scaffold's page to it
- `configs/scripts/check-head-meta.sh` fails a built page missing a head tag. It sits here rather than in `web` because `vite-react` and `nextjs` write no head yet.

### `tooling/web/`

Holds the capture harness, the served port, and a stub design index. Its `verify.yml` shadows base's seed, so a target receives its changes. The harness `e2e/screenshot.ts` is a config that loads `CASES` from the seed `e2e/capture/cases.ts` and `cases/*.ts` beside it, exiting 1 on neither. The starter spec `e2e/home.spec.ts` is a seed too.

- `configs/scripts/worktree-port.sh` prints a base plus an offset hashed from the worktree folder name, and refuses a leftover folder under `.claude/worktrees/` whose `.git` is gone
- Every manifest script calling the helper guards it with `&& export VAR &&`, because an assignment prefix discards the substitution's exit status
- A case flagged `evidence: true` lands under `EVIDENCE_ROOT` (default `e2e/evidence`), and the toolkit's own `web/e2e/capture/cases.ts` feeds `capture-home.sh`
- `configs/scripts/screenshot.sh` builds, previews, and polls, the harness captures in parallel workers, and an `EXIT` trap ends every server, as `src/tooling/screenshot-trap.test.ts` exercises
- `bun run screenshot` shoots the running app, where `canon capture` shoots one element of an HTML file or URL, or one PNG per section under `--sections`

### `tooling/base/configs/`

Holds the repository-root configs, including the verify runner, and every `--skip base` subtree relies on the split they draw.

- Repo-root-once configs live in `base` and per-root configs in `web` and the adapters, so a per-root config moved into `base` breaks the split unless `base` names it under `[sync] per_root`
- `resolveChain` keeps a skipped stack carrying that key as a restricted manifest with those configs only, and `buildToolingReport` restores it so `canon sync --check` still measures them
- Syncing a subtree without `--skip base` re-drops husky per subtree, and git honors one `core.hooksPath`, so the extra hook directories break silently

### `tooling/base/configs/scripts/verify.ts`

The seeded runner reads the phases the nearest `scripts/verify.json` requires. Its CI pin comes from the stamp, since the sync that wrote the runner stamped a release with every verb it calls. A root run also runs each nested root `git ls-files` finds, so a freshly synced subfolder stays out until staged. A changed run skips an untouched one.

- `check:format` and the `shell` add-on's `check:shell` run only where `package.json` declares the script
- A missing `package.json` in a subfolder verify tells the caller to sync the stack, and a missing `verify.json` names `canon tooling sync`
- The canon checks stage takes `canon` from `PATH` first, then under `CI=true` a `bunx` pinned to `domains.tooling.version` in `canon/config/config.json`
- Under CI a missing stamp version or an exit 1, which `bunx` returns on a failed fetch, fails the stage, and a local run with no `canon` skips it with an install hint
- The stage reads one `canon gate run --nested --json` record and prints each failed stage. A record naming another root means an older canon, so it skips locally and fails under CI

### `tooling/base/seeds/`

Holds the files every project starts with and then owns.

- Base's `verify.yml` and PR template are seeds because a polyglot target extends them, so a later change reaches no installed target, and `canon tooling diff` only names the copy `stale`
- `configPaths` shadows a seed at a path a stack ships as a config, and a seed is copy-once, so re-seeding a structured file means deleting it and syncing again
- Per-stack `ci.md` and `development.md` seeds are not shipped, and each stack reference carries a `## CI docs (extend)` section telling the agent which rows to append
- `seedIndependence` in `src/gate/boundaries.ts` fails on seed markdown naming the toolkit binary, so a seed describes an optional capability instead
- `capabilitySeeding` fails a hook, workflow, or husky script with no seed unless the file carries a `canon-no-seed:` comment, and it compares filenames only

### `tooling/claude/`

Is storage for `canon claude` and no stack, so `EXCLUDED_STACKS` in `src/tooling/manifest.ts` keeps it out of discovery.

- A seed exempts itself from the section check with `stub: true`, which `src/tooling/seed-marker.ts` strips on both install paths
- `planSeeds` in `src/claude/seeds.ts` iterates a literal `SUBDIRS` array, so a new claude seed folder needs its entry, an `install-check.ts` assertion, and a `canon claude init` run
- `.gitignore` writes `.canon/` bare, since `.canon/*` would let a `!` line track a folder, and a nested `.gitignore` inside that folder is the other way to carve one out
- The claude manifest ships one `.canon/` ignore entry, so a new record folder needs no sync. A target that never runs `canon migrate records` gets no ignore for its old `.claude/` records.

### `src/tooling/`

Owns the manifest walk, scan, injection engine, stamp, reference resolver, and verify. The stamp keeps a standalone add-on such as `shell` or `public` beside the core chain, so syncing one never displaces the stack it layers onto. Read a golden config through `renderGolden` in `app-root.ts`, since it can carry `{{appRoot}}`.

- `scan` walks the current stack first and a file seen there blocks the same path from every parent, so dependencies and gitignore entries alone resolve from the furthest ancestor inward
- `mergeSections` never rewrites a line, and its `narrower` option, which tooling passes and claude does not, reads `<dir>/*` or a `!<dir>/` exception as covering a bare `<dir>/`
- `resolveWriteMode` in `src/commands/tooling.ts` maps `--check` to report, `--write` to apply, and a TTY to a prompt, and a headless caller with neither flag reports and exits 1
- `canon tooling diff` dispatches into `runSync` with `check` set and exits 1 on any difference, and `--json` answers `{ ok: false, reason, message }` on a refusal
- A target below its git toplevel syncs as a subfolder and withholds every `.github/` file. Sync writes a missing `package.json` only when the chain declares an install

### `src/tooling/tailwind-import.ts`

Warns when a root config registers `@tailwindcss/vite` and no `.css` file in the target imports Tailwind, since that project compiles no utility while every check passes.

- It reads the target's copy of a config over the golden, so a project that removed the plugin gets no warning
- The stylesheet walk skips every dot folder and build output, which keeps a `.claude` worktree copy from silencing it
- The result lands on `ScanResult.warnings` and never raises `totalChanges`, so `diff` exits 0 when only the warning fires

### `src/tooling/disposition.ts`

Holds the decline, customize, and lift transitions over `domains.tooling.dispositions` in the stamp. `scan` and both injectors read that record, so a held path is never written. Records key a file by its golden path, so print a row's `dest` and match typed input through `matchGoldenKey` in `app-root.ts`.

- `recordToolingChain` hashes each config the target matches, and `scan` reads a drifted config against that hash as `stale`, `edited`, or `unattributed`
- `sync --write` replaces only a stale config and holds the rest until `--replace` names them, while `canon tooling inject` holds nothing
- A config no recorded stack ships is never held, since a fresh scaffold ships its own copies and `canon init` records `base` before `target-setup` syncs the framework stack
- `putDomain` rebuilds a record from the fields it knows, so an older release drops `dispositions` or `appRoot` on its next tooling write, restoring a declined file or rendering `src`
- Scripts share the map as `package.json:<key>`, since that rebuild would drop a sibling field. The address skips `normalizeGoldenPath`, which would rewrite a key holding `/` or `..`.

### `src/tooling/install.ts`

`installDevDependencies` is the one place canon runs the package manager. It bounds `bun add -D` at 120 seconds and returns a refusal rather than throwing.

- A refusal carries reason `install-timeout` or `install-failed`, leaves the configs and seeds written, and skips the scripts, the gitignore merge, and the stamp, so the next sync retries
- Test a stall with a local TCP server that accepts and never replies, since a dead port fails at once with `ConnectionRefused`

### `src/tooling/verify-stack.ts`

Runs `canon tooling verify <stack>`, refused inside another checkout, by scaffolding into `.canon/tmp/runs/verify-<stack>/` through `scaffoldStack`, committing into its own repository, syncing, then running `format` and `check` with `CI` set, plus `lint:fix`, `test:e2e`, and `screenshot` where the synced `package.json` declares them.

- A failed phase is recorded and the run continues, but a failed starter or step stops it, since the verb moved nothing. `--keep` preserves a green run.
- The sync phase runs `bun <root>/src/cli.ts` from the checkout, never `canon` on PATH, and an add-on such as `cloudflare` syncs `base` first, as `canon init` would
- `web` has no scaffold command, so a change to `tooling/web/configs/` is verified through `vite-react` and `astro`
- Run it after any change to `tooling/<stack>/configs/`, a manifest, or `src/tooling/`
- Install Playwright browsers from the scaffold's `node_modules/.bin/`, since `web` leaves `@playwright/test` unpinned and a scaffold can resolve a newer release than this checkout's

### `src/tooling/scaffold.ts`

Runs `canon tooling scaffold <stack> [target]` for the `target-scaffold` skill. The starter runs in a temp folder with `{{name}}` set to the target's basename, the stack's `[scaffold] prepare` and its `tooling/<stack>/scaffold/` overlay apply there, and the result moves into the target.

- A target holding anything but `.git` refuses, and a `.git` the starter wrote never moves, since it would nest inside a parent repository
- A basename a package manager rejects refuses as `bad-name` with a `suggested` name, never a silent rename
- A failed command or step moves nothing and keeps the scratch folder, named in the record, with `prepare-failed` for the step
- The overlay lands after the step, since on a case-insensitive filesystem a step removing `App.tsx` would take an overlay's `app.tsx` with it
- After the move, `git init -b main` runs only outside a work tree, so the record's `git` field reads `existing` in a monorepo subfolder, beside `initialized` and `failed`

### Other folders

A few checks and finders sit beside the engine.

- `tooling/*/reference.md` carries only what a config cannot express
- `renderStackSections` in `src/tooling/read.ts` appends `## Sync` and `## Gitignore` to a printed reference, read from that stack's own manifest and folders
- `ignoreParity` in `src/gate/boundaries.ts` fails when the repository `.gitignore` and the claude manifest disagree on `.canon/` or `.claude/worktrees/`, with no exception
- A folder committed on purpose, such as `.claude/canon/`, belongs in neither list, and `diagrams` stays in `DEFAULT_FOLDERS` and `BACKED_FOLDERS` though a target ignores it
- `seedRoots` in `src/tooling/seeds.ts` finds each `tooling/<stack>/seeds/` carrying `.claude/` or `canon/` for the seed gate

## Gotchas

- `Bun.Glob` skips dotfiles unless `dot: true` is set, and tooling configs are mostly dotfiles, so omitting it matches 4 of 14 files in `base`
- Commit golden config changes with `--no-verify`, since lint-staged runs against the template files themselves
- A bare `canon` on PATH resolves `PROJECT_ROOT` to the installed package, so `create`, `inject`, `list`, and `prune-gitignore` warn when it differs from the checkout
- The astro golden config's `@` alias resolves against the process cwd, so run astro from the project root and never with `--root <subdir>`
- Two seed sources writing one destination let install order pick the content, since `canon init` runs base before the Claude domain and `pendingSeeds` skips an existing path
