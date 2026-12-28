---
title: Preview config
description: The [preview] table of canon/config/app.toml, being the copy a reviewer's preview runs on, the pinned install, the server per pass, and a second app's own preview
---

# Preview config

The `[preview]` table of `canon/config/app.toml`. `canon docs app-config` lists the other tables of that file.

## [preview]

Read by `canon pr drive-copy` and `canon pr local`, so a reviewer's preview runs on a fresh copy of the folders the server writes. The web stack's `bun run screenshot` reads `writes`, `keep`, and `env` too, to give each capture worker its own copy.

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
