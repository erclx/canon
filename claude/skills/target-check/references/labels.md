---
title: Target check labels
description: The two label reads in the Tooling row, what counts as current for each, and where a finding routes
---

# Target check labels

Part of the Tooling domain, read only where the target holds `canon/config/pr-labels.toml`. Two reads cover the map from both sides, and the Tooling row carries both. A map can match GitHub label for label while whole folders earn none, so neither read stands in for the other.

## Labels on the remote

Read `canon labels sync --check --json`. The record's `missing` names each label the map uses and the remote lacks, and `drift` each one whose declared color differs.

- Current: `missing` and `drift` both empty.
- Behind: either one carrying an entry. Name each label. An exit 2 is this answer and not a refusal.
- Unread: a `reason` of `gh-failed`, which a project with no GitHub remote and a machine with no login both print. Report the labels unread with that `message`, never as current.
- Not applicable: a `reason` of `no-map`. Leave labels out of the row.

A missing label routes to `canon labels sync`, which creates it on GitHub, so the operator runs it. A `drift` entry routes to an edit on GitHub or in the map, since no verb recolors a label.

## The map against the files

Read `canon labels audit --all --json`, which reads every file rather than a branch. The record's `uncovered` names each file no row reaches, and `unused` each `prefix` no file starts with, beside the `table` and `row` holding it.

- Current: `uncovered` empty, whatever `unused` holds.
- Behind: `uncovered` carrying an entry. An exit 2 with an entry in either list is an answer and not a refusal.
- Unread: any `reason` but `no-map`. Report the coverage unread with that `message`.
- Unread too: no record at all, which a binary predating `--all` gives. Name the installed version beside it, never as every file covered.
- Not applicable: a `reason` of `no-map`. Leave labels out of the row.

An `unused` prefix never moves the row, since the starter map names files a project may not have yet. List it in the row's evidence and its detail block all the same.

### Reporting a long list

A map nobody kept current can return hundreds of files at once.

- Group `uncovered` by top-level folder with a count for each, and name a file alone only at the root or where its folder holds one
- Go one folder deeper where a single top-level folder holds most of them
- Name every `unused` prefix with its `row`, since that list is as short as the map

### Where a finding routes

Both lists route to a hand edit of `canon/config/pr-labels.toml`, since the project owns the map and no verb writes a row.

- An uncovered folder takes a prefix on the row that owns its subject, or a `[declined]` row with the reason it earns none
- An unused prefix comes out, moves to where its files went, or stays when the starter map wrote it for a file still to come
