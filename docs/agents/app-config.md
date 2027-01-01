---
title: App config
description: Every table and key in canon/config/app.toml, being how canon drives, proves, and films the app, which full test run holds its merge, and which device classes it supports
---

# App config

`canon/config/app.toml` holds how canon drives, previews, proves, health-checks, films, and merges the app, one table per concern. Every key is optional unless its row says otherwise.

A table left out, or present only as comments, reads as absent, and its reader falls back to the older file `canon migrate app-config` folds into it. `canon docs config` lists those files, the other config files, and what the gate checks. `canon docs preview-config` lists the `[preview]` keys.

## [drive]

Read by `app-drive`, `ui-film`, `review-ui`, and `canon intake drive-check`, to start the app in a worktree and open it.

| Key             | Type        | Default       | Holds                                                         |
| --------------- | ----------- | ------------- | ------------------------------------------------------------- |
| `launch`        | string      | asked         | The shell command that installs, builds, and serves the app   |
| `data`          | string      | none          | A fixture path in the worktree to load before serving         |
| `personas`      | string list | asked         | Who uses the app, each driven through every goal              |
| `access`        | string      | served root   | A path or address opening the app's start state               |
| `scripts`       | string list | none          | Scenario files a drive runs once per persona before any goal  |
| `proposals`     | string      | intake folder | Where the fallback mock goes when the copy hosts none         |
| `board-project` | string      | `drive-<nn>`  | The board project a drive draws in, `<nn>` the intake ordinal |
| `board-folder`  | string      | `Drives`      | The board's home folder the project files under               |
| `services`      | tables      | none          | Each extra process the full app needs, named by its own table |

`no-address`, on the flat table alone, says why no browser can open the app:

- It turns the UI review and the reel off for the whole repository, and is refused beside an `access`, a target, a `[preview]` table, or a `[prove]` table
- A person checks the boxes, and a painted path still owes a capture

A `[drive.services.<name>]` table names a process the app needs beside its `launch`, such as an assistant or voice server. Its `launch` starts that process, and its `goals` lists the `## Goals` bullets it serves, so a drive the brief bars from starting it records those goals as not driven before it builds.

A second app in the same repository takes a `[drive.targets.<name>]` table holding the keys above and `root`, the folder its `launch` runs from. A key it leaves out falls back to the flat key, except `board-project`, which defaults to `<name>-<nn>`, and `services`, which a target names for itself or goes without.

```toml
[drive]
launch = "bun run build && bun run preview"
personas = ["a designer laying out a board"]
access = "/"

[drive.services.assistant]
launch = "bun run assistant"
goals = ["Ask the assistant about a board"]

[drive.targets.web]
root = "web"
launch = "bun run build && bun run preview"
```

A desktop target also takes `window`, a key the flat table does not read. It names the binary its `launch` leaves, as a path relative to its `root`, and the drive launches that binary and attaches to its window rather than opening an address.

## [prove]

Read by `canon pr prove`, for an app no browser opens, such as an editor extension. The project's own command starts the real app and leaves pictures and a clip, and the UI review judges those in place of a page it drives.

| Key        | Type        | Default  | Holds                                                        |
| ---------- | ----------- | -------- | ------------------------------------------------------------ |
| `run`      | string list | required | An argv that starts the app and leaves the pictures and clip |
| `install`  | string list | none     | An argv installing the clean checkout before the run         |
| `pictures` | string list | none     | Globs for the pictures, relative to the repository root      |
| `clips`    | string list | none     | Globs for the clips, relative to the repository root         |

Declare `pictures`, `clips`, or both. Only a file the run wrote is read, so a committed picture the run left alone is never judged.

- A project declaring `[preview]` too is reviewed through the command, and `no-address` beside it is refused
- A clip posts to the pull request only with the text it shows beside it, as `<clip>.txt` with one string per line. `canon pr prove --help` says why.

```toml
[prove]
run = ["bun", "run", "screenshot"]
install = ["bun", "install"]
pictures = ["e2e/evidence/**/*.png"]
clips = ["test-results/**/*.webm"]
```

## [full-run]

Read by `canon pr lift` and `canon pr merge`, for a project that runs its slow tests only after a merge. Each holds a pull request until a run of the workflow, started by hand, passes at its last commit.

| Key        | Type        | Default      | Holds                                                   |
| ---------- | ----------- | ------------ | ------------------------------------------------------- |
| `workflow` | string      | required     | The workflow's file name under `.github/workflows/`     |
| `paths`    | string list | every change | Globs, and only a change under one of them owes the run |

The workflow needs a `workflow_dispatch` trigger, on the default branch too. In a private repository each run uses the account's included minutes, so nothing turns the table on for a project.

- The run is asked for last, once the reviews and the required checks clear. The refusal carries the command that starts it as `next`, and canon never starts one itself.
- Only a run started by hand counts, and a canceled one does not. A new commit owes a new run, a rebase included.
- A release-please pull request owes none, and a Dependabot one does
- The table is read from the base branch, so a pull request that deletes it still owes the run, and one that adds it owes nothing
- A malformed table, or a workflow GitHub does not find, refuses `gh-failed` with the cause on stderr. The fix is held too, so merge that one on GitHub.

## [health]

Read by `canon pr local` before it posts a local preview link.

| Key         | Type        | Holds                                              |
| ----------- | ----------- | -------------------------------------------------- |
| `paths`     | string list | Paths that must answer, each starting with one `/` |
| `page-only` | string list | Folders whose server has no health path            |

## [painted]

Read by `canon pr evidence`, `ui-checklist`, and the capture gates, to decide whether a diff changes something a person sees. `canon pr evidence` reads the copy at the pull request head, so a pull request editing its globs is judged by them.

| Key           | Type        | Holds                                    |
| ------------- | ----------- | ---------------------------------------- |
| `paths`       | string list | Visible-change globs, beside canon's own |
| `exclude`     | string list | Globs that never count as visible        |
| `reel-inputs` | string list | Other files a filmed reel depends on     |

## [device-classes]

Read by the screenshot harness, `canon design classes`, `canon pr evidence` at the pull request head, and the `Device classes` gate stage. Without the table a project supports phone, tablet, and desktop.

| Key       | Type        | Holds                                                                     |
| --------- | ----------- | ------------------------------------------------------------------------- |
| `default` | string list | The classes every surface supports, from `phone`, `tablet`, and `desktop` |
| `why`     | string      | The reason, required whenever `default` is set                            |

A surface that differs takes a `[device-classes.scopes.<name>]` table holding `groups`, `paths`, `classes`, and a `why`. A changed path matches a scope by a prefix in `paths`, and a name in `groups` answers `canon design classes --group` alone.

```toml
[device-classes]
default = ["desktop"]
why = "The board is a canvas"

[device-classes.scopes.landing]
paths = ["web/"]
classes = ["phone", "tablet", "desktop"]
why = "The landing page meets phones first"
```
