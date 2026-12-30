---
title: Governance
description: Path-scoped Claude rules with their naming, frontmatter, and routing contract, the stacks that group them, and the install and sync path with its CLI
---

# Governance

## Overview

Owns the rules that steer AI agents working in a project. Source rules are `.md` files under `governance/rules/` already carrying the Claude shape, and install copies them unchanged to `.claude/rules/canon/<folder>/<slug>.md` in a target. Stacks group rules so one install provisions a toolchain. The domain is a catalog plus a command surface.

## Layout

### `governance/rules/`

Holds the source rules, one subfolder per audience, each at `<folder>/<slug>.md` with no number and a basename that is unique and never a folder name. `code/routing` names the skill to load per kind of file in every session, since a shell edit loads no path-scoped rule. A rule's digit-only hex color passes Shipped references in a lone code span.

- `code/`, `claude/`, `canon/`, and `tooling/` serve a project's code, session conduct, workflow, and dev setup, and `lang/`, `framework/`, and `lib/` are opt-in
- A rule with `paths:` loads when Claude reads or writes a matching file, one without always applies like `CLAUDE.md`, and the Cursor keys `globs`, `alwaysApply`, and `priority` must not appear
- A `description` with a bare word, a colon, and a space breaks `Bun.YAML.parse` and lists the rule as unscoped, so rephrase it rather than quote it
- Adding a rule means creating the file, committing the regenerated `.claude/rules/` copy, and running `canon gov counts` until clean, as authored, consumed, and `base` counts move apart
- A rule in `code/` reaches every language stack, and one elsewhere reaches nobody until a stack or detect names it, so its glob should cover every ecosystem it governs

### `governance/ledger/`

Holds the ledger of each rule that carries one at the rule's own path, never loaded or shipped, and in `skills/<skill>/` those of each per-bullet skill. A target keeps its own under `canon/ledger/`, which both audits read only in a tree with no `governance/rules/`, so one under this repository's `canon/` is never read.

- `canon gov audit` matches a ledger's table rows to the rule's bullets by count under each H2 of the same name, so a row added or dropped without its bullet fails the folder
- A cut bullet goes in a `## Declined` list rather than a table, since every table row under a heading counts as a bullet's row
- A `PRACTICE_FOLDERS` rule fails the push until its ledger lands, and a `CORE_FOLDERS` rule only once `--touched` reads it in the branch's changed set
- `Read` holds the date, plus the major for a version-bound API, and never a pull request number, which the Shipped references stage refuses under `governance/`
- A `|` inside a code span still splits a table cell, so a glob such as `@(spec|test)` in a ledger row is written `@(spec\|test)`

### `governance/stacks/`

Holds one `.toml` per stack with an optional `extends` and a `rules` list, where an entry names a rule or a whole rule folder.

- `expandStackEntry` in `src/gov/stacks.ts` turns a folder name into every rule inside it, and dedupe runs on the expanded names
- `base` names nine rules one by one, so a rule authored later under `canon/` or `claude/` reaches no project until it is added there or proposed by detect
- `node` and `python` extend `base` and take `code` whole plus their language and testing rules, and there is no stack per framework
- Adding a stack means creating the `.toml`, setting `extends`, and listing rule names without `.md`, taking a folder whole only when it wants every rule there now and later
- `--add` takes rule names alone, warns on an unknown name, and with no stack named skips `writeChainStamp`, so the target keeps its recorded chain

### `governance/detect.toml`

Holds one table per opt-in rule, keyed by rule basename, listing the dependencies and file globs that mark a project as wanting it. A glob also matches a folder holding a match, and one with no wildcard is tested on disk, which reaches a gitignored path. A table for a rule a stack already reaches is harmless.

- `canon gov detect` reads the target's manifests and git-listed paths to depth two, skips what the caller's stack resolves, and returns each match with its evidence
- The `Unreferenced rules` stage fails on a rule no stack names and no table proposes, and on a table naming no live rule
- A `files` pattern ending in `/` matches folders only, so a rule can wait for a folder of files and not for a lone index beside it
- `nextjs` is proposed from `next` in a manifest or a `next.config.*` file, since it globs every `.ts` and `.tsx` file
- `security-server` and `database` glob Python, TypeScript, JavaScript, Go, and PHP, and `security-web` globs component and markup files alone

### `src/gov/`

