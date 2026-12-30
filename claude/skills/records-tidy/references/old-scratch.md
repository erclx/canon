---
title: Old scratch lines
description: How records-tidy finds unsaved git work in old scratch and folds thousands of entries into a list short enough to read
---

# Old scratch lines

Read at Step 2 of `records-tidy`, when `canon records prune-tmp` lists an old entry. A removed entry has no backup, so a line may fold names away and never what the operator would lose.

## Find unsaved git work

A repository in scratch can hold the only copy of an edit or a commit. Find them all:

```bash
find .canon/tmp -name .git -not -path '*/node_modules/*' -prune
```

Then run these on every repository it prints, and match each to the old entry holding it. Under `pr/review/` and `pr/review-ui/`, match by the pull request number in the name, as Step 2 says, since the entry's path is no real folder.

```bash
git --no-optional-locks -C '<repo>' rev-parse --show-toplevel
git --no-optional-locks -C '<repo>' status --porcelain
git --no-optional-locks -C '<repo>' log --oneline --branches HEAD --not --remotes
git --no-optional-locks -C '<repo>' stash list
```

The entry holds unsaved git work in any of these cases:

- One of the last three prints anything
- A call fails
- The first prints a folder other than the repository, since git then answered for the project around it

## Fold the entries into lines

Each entry takes the first row that fits it. Leave out `.canon/tmp/records-tidy`, since writing the list there makes it recent.

| The entry                                                      | Its line                              |
| -------------------------------------------------------------- | ------------------------------------- |
| Holds unsaved git work                                         | Its own, saying so                    |
| Not record-named, under `hooks/`, `pr/`, `runs/`, or `render/` | One per folder, as `.canon/tmp/hooks` |
| 10M or more, as 10 times 1024 times 1024 `freed`               | Its own                               |
| Smaller, not record-named                                      | One for all, or its own at 5 or fewer |
| Smaller, record-named                                          | One for all, or its own at 5 or fewer |

A line holding several entries gives their count, their `freed` added up as `at least 38M`, and total files. A record-named line says how many records name what it holds, each record counted once.

The sum is a minimum because of shared files. Two entries linking one file each leave it out of `freed`, and removing both gives its space back. The same holds across lines, so call any total over several picks `at least` too.

### The list file

Write every entry that shares a line to a list file, under its line, with its path, `bytes`, `files`, and records. Picking the line means the entries in that file and no others.

- Name the file `.canon/tmp/records-tidy/list-<date>-<time>.md`, new on every run, so another session's list never replaces the one the operator read
- Build it with a command over the JSON record rather than by hand, since one mistyped path names a different entry or none
- Say in the printed list where the file is
