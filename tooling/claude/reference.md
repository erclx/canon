# Tooling Claude reference

## Overview

The claude stack installs the Claude Code workflow into a project through `canon claude`. Every file it ships is a seed, written once and never overwritten, so a project fills `CLAUDE.md` in after init.

## Seeded records

- `CLAUDE.md` holds project context and rules, auto-loaded by Claude Code each session
- `canon/REQUIREMENTS.md` holds the project's problem, goals, and non-goals
- `canon/DESIGN.md` holds the visual intent and the decisions behind it
- `canon/context/` holds per-domain narrative, with `index.md` as the discovery anchor
- `.claude/settings.json` holds project-level Claude Code config. User-level config installs separately through `canon claude setup`.

## Record folders

- `.canon/tasks/` holds one file per task plus a generated `index.md`, local scratch only, with `backlog/` holding parked tasks and `archive/` the ones that shipped
- `.canon/plans/` holds execution detail for multi-step tasks, and `canon tasks archive` moves a `feature-*.md` plan into `archive/` when the `post-merge` hook archives its task
- `.canon/review/` holds the reports a review or measurement skill writes, such as `ui-performance-<slug>.md`
- `.canon/tmp/` is ephemeral scratch, safe to delete without loss
- `.claude/worktrees/` is where `EnterWorktree` creates a linked worktree, which is why it stays under `.claude/`

## Ignored roots

The `# Claude` group ignores `.canon/` whole, so nothing tracked may land there and a record folder added later needs no new entry.

- Keep `.claude/worktrees/` as its own entry, since the harness requires a worktree's target to sit under `.claude/`
- Expect a project scaffolded before the move to keep its records under `.claude/`, since every command reads either root
- Expect `canon gov sync` to remove a retired `.claude/GOV.md` left by a prior install

## Moving the records to `.canon/`

A project installed before the split holds its records under `.claude/`. `canon migrate records` moves them and repoints every tracked file that cites one, reporting the plan until `--write` is passed.

- Run `canon tooling sync claude . --write` first. The verb refuses until the project ignores `.canon/`, since a relocated folder under a tracked root commits the task board and plans.
- Move soon after the sync, since until then the records sit at a root the shipped ignore set no longer names and a `git add -A` picks them up
- Run `bun src/cli.ts migrate records --root <project> --write` from a canon checkout while the installed binary answers `unknown command`
- Read the `ok` field out of `--json` rather than the exit code, which a shell wrapper around `canon` can flatten

## Upgrading from a single-file board

A project installed before the board became a folder still holds `.claude/TASKS.md`, and nothing migrates it. `canon claude init` seeds an empty `.canon/tasks/index.md` beside it, so every skill reads the empty catalog while the real board sits unreferenced.

1. Split each `###` block into `.canon/tasks/vXX.Y-<slug>.md`, adding the `title` and `description` frontmatter the `task-create` skill requires. Compare each new file against its source block.
2. Run `canon indexes regen --no-stage --root . .canon/tasks/<any-task>.md` to build the catalog.
3. Delete `.claude/TASKS.md`, and swap its `.gitignore` entry for `.canon/tasks/`.

## CLI

| Command              | What it does                                                              |
| -------------------- | ------------------------------------------------------------------------- |
| `canon claude init`  | Seeds `.claude/` workflow docs, updates `.gitignore`                      |
| `canon claude sync`  | Reconciles `.gitignore` against the manifest. Reports seeded file status. |
| `canon claude setup` | Installs user-level config to `~/.claude/` once per machine               |

`canon claude setup` writes the statusline, the permissions allow and deny lists, and the skill listing budget, and removes the empty attribution pair an earlier setup wrote.

## CLAUDE.md

- Fill in the seed's placeholder project name, description, and key paths after init
- Keep its sections `Context`, `Commands`, and `Key paths`, since skills detect, extend, or skip by heading
- Group `Key paths` under H3s, each opening on a lead sentence, before it runs past 5 bullets. `canon markdown audit` and `canon claude sync` both report a longer run.
- Keep the `Context` section to one line pointing at the state docs, since `plan-change` does the parallel read when invoked

## Seed docs

- Read a seed doc's guidelines preamble above the first H2 as instructions for filling the sections below, never as a section to populate

## settings.json

- Keep only what is project-specific in the project file, since project settings layer over user settings
- Expect `permissions.deny` to hold `Agent` and `Task`, so no session spawns a subagent and parallel work runs as separate background sessions
- Expect `autoMemoryEnabled` to be `false`. A person turns it back on for themselves in `settings.local.json`.
- Run `canon migrate session-defaults` on a target seeded before those defaults or the merge entries, since sync cuts only retired hook entries from an existing settings file

