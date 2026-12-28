---
name: records-tidy
description: Clears old scratch, design rounds, video versions, and stray folders out of `.canon/` with the operator, saving what a record needs first and removing only what they pick. Run by name alone. Do NOT use for one old scratch folder, see `canon records prune-tmp`.
disable-model-invocation: true
metadata:
  family: upkeep
---

# Records tidy

Walk the operator through clearing `.canon/`. First move the files a record still needs into that record. Then list what can go, say what the backup holds, and remove only the numbers they pick.

Scratch has no backup, and neither do video clips, so a wrong removal there is final. Report each step in plain words, and give a step with nothing to show one line.

## Rules

- Never run `canon records prune-tmp --write` without a path after it, since that deletes every old file no record names. When nothing in scratch was picked, skip the call.
- Write every path in a removal out in full, as the list gave it. Never use a variable, a wildcard, or a command's output there, since one that comes out empty widens the removal.
- Put each path and name in single quotes, so `landing v2` stays one path rather than also removing a folder named `landing`. Write a single quote inside one as `'\''`.
- Offer only what Step 4 names. Groundwork, intake, plans, and tasks never get a number, and neither does any other folder canon writes.
- Never pick for the operator or call a design round old. Filing a project changes its date, and only they know which round won.

Branch on each JSON record's fields rather than on the exit code, since `prune-tmp` exits `2` when it has something to offer.

## Guards

Check these before Step 1, and stop on the first that fires.

- `git rev-parse --path-format=absolute --git-dir` and the same call with `--git-common-dir` print different paths: `❌ Run this from the main checkout. This linked worktree holds no .canon of its own.`
- `canon` is not on the path: `❌ canon is not on PATH, so nothing can be listed.`
- `canon records prune-tmp --json` has no `cited` key, or a folder in `canon records size --json` has no `known` key: `❌ This canon is too old to tidy safely. Run canon upgrade, then try again.`
- Either command refuses: stop with its `message`

Then move to the folder `root` names in the size record, and run every command below from there, since each path starts at the project root.

## Step 1: back up

Run the backup, so the newest copy of everything it carries is saved before anything moves.

```bash
canon records push --json
```

| Record                                          | Say                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| `ok` is true                                    | The backup is current. Name each file under `skipped`, which it left out |
| `reason` is `no-repository` or `no-remote`      | This project has no backup, so nothing removed here can be restored      |
| Any other `reason`, with its `message` in short | The backup did not run, so it may hold only an older copy, or none       |

Carry on after a refusal, since the operator decides knowing it. When the push succeeded, keep the commit `git --git-dir=.canon/.records.git rev-parse HEAD` prints, which Step 8 restores from.

## Step 2: read old scratch

```bash
canon records prune-tmp --json
```

Never pass a path here, since a run given paths returns empty `kept` and `skipped`. `candidates` holds old entries no record names, and `cited` holds the ones a record does, with the records in `citedBy`.

Open every record in `citedBy` and read what it says about the path. The record needs the file when it rests a finding on it, or tells a reader to open or run it. A record that only says where a session worked does not.

## Step 3: save what a record needs

Search every record for the path before moving anything, since two records can name one file:

```bash
grep -rnF 'tmp/<slug>/<file>' .canon canon --include='*.md' --exclude-dir=tmp --exclude-dir=node_modules
```

Then save the file by what it is, and correct the path in every record the search found.

| The file                 | Where it goes                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------- |
| One we made              | The record's own folder, beside its other evidence                                 |
| One for a flat record    | `.canon/evidence/<nn>-<slug>/`, on the next free number, as a plan has no folder   |
| Finished film or footage | `.canon/video/<slug>/`                                                             |
| A download or a clone    | Nowhere. Write its address and its commit or version into the record, for the path |

### Moving safely

A move is safe only when no record is left pointing at nothing.

- Never move onto a path that already exists. Pick another name.
- Read a clone's address with `git -C <clone> remote get-url origin`, and leave out any user name or token in it
- A clone with edits or unpushed commits holds our own work, so save them as a patch in the record's folder too
- A moved file over 25 MB stays out of the backup, so say so
- When you cannot tell whether a record needs a file, leave it where it is and give its entry no number in Step 4

Name each file moved and each record corrected. When anything changed, push as in Step 1 so the backup holds the moved file, then run Step 2's command again, still with no path, and list from that run.

## Step 4: list what can go

Print one numbered list across four groups, the largest first in each. Every line gives its size, its file count, and what the backup holds.

| Group         | Lines                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Old scratch   | Each `candidates` entry, grouped as below, and each `cited` entry whose records you found do not need it |
| Design rounds | Each project `frameboard list --root .canon/board --json` returns                                        |
| Videos        | Each folder in `.canon/video/`, and each entry in its `renders/` as a line of its own                    |
| Stray folders | Each folder in `canon records size --json` where `known` is false                                        |

