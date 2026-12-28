---
title: Target sync
description: Check what drifted in a toolkit-managed project and pull it in, per domain or all at once, and update canon itself
category: Agent surface
---

# Target sync

A target pulls toolkit changes per domain, through one catch-all and several targeted entry points. A project scaffolded before a layout move runs [target migrations](../migrations/index.md) first. See [install and sync](../agents/install-and-sync.md) for what each verb writes.

## Check first

`canon sync --check <path>` reports drift without writing, split by cause. `canon:target-check` groups the same state by domain and repairs nothing. `canon:target-update` is the guided path, previewing the drift and then applying it on your go-ahead.

The report opens with the binary version against the newest published one, and a version behind means run `canon upgrade` first.

| Cause             | Meaning                                     | Action                                   |
| ----------------- | ------------------------------------------- | ---------------------------------------- |
| `stale`           | Matches what the toolkit installed          | Take the update                          |
| `customized`      | Carries local edits                         | Decide by hand against the toolkit       |
| `stranded`        | Sits where an older toolkit installed it    | Relocate by hand                         |
| `retired`         | A rule the toolkit no longer ships          | `canon gov sync` deletes it              |
| `renamed`         | A rule shipped under a new name             | `canon gov sync` installs the new one    |
| `seeds`           | A seed the project edited                   | Merge by hand                            |
| `unmovedSurfaces` | A surface still at its `.claude/` spelling  | `canon migrate surface-roots`            |
| `newRules`        | A rule your stack ships that you lack       | `canon gov install <stack> --add <rule>` |
| `permissions`     | A settings entry the toolkit once wrote     | Remove by hand if you do not want it     |
| `userSettings`    | An old value in your own user settings      | `canon claude setup`                     |
| `reverse`         | A folder at a path the toolkit once shipped | Read its verdict below                   |

Attribution reads `canon/config/config.json`, falling back to `.claude/canon/config.json`. Without a stamp the report reads the toolkit's git history, which needs a clone. `newRules` installs nothing, and a target on a retired stack such as `react` or `astro` runs `canon gov detect . --stack node --json` for the rules its manifests propose.

`reverse` marks each folder:

- `dropped` is the toolkit's copy, with the publishing commit
- `unattributed` means the toolkit shipped the path, but the content matches no published version
- `project` means it only shares a retired name

`--json` prints a machine-readable report. Use `--exit-code` to fail CI when a target falls behind. Project-authored files, superseded files, seed drift, tooling, `permissions`, `userSettings`, `reverse`, and an edited hook never count toward that code. An unmigrated domain does, and so does a hook script `canon sync` would delete.

## Update canon itself

Nothing refreshes on its own. Claude Code ships auto-update off for third-party marketplaces, so an installed copy serves whatever version it was installed at until you refresh it.

```bash
claude plugin marketplace update canon
claude plugin update canon@canon
canon upgrade
```

The first two update the skills, the third updates the CLI, and they move independently. Restart Claude Code, or run `/reload-plugins`, to pick the skills up.

`canon upgrade` reads the package manager off its own install path and reinstalls with that one. It names what it detected before it runs anything, and it refuses a source checkout rather than reinstalling over your clone. It pins the version npm serves, retries a failed install for about 90 seconds, and fails if the old one is still installed.

### Checking for drift

`canon sync --check` and `canon claude skills drift` both report the installed version against the newest published one, and neither changes its exit code over it, so an offline machine reads unknown rather than red.

To stop doing this by hand, turn auto-update on once under `/plugin` in the Marketplaces tab. Confirm what you are running with `canon --version` and `claude plugin list`.

## Catch-all

`canon sync <path>` runs every installed domain's sync and touches no seed but the hook scripts older releases put under `.claude/hooks/`. The canon plugin runs those checks now, so sync deletes each script history proves untouched, with its entries in `.claude/settings.json`. A script the project edited is held and listed.

### Hook scripts and the plugin

Sync deletes no script while the plugin cannot take over, and names the reason and the command that fixes it. A session opened without the plugin runs no checks.

- It waits on a plugin that is missing, off in the project, too old, or unreadable, and on a project with no canon stamp
- Deleting a script does not turn its check off, since the plugin then runs it
- `canon claude decline <check>` turns one off, such as `canon claude decline scratch-guard`
- `canon claude customize <check>` keeps an edited script running in the plugin's place, and both verbs also take the old path

## Targeted

- Seed docs such as `CLAUDE.md` and `canon/REQUIREMENTS.md`: merge by hand, keeping the project's customizations
- Installed governance rules: `canon gov sync <path>`, which adds no new rules and reports coverage afterward
- Tooling configs and seeds: read differences with `canon tooling diff <stack> <path>`, then `canon tooling sync <stack> <path> --write`, which holds an edited config and copies each seed once
- Tooling dependencies: a dependency on a later major than the stack pins reads as `ahead`, and sync leaves it
- Index regeneration: `canon indexes regen`

After `canon gov sync` applies, it lists each rule it copied with its globs and how many project files match. A `ui/` rule adds a pointer to `/canon:ui-audit`. `--json` writes `{ "coverage": [{ "rule", "paths", "files", "ui" }] }` to stdout, empty when nothing was copied, with `files` null outside git. The report never changes the exit code.

Try a scenario from [sandbox](../../canon/context/development/sandbox.md) before syncing a real project.

### Held, declined, and customized golden files

`--write` replaces a golden config only when canon changed it and the project did not. A config the project edited, or one no earlier write recorded, is held and listed with a `--replace` command that takes the golden copy. A config from a stack the target never synced is a first install and is never held.

A project can also opt out of one golden file or `package.json` script without leaving the stack. Each verb below takes the path relative to the target, as `canon tooling diff` lists it, or a script as `package.json:<key>`. In a project whose app folder is not `src/`, type the path as the project holds it, such as `web/test/setup.ts`.

```bash
canon tooling decline .github/workflows/verify.yml --reason "CI runs elsewhere"
canon tooling customize e2e/screenshot.ts
canon tooling lift .github/workflows/verify.yml
canon tooling customize package.json:test:run
```

- `decline` keeps sync and inject from writing the file again, and leaves a copy the project still holds in place
- `customize` keeps the project's copy of a config through every write, and `diff` exits 1 once the stack ships a newer golden copy
- A seed cannot be customized, since sync never overwrites one, and the starter `e2e/home.spec.ts` is one
- `lift` hands the file back, so the next sync writes it
- For a script, `decline` keeps sync from adding the key, and `customize` keeps the project's value with the same `diff` warning once the stack's value changes

These verbs are the only writers of the record in `canon/config/config.json`, so never edit it there by hand.

## Running sync from an agent session

`canon sync .` applies every domain sync, then offers a commit and pull request that needs a terminal. With no terminal on stdin the syncs apply, the git step is refused, and the command exits 0. Commit yourself. Sync refuses a dirty working tree, and `canon sync --check .` does not.