Owns the gov half of every verb, being the stack reader, the rule lookup, the catalog behind `list`, the install copy, the sync adapter, the citation, restated, and rule shape checks, and the payload builder behind `build`. Frontmatter stripping lives in `src/markdown/frontmatter.ts`, which `docs` shares, and is never duplicated here.

- `install` bootstraps a stack and overwrites, `sync` refreshes only what is installed, never adds, and reports each copied rule's globs and file count, and `build` writes the paste payload
- `gov list --json` carries `unreferenced` and `staleDetect` beside `stacks` and `rules`, and `recordStamp` holds the file hashes while `writeChainStamp` holds the stack name
- `src/sync/engine.ts` runs the scan, prompt, and apply loop, and matches an installed rule to its source by name so a moved rule syncs into the subfolder the target uses
- `canon gov citations` gates on a dead rule citation or internal glob, and `canon gov audit` on a rule past a shape limit or short of a ledger in a gated folder, bar an exempt file
- `canon gov install` and `sync` refuse the toolkit root, `regen` runs there on purpose, and a call with no terminal on stdin takes each confirm's first option but not the stack picker

### `claude/skills/write-rule/`

Holds the standard for what a rule states, being its shape limits, content test, and one-copy test, and the bullet checklist `write-rule` runs over a rule after writing it. `references/claude-md.md` beside it holds the test for a line in `CLAUDE.md`, which `canon claude audit` backs with a warning.

- A rule passes when its invariant fires on a path edit and violating it ships silently, and a rejected candidate is recorded by which half failed
- A project rule carries at most five directives beside its pointer and a shipped rule three, which `gov audit --gate` fails, bar test-scope's named floor
- A rule loads with no skill context, so `${CLAUDE_SKILL_DIR}` expands to nothing and the rule names the owning skill by its `canon:` name
- Test the target skill for a guard before writing `Load`, since `auto-ship` stops on a missing plan where `write-human` only advises
- A standard a target never authors is routed by an `internal/rules/` rule, and `tasks.md` globs the whole task folder and sends an older session handoff left there to `canon:session-map`

### `internal/`

Holds `governance.toml`, which names the one stack and extras this repository consumes, so the regen never reads `.claude/rules/` to decide what it holds and a deliberate addition shows in a diff, and `rules/` for toolkit authoring alone.

- `canon gov regen` resolves the record through the install machinery into `.claude/rules/canon/`, and `internal/rules/` installs beside it into `.claude/rules/internal/`
- A new rule must be named in a stack, the record's `add` list, or `internal/rules/`, since the drift assertion passes on a rule nothing names
- Nothing mirrors `internal/` into a path this repository resolves, and `internal/rules/claude/authoring-layout.md` states the root each carrier resolves against
- A target's own rules go to `.claude/rules/project/<subdir>/` through `write-rule`. `canon gov sync` never reads them, and `canon hooks pre-commit` counts each staged copy against `RULE_LIMITS`.
- A file under `.claude/rules/canon/` that no source names is `orphaned` with no destination offered

### Other folders

A few more surfaces shape where a rule lands.

- `.claude/rules/` is produced output, so a hand edit is deleted on the next `bun run check` and the change belongs in the source or the record
- `governance/renames.toml` takes an entry in the change that renames or pointer-folds a rule, pruned only once its target retires, since a chain resolves only while every link stays
- `governance/splits.toml` takes an entry in the change that splits a rule, naming the partners a target lacks to `canon gov sync`. It is no rename entry, since its key is a live rule
- `claude/skills/git-commit/references/versioning.md` governs no file, so skill instruction reaches it rather than a rule
- A project holding `.cursor/rules/` from an older toolkit keeps those files, since sync never touches them

## Gotchas

- A widened source rule fails `bun run check` until its consumed copy is committed, and no stage reports a glob that matches nothing after the files it governs move
- Sync never retracts a rule a stack stopped naming, and `locateSource` matches a held basename in any folder, so a moved rule reaches new installs only
- A target on the flat `.claude/rules/<subdir>/` layout loads two copies of an edited rule until `canon migrate rule-layout` runs, and neither bootstrap verb sees it
- `src/comments/vocabulary.ts` reads whichever rule publishes `## Degradation vocabulary`, so adding that heading elsewhere changes what `canon comments scan` sweeps for
- A shipped rule naming a plugin skill can point at something a governance-only target lacks, so the base `routing` rule carries the report-if-missing line once for every rule