Old entries under `hooks/`, `pr/`, `runs/`, and `render/` can run to thousands. Give each of those folders one line, such as `.canon/tmp/hooks`, with the count and total size of the `candidates` in it. A `cited` entry inside one still takes a line of its own.

Write a size the way canon does, such as `36B` or `7.0M`. For a folder no record measures, read `du -sh '<path>'` and `find '<path>' -type f | wc -l`. Say in one line when there is no `.canon/board/` or no `frameboard` command, and skip that group.

### What each line says

A line tells the operator what they would lose.

- Scratch reads `no backup` always, by the entry's own path, such as `.canon/tmp/pr/review/4038` for a pull request's files
- A design round gives its name and its newest frame's `modifiedAt`, never the project's own, which filing it moves
- A video folder or render reads `clips not in the backup`, and names a tracked copy in the project when `cmp` finds the same bytes
- A line a record points at names that record

Find those records with `grep -rlF '.canon/<folder>/' .canon canon --include='*.md' --exclude-dir=tmp --exclude-dir=node_modules`, where `<folder>` is such as `board/landing-v2`.

A design round, video, or stray folder a live plan names is in use, a live plan being one in `.canon/plans/` and not its `archive/`. Show it with the plan's name and no number, and give a render inside a video in use none either.

### What the backup holds

For a design round, a video folder, or a stray folder, list the files the backup lacks. `<folder>` starts below `.canon/`, such as `board/landing-v2`:

```bash
git -C .canon --git-dir="$PWD/.canon/.records.git" --work-tree="$PWD/.canon" ls-files -o -- '<folder>'
```

| Reading                                                                          | The line reads           |
| -------------------------------------------------------------------------------- | ------------------------ |
| The last push succeeded, this prints nothing, and `skipped` names nothing inside | `backed up`              |
| The last push succeeded, and this prints files or `skipped` names some           | `not backed up: <files>` |
| The project has no backup                                                        | `no backup`              |
| The last push failed any other way                                               | `backup may be old`      |

A folder with a `.git` inside it reads `not backed up: <that clone>`, since the backup keeps only a pointer to a nested repository.

## Step 5: ask

Print the list, then the question, then end the turn:

```markdown
**Old scratch**

1. `.canon/tmp/old-spike`, 12M, 40 files, no backup
2. `.canon/tmp/hooks`, 7M, 1793 files, no backup

**Stray folders**

3. `.canon/landing-v2`, 24M, 210 files, backed up

In use, so not offered: `landing-v6`, by `feature-landing.md`

Which numbers should go? Say "all" for every numbered line.
```

Go on only for numbers on the list, ranges such as 4-30 included, or a clear "all", which covers numbered lines alone. Remove nothing on a question, a maybe, or a number not on the list. Answer it and ask again.

A command typed with lines of an earlier list and a pick against them answers this step. Run Steps 1 to 4 again first, and remove a picked line only when the new list gives the same path, size, file count, and backup state. Any other line may hold something the operator never saw, so ask about it again.

### Check the picks again

An answer can come hours after the list, so check it against the disk right before removing anything. Run Step 2's command again with no path, and read the size and file count of every picked line the way Step 4 did.

Hold back each line where either one changed, or that is gone, and ask about it with its new numbers. Remove the rest.

## Step 6: remove picked scratch

Skip this step when no picked line is scratch. Otherwise name each picked path in one call, a grouped line by its folder:

```bash
canon records prune-tmp --write --json '.canon/tmp/old-spike' '.canon/tmp/hooks'
```

Take what went from `deleted` alone, since a deleted entry a record names still shows under `cited`. Name each path under `failed`. A `no-unit` refusal deleted nothing, so read the list again and ask again.

## Step 7: remove the rest

Remove each picked line with a command of its own. When a video folder is picked, skip its renders and count its size once, since they go with it.

| Picked         | Command                                                         |
| -------------- | --------------------------------------------------------------- |
| A design round | `frameboard project delete '<name>' --root .canon/board --json` |
| A video folder | `rm -r '.canon/video/<name>'`                                   |
| One render     | `rm -r '<path>'`, as its line gives it                          |
| A stray folder | `rm -r '.canon/<name>'`                                         |

Never pass `-f`, and never remove `.canon/`, `.canon/board/`, or `.canon/video/` itself. A command that fails is reported and not tried another way.

## Step 8: report

Say what went, how much space came back, and what was moved in Step 3. Give a grouped line as its count rather than every path. Name anything that failed.

For each removed folder whose line read `backed up`, give the command that brings it back, with the commit from Step 1:

```bash
git --git-dir=.canon/.records.git --work-tree=.canon checkout <commit> -- '<folder>'
```

Say that anything else removed cannot be restored.
