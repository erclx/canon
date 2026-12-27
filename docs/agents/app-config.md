---
title: App config
description: Every table and key in canon/config/app.toml, being how canon drives, previews, and films the app and which device classes it supports
---

# App config

`canon/config/app.toml` holds how canon drives, previews, health-checks, and films the app, one table per concern. Every key is optional unless its row says otherwise.

A table left out, or present only as comments, reads as absent, and its reader falls back to the older file `canon migrate app-config` folds into it. `canon docs config` lists those files, the other config files, and what the gate checks.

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

`no-address` is a string on the flat table alone, giving the reason no browser can open the app, such as `"A VS Code extension"`. `canon pr evidence` reads it at the pull request head, and a person checks the boxes instead.

- It turns the UI review and the reel off for the whole repository, so leave it out when any app in it has an address
- A changed painted path still owes a capture or a waiver
- An empty reason or a config that does not parse is warned about, and the review stays on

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

## [preview]

Read by `canon pr drive-copy` and `canon pr local`, so a reviewer's preview runs on a fresh copy of the folders the server writes.

| Key       | Type        | Default               | Holds                                                                      |
| --------- | ----------- | --------------------- | -------------------------------------------------------------------------- |
| `writes`  | string list | required              | Folders a running preview saves into                                       |
| `keep`    | string list | none                  | Paths inside `writes` a rebuild leaves as the server wrote them            |
| `seed`    | string list | none                  | An argv that lays demo state into the copy                                 |
| `env`     | string      | `CANON_PREVIEW_ROOT`  | The variable the server reads for the copy's root                          |
| `install` | string list | none                  | An argv installing a pinned checkout of the head, so a pass serves from it |
| `serve`   | string list | none                  | An argv starting a fresh server per review pass                            |
| `port`    | integer     | required with `serve` | The port that server takes before the worktree offset                      |

### A second app's preview

A second app in the same repository takes a `[preview.targets.<name>]` table holding the keys above and three more, so a pull request changing that app is reviewed on it. A name holds letters, digits, `-`, and `_`, and `main` is taken, since it names the flat table.

| Key      | Type        | Default  | Holds                                                               |
| -------- | ----------- | -------- | ------------------------------------------------------------------- |
| `root`   | string      | required | The app's folder, which its `seed`, `install`, and `serve` run from |
| `paths`  | string list | none     | Folders or files outside `root` whose change counts as this app's   |
| `health` | string list | none     | Paths that must answer on this app, each starting with one `/`      |

No key a target leaves out falls back to the flat table. `writes` may be left out, since a static site saves nothing, and `health` left out checks the page alone rather than the main app's `[health]` list. `writes` and `keep` stay relative to the worktree, and a command needing the repository root steps up by itself.

```toml
[preview.targets.web]
root = "web"
serve = ["bun", "run", "preview"]
port = 4321
```

Both verbs pick the target from the changed paths, or take one through `--target <name>`.

- The longest `root` or `paths` entry holding a changed path wins, so a target inside another takes its own changes, and an entry two targets share picks both
- A path no target holds, such as a lockfile, belongs to the flat table. With no flat table it picks nothing, never the first target.
- A change touching two apps names both in `targets`, the main app first, and a review drives each in turn

## [health]

Read by `canon pr local` before it posts a local preview link.

| Key         | Type        | Holds                                              |
| ----------- | ----------- | -------------------------------------------------- |
| `paths`     | string list | Paths that must answer, each starting with one `/` |
| `page-only` | string list | Folders whose server has no health path            |

## [painted]

Read by `canon pr evidence`, `ui-checklist`, and the capture gates, to decide whether a diff changes something a person sees. `canon pr evidence` reads the copy at the pull request head, so a pull request editing its globs is judged by them.

| Key           | Type        | Holds                                                    |
| ------------- | ----------- | -------------------------------------------------------- |
| `paths`       | string list | Globs that count as a visible change, beside canon's own |
| `exclude`     | string list | Globs that never do                                      |
| `reel-inputs` | string list | Other files a filmed reel depends on                     |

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
