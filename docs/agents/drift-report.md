---
title: Drift report
description: What canon sync --check reports, being the drift states, the ten side sections no sync applies, and version skew
---

# Drift report

What `canon sync --check` reports and which states fail CI. `canon docs install-and-sync` covers what each sync verb writes.

## Drift report

`canon sync --check` writes nothing and needs no clean tree. `--json` emits the record, `--exit-code` fails CI.

| State        | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| `stale`      | Still matches what the toolkit installed                                |
| `customized` | The project edited it                                                   |
| `stranded`   | Sits at a path the toolkit no longer installs to                        |
| `orphaned`   | The project authored it                                                 |
| `drifted`    | No stamp covers it                                                      |
| `missing`    | Governance only. The recorded stack lists it, or a split rule leaves it |
| `retired`    | Governance only. The toolkit no longer ships it                         |
| `renamed`    | Governance only. The toolkit ships it under a new name                  |

`retired` and `renamed` count toward `--exit-code`. `orphaned` and `missing` do not.

- Attribution reads `canon/config/config.json`, then `.claude/canon/config.json`, then the retired `.claude/canon.json`, and moves none
- With none it matches the toolkit's git history, where a published version is `stale` and anything else `drifted`. A registry install has no git and reports `historyUnavailable`, apart from seeds.
- `covers` names the domains the target stamped, and each domain keeps its own anchor
- Tooling records its stack chain, nearest first, and never counts toward `--exit-code`
- `tooling.measured: false` means none was recorded, as where `canon init` left tooling out, until the next `canon tooling sync`. A workspace root records nothing, so run the check against a package.

A registry install attributes seeds from the seed history index its package ships, so an older shipped seed reads `stale` there as it does in a clone.

## Side sections

Ten sections sit outside the per-domain scan, and no sync applies them. Each but `userSettings`, which describes the machine, returns empty when `managed` is false. A managed target holds `.claude/`, a `CLAUDE.md`, or a root-layout domain, and an unmanaged one is routed to `canon init`.

| Section           | Reports                                                                            | Exit |
| ----------------- | ---------------------------------------------------------------------------------- | ---- |
| `seeds`           | Each seed as `matching`, `stale`, `drifted`, `missing`, or a hook as `retired`     | No   |
| `superseded`      | A file a newer seed folder replaced, as `replacedBy`. Never deleted.               | No   |
| `unmigrated`      | A domain at its old root, with `rootPath`, `installPath`, and a count              | Yes  |
| `unmovedSurfaces` | A surface at its `.claude/` spelling, as `rel` and `movesTo`                       | No   |
| `newRules`        | A rule the recorded stack lists and the tree lacks                                 | No   |
| `newSkills`       | A plugin skill the target has not seen. Needs no command.                          | No   |
| `reverse`         | `unclaimed` folders the toolkit once shipped                                       | No   |
| `hooks`           | Hook `writes` and `held` scripts, unwired hooks, and `retired` entries still wired | Yes  |
| `permissions`     | `leftovers`, settings entries the toolkit once wrote and dropped                   | No   |
| `userSettings`    | `leftovers`, values an older canon left in your own user settings                  | No   |

The Exit column marks what counts toward `--exit-code`, which for `hooks` is a write, an unwired hook, or an `unreadable` state. `canon migrate surface-roots` closes `unmovedSurfaces`, `canon gov install` closes `newRules`, and `canon sync` closes `hooks`. A `reverse` entry is attributed `dropped`, `project`, or `unattributed`.

`newRules` and `newSkills` come back empty on a shallow clone or registry install, which is unmeasured rather than clean.

### Waiting hooks

A `hooks.held` entry in state `waiting` is a script the sync will delete and cannot yet. `hooks.pluginGap` carries the `reason` and a `message` with the fix where the canon plugin cannot take over, and an `unreadable` state holds each script too. A held script never counts toward `--exit-code`.

### Leftover permissions

Each `permissions.leftovers` entry carries its `list`, the `entry`, and a `removal` naming the hand edit and what it changes. No command removes one, since a project may have typed the same entry on purpose. An `unreadable` state means the lists were never read, so it says nothing about leftovers.

### Leftover user settings

`userSettings` reads `settings.json` under `CLAUDE_CONFIG_DIR`, or `~/.claude` when that is unset or empty, and names the file in `path`. Its `state` is `read`, `absent`, or `unreadable`, and the last carries a `reason` and says nothing about leftovers.

Each leftover carries its `key`, the `effect` it has, and the `command` that clears it. The one key is `attribution`, set to a pair of empty strings that hides Claude's credit. The check cannot tell an old canon write from a person's choice, so it leaves two other forms alone for someone who wants no credit:

- The pair with `sessionUrl` set to `false` beside it, which older Claude Code versions read too
- `attribution` set to `false`, which needs Claude Code 2.1.281 or later. An older version rejects it and skips the whole settings file, deny rules included.

## Starter file causes

`canon tooling diff <stack> --json` compares each present seed with every version the toolkit shipped. A seed that differs keeps its `present` state and gains a `cause`, which never raises `totalChanges` or changes the exit.

| Cause          | Meaning                                               |
| -------------- | ----------------------------------------------------- |
| `stale`        | An older shipped copy the project never touched       |
| `edited`       | Matches no version shipped, so the project changed it |
| `unattributed` | The toolkit had no history to compare it with         |

## Version skew

`canon sync --check` and `canon claude skills drift` report the installed version against the newest published one in `skew.state`. The report never changes an exit code, so branch on the field.

| State     | Meaning                                              |
| --------- | ---------------------------------------------------- |
| `behind`  | Names `canon upgrade` as the remedy                  |
| `current` | Installed matches published                          |
| `unknown` | Carries the reason the registry could not be reached |

`canon upgrade --json` adds `pending`, where the checkout holds a release npm does not serve yet. `checkout` names it, `message` starts `CLI stays at`, and the exit is 0.
