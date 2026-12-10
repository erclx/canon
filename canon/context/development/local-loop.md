---
title: Development
description: The local dev loop, the run command table, how bun run check sequences and scopes its stages, the hooks, session scratch, record folders, and the evidence folders
---

# Development

Checked against the [hooks reference](https://code.claude.com/docs/en/hooks) on 2026-10-18.

## Overview

Owns the local development loop, being the run commands, the gate behind `bun run check`, and the Claude Code and git hooks around it. CI runs the same stages through `bun run check:static` and a separate unit job, covered in `canon/context/development/ci.md`.

`CONTRIBUTING.md` states the contributor-facing subset, and what each script does is in the entry for its domain.

## Layout

### Scripts

The run commands, which stack references and `docs/target/projects.md` send a session to, so a command added elsewhere is invisible to them.

| Command                 | Purpose                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `bun run check`         | Verification scoped to changed files. Fails on format drift, regenerates indexes, asserts clean.             |
| `bun run check:ci`      | Every stage via `--all`, the run CI does. Still regenerates.                                                 |
| `bun run check:static`  | Every stage but Tests via `--all --skip tests`, the static job CI runs. Still regenerates.                   |
| `bun run check:format`  | Read-only oxfmt, Prettier for `.astro`, and shfmt format check.                                              |
| `bun run check:shell`   | Read-only shellcheck against `scripts/`, `tooling/`, `src/`, and `.claude/hooks/`.                           |
| `bun run check:lint`    | Read-only oxlint at its default rules, failing on any warning.                                               |
| `bun run check:types`   | Read-only `tsc --noEmit` against `src/`.                                                                     |
| `bun run check:install` | Clones the repo to tmp and asserts `canon init` lands a fresh scaffold.                                      |
| `bun run test:e2e`      | The `*.e2e.test.ts` suites every `check` skips and CI runs, or those under a path. Queues on the Tests lock. |
| `bun run format`        | Auto-fix oxfmt, Prettier for `.astro`, and shfmt formatting.                                                 |
| `bun run design:sync`   | Lands the mapped board frames in `canon/design/`. `--check` writes nothing and exits 14 on drift.            |
| `bun run clean`         | Wipe `node_modules/`, clear bun cache, reinstall.                                                            |
| `bun run update`        | Interactive `bun update` followed by verification.                                                           |

### `src/gate/`

Owns the stage table in `stages.ts`, the scoping and run loop in `sequencer.ts`, and thresholds in `measures.ts`. Consumer replay runs frozen snapshots on a synced-surface change, so before a release run `bun src/cli.ts sandbox replay <checkout>...` against real consumers. Comment run caps fail changed runs, history and share touched files.

- Stages run in table order, all in canon's checkout and the `shared` ones elsewhere. A failure skips `tests` and the run goes on. Unreferenced rules, Audit set, and Comment share per file only report
- The changed set unions the diff against `origin/main`, the working tree, and untracked files. Fallbacks widen, and `--all` forces every stage. On `main` the local ref is HEAD, so the base is remote.
- Indexes and Consumed copies regenerate then assert, so the first run after an edit reports drift and `check:ci` writes the tree. Stage the rewrite and run again, since a rerun alone repeats the diff.
- A stage that cannot read its input is `unmeasured`, which warns locally and refuses under CI. Plugin manifests skips locally without the CLI and fails when `CI` is set

| Tests stage | Behavior                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| Scoped run  | `vitest related` takes changed `.ts` files plus the tests `corpus-readers.ts` finds reading a changed file |
| Pr suites   | They spawn the CLI, so a change under `src/pr/` or `src/commands/pr/` runs every test in both folders      |
| Full run    | A test config or `package.json` runs every suite. Both modes skip the e2e suites                           |
| No gh auth  | `GH_TOKEN` and `GITHUB_TOKEN` are removed and `GH_CONFIG_DIR` names an empty folder, as on CI's runner     |

### `src/init/`

Installs each domain `canon init` runs, as the steps `runDomains` walks in `run.ts`.

- `runDomains` catches a failed domain and lets init report the ones that worked, so the `check:install` assert loop is the only guard against a silently truncated install
- Every domain init installs needs at least one asserted path in `scripts/core/install-check.ts`, and a conditional domain needs its condition met in the gate's `canon init --stack base` call
- `check:install` clones the last commit, so an uncommitted fix is invisible to it

### `src/process/`

Spawns `src/cli.ts` as a real process against a temporary directory, so a case asserts what an in-process call cannot, being whether a verb is registered, how it exits, and whether `--json` parses off stdout alone.

- A case drives `gate run` in a target fixture, as `gate.test.ts` does, or kills it at the warning, as `checkout-mismatch.test.ts` does, since a canon run reaches Tests and re-enters the suite.
- To add a case, write the fixture under a per-test `mkdtempSync`, then assert the file tree, exit code, and parsed record together. Take a count from the verb's catalog.
- `runCli` points `HOME` and the state folder under the case's `cwd` and throws `ContainmentViolation` when a spawn writes into the real `stateDir()`
- Run one test file as `bun --bun vitest run <path>`. Without `--bun` a module importing `bun` fails at collection, and bare `bun test` runs Bun's own runner, which lacks vitest's `expect` context.
- `vitest.global-setup.ts` queues a full hand run and any end-to-end run on the Tests lock, never another filtered, watch, or CI run. `CANON_HELD_LOCK` skips it. `maxWorkers` is `'50%'` outside CI.

### `.claude/hooks/`

Holds this repository's Claude Code hooks, wired through `.claude/settings.json`. Each seeded hook has a twin in `tooling/claude/seeds/.claude/hooks/` maintained by hand, and ten of the fourteen shared names stay byte-identical. Only `plan-guard.sh` has a test comparing its two copies, in `src/hooks/guard/plan-and-session.test.ts`.

- `standards-audit.sh`, `reply-links.sh`, `session-name.sh`, and `records-push.sh` differ on purpose, since the seed resolves an installed `canon` alone and this copy prefers `src/cli.ts`
- Every hook reading a payload opens with `IFS= read -r -d '' -t 2 input`, never `cat`, as the tests under `src/hooks/guard/` hold. The bound is canon's own, and `scratch-guard.sh` fails open on it
- `memory-guard.sh` and `review-post-scan.sh` cut a `Bash` command with one `awk` pass that drops heredoc bodies, and an arithmetic or `let` shift is text rather than an opener
- `precompact-handoff.sh` blocks the first manual `/compact` once and instructs on `auto`, where a block reaches nobody. `silent-turn.sh`, `reply-links.sh`, and `session-name.sh` block once on `Stop`.
- Auto memory is off and `Agent` and `Task` are denied, as in the seed, though Workflow agents still run. Compaction, usage-limit, and inbound settings stay per-operator.

### `.husky/`

Holds the git hooks, which run as POSIX sh under `sh -e`, so each `grep` that may match nothing sits in an `if` or behind `||`.

- `pre-commit` runs `lint-staged`, `commit-msg` runs `commitlint`, and `pre-push` runs `bun run check`. `post-rewrite` delegates to `post-merge` on `rebase`.
- `post-merge` prints a changed lockfile's frozen install, returns without `.canon/tasks` or `canon`, then runs `canon hooks post-merge`, whose verb in `src/hooks/post-merge.ts` owns the six steps
- Each step is a child verb, being the task archive, `records push`, `worktrees retire-members`, `worktrees reclaim`, `upgrade`, and `claude plugin-update`, and a `CANON_SKIP_*` switch skips one
- The two worktree children carry no `--root` and share `CANON_SKIP_RECLAIM`. `reclaimReport` reads `process.cwd()` and refuses the worktree the pull ran in, and every other step passes the main root.
- `tooling/base/configs/.husky/post-merge` is the target's copy without the source-CLI fallback, and `post-merge-hook.test.ts` runs its shared cases against both

### `.canon/`

Holds the gitignored record folders, where `canon/context/context-model.md` fixes the rule that every gitignored record lives here and nothing tracked does.

- A linked worktree resolves `plans/`, `review/`, and `tasks/` at the main root. `Edit` and `Write` refuse a main-root path, so write through the routes `session-worktree` states.
- `records-index.sh` regenerates the task board index, since the index walk skips gitignored folders. A shell write fires no `PostToolUse` hook, so `task-create` regenerates positionally.
- `board-validate.sh` runs `canon tasks validate` after an edit to `priority.md` and hands back its findings without blocking, so a hand edit is named in the turn that made it
- `canon tasks archive` moves a shipped task and its plan into `archive/` inside their own folders, and the `Pull request:` line is what lets a merge close the task
- `canon records push` backs every folder but `tmp`, `ordinal-locks`, and `.records.git` to a private remote through `.canon/.records.git`, skipping the media `MEDIA_PATHSPECS` names under `video/`

### `assets/evidence/`

Holds the dev regression baselines, one subfolder per area. Dev evidence is what a developer compares across a change, and prod evidence is a capture shown to a reader.

- The location tells the kind. Under `assets/evidence/` is dev, and any other tracked `evidence` folder is prod. `canon pr evidence` compares both.
- `assets/evidence/home/` is the site baseline
- `web/public/evidence/` is prod and hand-placed, while `.gitignore` ignores `web/evidence/` on purpose, since the site's flagged captures commit under `assets/evidence/home/`
- `.canon/evidence/` and a groundwork track's `evidence/` are gitignored proof a record cites, and `canon migrate scratch-evidence` moves a cited folder out of `tmp/`
- Design commits no dev baseline yet, and the social card in `assets/frames/` is neither kind

### `assets/film/`

Holds the HyperFrames source of the launch film, which `scripts/core/render-film.ts` renders into the launch loops, MP4s, and posters under `assets/loops/`, a launch asset the landing page no longer plays.

- No gate renders it, so an edit to the source leaves the committed outputs stale until someone runs `bun run film:render` and commits them
- `.oxfmtrc.jsonc` ignores the folder, since reflowing the markup can move whitespace the compositions lay out
- `package.json` ships neither folder, and `.gitignore` drops the `renders/`, `.hyperframes/`, and `.thumbnails/` a render or preview writes

### Other folders

Smaller folders the loop touches.

- `scripts/` owns every shell script except the Claude Code hooks, grouped by domain
- `scripts/core/` owns the checks that stay scripts, such as the skill-path and seed-independence walks
- `src/hooks/` owns `canon hooks`, whose `post-merge` verb the `.husky/` hook hands off to, and the guard tests the shell hooks answer to

## Gotchas

- `check:lint` passes `--disable-nested-config` to skip the golden configs under `tooling/*/configs/`, and `check:types` needs `typescript` in `devDependencies`, not hoisted from an astro peer
- `canon gov regen` defaults `--root` to wherever the binary is installed, so from a worktree pass `--root <literal-path>`
- The reader selector reads a test and its sibling `fixture*.ts` for a path spelling, so a path built in any other helper or a root glob is missed on a push and fails in CI's `--all` run
- A file whose name ends in `index.md`, staged or untracked, trips the Indexes stage even under `auto: false`
- A line number cited into a file the entry does not own goes stale with nothing comparing it, so cite a named identifier
