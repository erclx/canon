---
title: Config
description: Every file a project writes under canon/config/, the keys of each but app.toml, the starters init seeds, and what the Config gate stage fails and warns on
---

# Config

A project configures canon through files under `canon/config/`. On a fresh project `canon init` seeds a commented starter for `app.toml` and `context.toml` beside the label map, and an unedited starter reads exactly as no file does. Uncomment a table header and the keys under it to turn a setting on.

| File             | Holds                                                   | Seeded              |
| ---------------- | ------------------------------------------------------- | ------------------- |
| `app.toml`       | How canon drives, previews, captures, and films the app | Commented starter   |
| `context.toml`   | What `canon context audit` covers and gates             | Commented starter   |
| `pr-labels.toml` | The labels `git-pr` adds to a pull request              | Starter rows        |
| `markdown.toml`  | The markdown paths whose density findings fail the gate | Written by its verb |
| `config.json`    | The installed version and stacks                        | Written by canon    |
| `baseline.json`  | The audit baseline                                      | Written by canon    |

Never edit the last two by hand. Every key is optional unless its row says otherwise. `canon docs app-config` lists the `app.toml` keys, `canon docs preview-config` its `[preview]` keys, and this page lists the rest.

## What the gate checks

The shared `Config` stage of `canon gate run` reads every file in the folder against the keys on this page and the two `app.toml` pages. It judges names and types, and each reader keeps its own deeper checks.

- A file that is not valid TOML, a key canon does not read, and a value of the wrong type fail the stage, naming the file and the dotted key
- A key written above every table header lands at the top level, so the stage names the table it belongs under
- A file canon does not read warns, and so does one a migration folded into another, naming the verb that moves it

The files `canon migrate app-config` folds into `app.toml` are `app-drive.toml`, `preview.json`, `local.toml`, `painted.json`, and `device-classes.toml`. A reader still takes each one until `app.toml` holds its table.

## context.toml

Read by `canon context audit` and the `Context citations` gate stage. `canon docs context-audit` covers what each check does with these keys.

| Key           | Type        | Default          | Holds                                                                 |
| ------------- | ----------- | ---------------- | --------------------------------------------------------------------- |
| `roots`       | string list | `src` if present | Code folders or globs the context entries must cover, `[]` to opt out |
| `gated`       | string list | canon's own      | Path prefixes whose entries fail the gate on a shape break            |
| `gate-length` | boolean     | `false`          | Fail an entry past the line checkpoint                                |

## pr-labels.toml

Read by `git-pr` and the `canon labels` verbs. Each `[domains]` key is a label, and each `[declined]` key is the reason its paths earn none. Matching is prefix-anchored.

A domain row takes one of two forms. The list form names its path prefixes, and the table form adds the `color` that `canon labels sync` creates the label with, as six hex digits.

```toml
[domains]
"area: docs" = ["docs/", "README.md"]
"area: app" = { paths = ["src/"], color = "1f6feb" }

[declined]
release-managed = ["CHANGELOG.md"]

[size]
small = 100
medium = 500

[risk]
high = [".github/"]
```

The `[size]` and `[risk]` tables each turn on one graded label, and the starter file declares both. Delete a table to turn its label off. Run `canon labels sync` after adding either, which creates its three labels. A malformed table refuses the whole map.

### [size]

One of `size: S`, `size: M`, and `size: L`, from the lines added and removed. A bare `[size]` header takes both defaults.

| Key      | Type    | Default | Holds                                         |
| -------- | ------- | ------- | --------------------------------------------- |
| `small`  | integer | `100`   | The most lines `size: S` holds                |
| `medium` | integer | `500`   | The most lines `size: M` holds, and L is more |

What counts as a changed line:

- Tests, fixtures, and every path under a `[declined]` prefix are left out, and a change made of tests alone counts its test lines
- A generated file or a lockfile counts until a `[declined]` row names it
- Each run of `canon labels apply` replaces the size label, one set by hand included

### [risk]

One of `risk: low`, `risk: medium`, and `risk: high`, saying how much care a reviewer brings. Nothing gates on it.

| Key    | Type        | Default | Holds                                              |
| ------ | ----------- | ------- | -------------------------------------------------- |
| `high` | string list | none    | Path prefixes that make any change under them high |

A mistake that can lose data or leak a secret is high whatever the kind of change. Otherwise the kinds each line names decide, the highest one winning, and the consequence settles a change none of them names:

- **Low:** text, dependencies, config, or a small bug fix, or a mistake that is easy to see and to undo
- **Medium:** new logic, a new endpoint, or a UI flow, or a mistake that changes behavior people rely on
- **High:** a database migration, security, auth, infrastructure, or a payment flow, or a mistake that can lose data or leak a secret

The plan proposes the level and the builder confirms it with `canon labels apply <number> --risk <level>`. A reviewer lifts it with `canon labels raise <number> <level>`. No run lowers a level the pull request already carries, so remove the label by hand to lower one.

## markdown.toml

Read by `canon markdown audit`, and written by `canon markdown gated add`, which adds a path only when every file under it passes. The file holds one `[markdown]` table.

| Key     | Type        | Holds                                                              |
| ------- | ----------- | ------------------------------------------------------------------ |
| `gated` | string list | Paths whose density findings fail the gate, a folder ending in `/` |
