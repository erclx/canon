---
title: App drive config
description: The [drive] table of canon/config/app.toml, its keys launch, data, personas, scripts, access, proposals, board-project, board-folder, and services, the script format, the services check and the brief's launch limits, the named targets that let one table drive several apps, a desktop target's window key, the app-drive.toml it replaced, and what a drive does when the table is absent
---

# App drive config

Read at Step 1 of `app-drive`, and cited by every skill that drives the app. A project describes how its app is driven in the `[drive]` table of `canon/config/app.toml`, which the drive reads and never writes.

```toml
[drive]
launch = "bun install --frozen-lockfile && bun run build && PREVIEW_PORT=4530 bun run preview"
data = "fixtures/demo-board"
personas = ["a designer laying out a board", "an agent calling the CLI"]
scripts = ["canon/drive/basics.md"]
access = "/api/access/open"
proposals = ".canon/proposals"
board-project = "drive-<nn>"
board-folder = "Drives"
```

## Keys

`canon docs app-config` lists every `[drive]` key with its type and default. The bullets below carry what a drive does with them that a key list cannot hold.

- `launch` runs from the worktree root and, for a web target, names the port it serves on, so `canon pr local --root` finds it
- `personas` covers an agent or API caller as well as a person in the UI, when the app has one
- An absent `data` means the app starts empty, and an absent `proposals` means a fallback mock stays in the intake folder's `evidence/`
- `access` is read by `ui-film` and `review-ui`, which open their address behind it, and a drive ignores it
- `proposals` holds the fallback mock alone, the standalone HTML a finding's frames are lifted into when the copy cannot host them and the drive draws no board

### Scripts

`scripts` is optional, and a config naming none drives as it did. It holds the basics a drive should run the same way every time, which a goal turned into a step does not, since each drive words the step afresh.

A script is a tracked markdown file the project writes. It takes one H2 per scenario, numbered steps under it, and one `Check:` line naming what a pass looks like.

```markdown
## Open a board

1. Open the app at its address
2. Create a board named `drive`
3. Add one frame and rename it

Check: the frame keeps its name after a reload
```

- A path resolves from the project root, never the worktree's `root`
- A path naming no file is recorded `not-driven` with the reason, and the drive goes on
- `canon intake drive-check` reads the same key for the same target, so a script the config names and the drive skipped fails the check

`scripts.md` holds how a drive runs a script past a failed step, the record it leaves, and what a script should repeat.

### The board key

`board-project` is optional and defaults to `drive-<nn>`. A drive asks about it only when the board holds a versioned project of the stem, such as `landing-v2`, as `drive-board.md` states, so `drive-<nn>` never triggers it.

- Naming the key opts the project in, even with no board yet, while omitting it leaves the call to whether `.canon/board/` exists
- Keep `<nn>` in a value you set, since one project across drives loses which frames came from which
- The board's root is `.canon/board/` at the main root and never a key here, since a second root setting would let `app-drive` and `design-pick` disagree on which board they draw on

`board-folder` is optional and defaults to `Drives`, so every drive's project sits in one home folder beside the others. Set it to another name to file a project's drives apart, or to an empty string to leave each drive's project loose on home. `board.md` under `design-pick`'s references states the call that files it.

### Services

`services` is optional, and a config naming none drives as it did and asks nothing new. Each `[drive.services.<name>]` table names a process the full app needs beside `launch`, such as an assistant or voice server, so the drive meets the gap before it builds rather than mid-drive.

- Start each service from the target's `root` with its own `launch`, after the app's `launch` and before the first goal, naming it in the drive log by its table name
- `goals` names the `## Goals` bullets a service serves, matched on the bullet's text with a bold label and a trailing period stripped, the match `drive.json` uses
- A `goals` entry matching no `## Goals` bullet, or a service lacking `launch` or `goals`, goes to the operator at Step 1 before the build, the way a missing key does
- A goal no service names is never blocked by a forbidden service, and a goal two services name is blocked when either one is

Before the copy is built, read each service against the brief and the session's permissions. A service either forbids starting has every goal it names recorded in `drive.json` as `not-driven`, with a `reason` naming the service and what forbids it, and the drive skips those goals.

Ask for `services` only when a goal fails for a process `launch` did not start, since most apps need none. Hand the operator that table's text at the close, the way a first drive hands over `[drive]`.

### Launch limits

A brief's machine limits, such as no second process, no network, or no billed call, are defaults the operator in the talk session may lift. A lift holds for this drive, so the drive carries on under it rather than relaying it to the controller and waiting.

```json
"lifts": [
  { "limit": "start no process beside launch", "by": "operator" }
]
```

- Record each lift once in `drive.json` as `lifts`, a field this adds to the shape `drive-record.md` states
- `limit` quotes the brief's wording and `by` reads `operator`, since only the operator lifts a limit and a controller or planner message does not
- A service a lifted limit had forbidden starts, and its goals are driven rather than recorded `not-driven`
- `canon intake drive-check` ignores the field, so a drive with no lift leaves it out

## Named targets

A repository shipping a second app, such as a site under `web/` beside the app at the root, names it as a target. The flat keys stay the default target, so a file holding none drives as it did and asks nothing new.

```toml
[drive]
launch = "bun install --frozen-lockfile && bun run build && PREVIEW_PORT=4530 bun run preview"
personas = ["a designer laying out a board"]

[drive.targets.web]
root = "web"
launch = "bun install --frozen-lockfile && bun run build && bun run preview"
personas = ["a developer reading the landing page"]
board-project = "landing-<nn>"
```

A `[drive.targets.<name>]` table takes the flat keys, `root` below, and `window` for a desktop target.

- `root` is the folder inside the worktree the target's `launch` runs from, defaulting to the worktree root
- A key the table leaves out falls back to the flat key of the same name, except `board-project` and `services`, so a target naming no service starts none
- A table may name its own `scripts`, and one leaving the key out runs the flat list
- A target's `board-project` defaults to `<name>-<nn>`, such as `web-<nn>`, while the flat default stays `drive-<nn>`
- A static site with no health path reaches `canon pr local` through `page-only` under `[health]` in `canon/config/app.toml`, so a target carries no health key

Step 1 asks which target a drive runs when the table names any, with the default target among the options.

### A desktop target

A target driven through its window rather than an address names `window`, the executable its `launch` leaves, as a path relative to the target's `root`. The flat table never reads the key, since the default target is a web app.

```toml
[drive.targets.desktop]
root = "desktop"
launch = "bun install --frozen-lockfile && bun run package"
window = "out/app-linux-x64/app"
personas = ["a designer working offline"]
```

Step 1 sends such a target to `window.md` in place of `canon pr local`, and every key above still applies.

## The file it replaced

A project that has not run `canon migrate app-config` holds the same keys at the top of `canon/config/app-drive.toml`, with its targets as `[targets.<name>]`. Read that file only when `app.toml` holds no `[drive]` table, and name the move to the operator once.

- A line commented out is no key, so an `app.toml` whose `[drive]` lines are all commented holds no table
- A table in `app.toml` wins over the old file beside it

## When the table is absent

Ask the operator for `launch`, `data`, and `personas` once, before the copy is built, putting each through the structured question surface with a proposed default read off the project's manifest and requirements record.

- Propose the manifest's own build and preview scripts as `launch`
- Propose the requirements record's named users as `personas`
- Hand the operator the `[drive]` table's text at the close, since the first drive in a project is where the config gets found. The drive never writes it, because the file is tracked.
