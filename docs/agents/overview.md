---
title: Overview
description: What this folder covers, the invocation rules every command inherits, and how canon docs resolves a topic name
---

# Overview

Reference for an agent driving the `canon` CLI, in this repository or in any project that installed it. It covers invocation and output contracts, not domain behavior. Read the project's own `CLAUDE.md` for that.

`canon --help` is the command catalog. `canon <command> --help` lists subcommands, and `canon <command> <subcommand> --help` prints a leaf's flags, exit codes, and examples. `--help --all` prints both. A pipe gets the same text without the frame glyphs.

## Invocation rules

`output-shape.md` holds the stream and exit contract every command follows. Every command has a non-interactive path, and data on stdout pipes clean.

## Reading a page by name

`canon docs list [--json]` lists the consumer docs, plus the per-domain context entries when the install carries `canon/context/`. A registry install carries `docs/` alone. A clone or a linked worktree carries both.

`canon docs <topic>` prints one doc to stdout, and an unknown topic names the available ones on stderr and exits 1. Four spellings are tried in order, each across both roots before the next, with `docs/` ahead of `canon/context/`.

- A sibling file, such as `docs/agents/indexes.md` for `indexes`
- A folder of that name, which prints its generated `index.md`
- A sub-area file one level down, such as `operating-model` reaching `docs/workflow/operating-model.md`
- A folder inside a folder, or a file in one, written `<folder>/<leaf>`, such as `cli/sync`

A bare name carried by two folders of one root resolves to neither and exits 1, and the slash form is how to name a nested entry whose bare name another folder holds. Toolkit-internal topics resolve by name and stay off the list.

## Commands with no page

`canon serve [dir]` binds loopback and prints the link that opens the directory.

- Read `url` off `--json`, since a busy port walks forward to the next free one
- `--entry` escaping the root refuses as `no-entry` before a port is taken
- Any other bind failure refuses as `bind-failed` carrying the error code
- `entryExists` reads true with no `--entry` and no root `index.html`

`canon inventory [subject]` reads `inventory.toml` at the project root and never gates. A missing server and an unmatched query refuse rather than list nothing.

`--frames <file...>` swaps the routes for board frames, each read light and dark with no `inventory.toml`. Name a frame by the address its board serves, since a file opens without the board's own sheets. A name ending in `-<px>` sets the width.

- `color`, `font-size`, `radius`, `shadow`, and `duration` end on a distinct count against `canon/DESIGN.md`
- `color`, `radius`, and `shadow` compare with its stylesheet instead where the record holds no values
- `text-style` lists each size, weight, and underline by role, and ends on `notes` naming near matches
- `undefined` in the record names each custom property nothing defines, which makes the total unreliable

```toml
base-url = "http://localhost:4173"
routes = ["/", "/pricing"]

[subjects.focus]
query = "button, a[href], input"
```

## See also

- `output-shape.md`: the frame, `--json`, color, and exit discipline
- `docs/index.md`: the full docs directory
