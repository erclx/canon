---
title: Records
description: Backing the record folders to a private remote, restoring them on a new machine, reading folder size, and pruning stale scratch
kind: reference
---

# Records

`canon records` backs the record folders under `.canon/` to a private remote and reports on them. `canon hooks post-merge` runs `push` after every merge, and the canon plugin's `records-push` check runs it when a Claude Code session ends.

```bash
canon records push
canon records pull
canon records size --json
canon records prune-tmp --older-than 30
```

Run `canon records <verb> --help` for every flag.

## Output

Set the history up once per machine, pointed at a private repository that is not a remote of the project.

```bash
git --git-dir=.canon/.records.git init
git --git-dir=.canon/.records.git remote add origin <private-repo-url>
printf '.canon/\n' >> .gitignore
```

- `push` commits every top-level folder under `.canon/` except `tmp`, `ordinal-locks`, and `.records.git`, then pushes. New folders list under `added`.
- `push` backs up a video workspace under `video/` without its media, being `scratch/`, `renders/`, `snapshots/`, `node_modules/`, any video file, and each image under `takes/`, whose JSON it keeps.
- `pull` restores the folders on a new machine after the setup above. It refuses rather than overwrite records the history lacks.
- `size` reports one row per folder, heaviest first, with file count, bytes, and growth over 7 and 30 days. After a `pull` every file reads as new.
- `prune-tmp` lists scratch untouched for 14 days and deletes it only with `--write`

In the `size --json` record, `known` is false on a folder canon does not write, such as an old design round left there by hand.

`push` never carries the two kinds of file below.

- A file `canon secrets scan` would report refuses the whole push, under `blocked`. Remove the credential, then push again.
- A file over 25 MB stays behind while the rest is pushed, under `skipped` with its `path` and `bytes`. Move it out of the record folders or shrink it. A tracked one keeps its last pushed version.

A `push` refusal taken once the records history exists carries `refusedSince`, the time of the first refusal since a push last landed, and `overdue`, true once that is three days old. A push that lands clears both, and a `busy` refusal carries neither.

`prune-tmp` ages an entry by its newest file. It groups the files in `pr/review/` and `pr/review-ui/` by pull request, and never offers `tmp/handoff/` or `tmp/pr/poll/`.

- A clone's `.git/` counts toward its size and not its age, since a background fetch rewrites it
- An old entry a markdown record names is listed under `cited`, with the records in `citedBy`, and a bare `--write` keeps it
- A path with a `<slug>` placeholder holds nothing, and a wildcard in a file name holds the folder around it
- Paths narrow the run, and a write deletes a named entry even when a record names it. A folder such as `.canon/tmp/hooks` takes every old entry in it that no record names.
- `canon hooks post-merge` prints one line when old entries reach 1 GB, `cited` ones included, and deletes nothing

Each entry carries two sizes:

- `bytes` is the size of its files, and `freed` is what removing it gives back. The table shows them as `size` and `frees`.
- A file linked from outside the entry adds nothing to `freed`, so removing two entries that share one frees more than their sum
- On macOS a cloned file shares its space with no link to count, so `freed` can read as high as `bytes`

Type `/canon:records-tidy` in Claude Code to clear old scratch, design rounds, videos, and stray folders together. It lists what can go and waits for your numbers. A file a record needs from a pick is saved with that record first, then only what you picked is removed.

Every verb exits `0` when done and `1` when refused. `prune-tmp` exits `2` when `candidates` holds an entry and `--write` was not passed, so a run finding only `cited` entries exits `0`.

## Refusals

Branch on `reason` in the `--json` record, not the exit code.

| Reason              | Meaning                                                                        |
| ------------------- | ------------------------------------------------------------------------------ |
| `no-folder`         | The project holds neither record root, from `size` or `prune-tmp`              |
| `no-unit`           | A path passed to `prune-tmp` matches or holds no old entry, so nothing went    |
| `split-roots`       | Record folders sit under both roots. Finish the move or put them back together |
| `no-repository`     | No `.canon/.records.git`. Run the setup above                                  |
| `no-remote`         | The records history has no `origin`                                            |
| `remote-unreadable` | The project's own remotes could not be read                                    |
| `remote-shared`     | The records origin is also a remote of the project. Use a private repository   |
| `no-remote-records` | `pull` found no branch on the records origin                                   |
| `local-changes`     | `pull` found records the history lacks. Run `push` first, or move them aside   |
| `local-ahead`       | `pull` found local commits that never reached the origin. Run `push` first     |
| `unsafe-payload`    | `push` found a file carrying a credential                                      |
| `git-failed`        | A git call failed, with its stderr in the message                              |
| `busy`              | `push` waited 10 seconds on another push's lock. Run it again                  |

## See also

- `canon records ordinal <kind> <slug> --claim`: reserve the next intake or groundwork ordinal
- `canon records validate <kind> [record] --help`: where a record disagrees with its standard, plus a `structure` report and a plan's `evidence`, `coverage`, and `unread` reports, none setting the exit
- `canon records validate sessions [stem]`: each session map's words against its cap, under a `length` report that never sets the exit
- `canon records validate preferences`: the words in `.canon/dispatch/preferences.md` against its cap, in the same `length` report, or `no-record` when the project keeps no such file
- `canon records stale --help`: when the requirements and design records were last reviewed