The seed denies `Bash(gh pr merge:*)` and the REST form `Bash(gh api *pulls/*/merge*)`, so an agent merges only through `canon pr merge`. It carries no rule on that verb, since an ask prompts even in auto mode. A target gets both denies from `canon migrate session-defaults --write`, and sync warns while either is absent.

Neither covers more than the form an agent writes by default. A target migrated earlier can still ask before `canon pr merge`, and one seeded before the ask can still deny it. The migration never removes an entry, so `canon claude sync` names each with the hand removal until the operator deletes it.

### Session checks

The seed carries no hook, since the canon plugin runs each check in every project canon has stamped.

| Event       | Checks                                                                |
| ----------- | --------------------------------------------------------------------- |
| PreToolUse  | `search-reminder`, `scratch-guard`, `review-post-scan`, `plan-guard`  |
| PostToolUse | `standards-audit`, `records-index`, `board-validate`, `pr-create-log` |
| Stop        | `reply-check`                                                         |
| SessionEnd  | `records-push`                                                        |

Older releases seeded each check as a script under `.claude/hooks/`. `canon sync` deletes an untouched script with its settings entries, holds one the project edited, and holds them all while the plugin cannot run the checks.

- Run `canon claude decline <check>` to turn a check off, since deleting its script hands the check to the plugin
- Run `canon claude customize <check>` to keep an edited script running in place of the plugin's check

### The reply check

The `reply-check` check sends the reply back at most once, naming together every unnamed write, missing link, bare session id, and launch prompt an orchestrator pasted.

- A write under a linked worktree must appear by its absolute path, and any other by its basename
- A write under a `.canon/tmp/` folder is skipped, and so is one outside both the main worktree and the working tree of the session
- A turn with no write, link, or 8-hex token exits before `canon` starts
- It replaced `silent-turn.sh`, `reply-links.sh`, `session-name.sh`, and `path-form.sh`, which `canon sync` deletes under the same rules
- `canon sync --check` names each retired script still wired under `hooks.retired`, and an edited one stays with its hand removal

### The UI pass entries

A dispatched UI reviewer stopped on a permission prompt mid-pass, so the seed's allow list names the canon verbs a pass runs. An allow rule resolves before auto mode's classifier, so each entry is as narrow as a pass needs. It names `canon pr review-copy` for a code reviewer too, with an `ask` on its `--head`, which clears the outside-author check.

- `Bash(canon drive:*)` and `canon pr` by subcommand, being `head`, `checks`, `evidence`, `local`, `drive-copy`, `frames`, `tick`, and `lift`
- `Bash(canon pr body:*)`, a worker's body sync, which carries the UI pass line `tick` writes from the live body
- No `canon pr` wildcard, since it would also approve `close`, which deletes a branch, and `preview`, which deploys
- No `canon browser` entry in any form, since its session flag sits before the subcommand and a rule allowing a screenshot also allows `run-code` and `eval`
- No `rm`, `cp`, or `mkdir` entry. A pass folder sits at an absolute main-root path no seeded rule can name.

The deny list carries what a pass must never run, and a deny wins over any allow.

- `Bash(canon browser *install-browser*)`, so a pass never installs a browser, the `-s=<name>` session form included
- `Bash(canon pr frames *--drop*)` and `Bash(canon pr frames *--prune*)`, since both force-move the shared frames ref and a pass runs only `--add` and `--reel`

A pass still prompts for `gh api`, `curl`, and `canon pr preview --check` under a mode that asks for every command. `canon migrate session-defaults --write` adds the absent entries to an existing target, and `canon claude sync` warns while any is missing.

### The plan guard

The `plan-guard` check blocks a new plan until `plan-change` is invoked for it, as a heredoc loads no plan rule. It passes when no assistant tool call in the transcript parses, though a format change in the Skill call alone still blocks. It logs each decision under `.canon/tmp/hooks/plan-guard/`.

That log also names each plan's owner, the session on the last `pass` line for it, and guards a write onto an existing plan.

- Another session's write onto the main-root plan is refused until it has a `Read` of that file stamped at or after the owner's time. The refusal names the owner and that time.
- A `cp` source, or a same-named plan in another folder, is never judged.
- The owner amends freely, and a plan no `pass` line names passes.
- A missing or unreadable session id, transcript, or log passes, and so does a transcript where no tool call parses.
- Each judged amendment logs `amend` or `block-owned` with its `owner=` and `owned_at=`.

## User settings

- `canon claude setup` installs `tooling/claude/user/settings.template.json` once per machine
- It raises `skillListingBudgetFraction` to `0.02` so skill descriptions stay in the listing, and keeps a higher value
- It allows `Bash(bun run *)` under `permissions.allow`
- Its `permissions.deny` holds `Read(**/.env)` and `Read(**/.env.*)`, blocking accidental secret exposure across any project
