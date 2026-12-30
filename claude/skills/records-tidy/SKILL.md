---
name: records-tidy
description: Clears old scratch, design rounds, video versions, and stray folders out of `.canon/` with the operator, removing only what they pick and saving what a record needs from it first. Run by name alone. Do NOT use for one old scratch folder, see `canon records prune-tmp`.
disable-model-invocation: true
metadata:
  family: upkeep
---

# Records tidy

Walk the operator through clearing `.canon/`. List what can go, say what the backup holds, and take their pick. Then save what a record still needs from the picked scratch, and remove only the numbers they picked.

Scratch has no backup, and neither do video clips, so a wrong removal there is final. Report each step in plain words, and give a step with nothing to show one line.

## Rules

- Never run `canon records prune-tmp --write` without a path after it, since that deletes every old file no record names. When nothing in scratch was picked, skip the call.
- Write every path in a removal out in full, as the list gave it. Never use a variable, a wildcard, or a command's output there, since one that comes out empty widens the removal.
- Put each path and name in single quotes, so `landing v2` stays one path rather than also removing a folder named `landing`. Write a single quote inside one as `'\''`.
- Offer only what Step 3 names. Groundwork, intake, plans, and tasks never get a number, and neither does any other folder canon writes.
- Never pick for the operator or call a design round old. Filing a project changes its date, and only they know which round won.

Move nothing and rewrite no record before the operator picks. Branch on each JSON record's fields rather than on the exit code, since `prune-tmp` exits `2` when it has something to offer.

## Guards

Check these before Step 1, and stop on the first that fires.

- `git rev-parse --path-format=absolute --git-dir` and the same call with `--git-common-dir` print different paths: `❌ Run this from the main checkout. This linked worktree holds no .canon of its own.`
- `canon` is not on the path: `❌ canon is not on PATH, so nothing can be listed.`
- `canon records prune-tmp --json` has no `cited` key or an entry it lists has no `freed`, or a folder in `canon records size --json` has no `known` key: `❌ This canon is too old to tidy safely. Run canon upgrade, then try again.`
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

Carry on after a refusal, since the operator decides knowing it. When the push succeeded, keep the commit `git --git-dir=.canon/.records.git rev-parse HEAD` prints, which Step 9 restores from.

## Step 2: read old scratch

```bash
canon records prune-tmp --json
```

Never pass a path here, since a run given paths returns empty `kept` and `skipped`. `candidates` holds old entries no record names, and `cited` holds the ones a record does, with the records in `citedBy`.

Open no record here. Step 6 reads the ones behind a pick. The command reads none under `canon/`, so search there too:

```bash
grep -rnF '.canon/tmp/' canon --include='*.md'
```

An entry is record-named when it sits in `cited`, or when a line of that search names its path, one inside it, or a file it covers.

- An entry under `pr/review/` or `pr/review-ui/` is listed by pull request number, and that path is no real folder
- `.canon/tmp/pr/review/4038` covers each file and folder there with 4038 in its name, such as `clone-4038/`, `body-4038-<sha>.md`, or `evidence/4038/`

When the run lists any old entry, read `${CLAUDE_SKILL_DIR}/references/old-scratch.md`. Find unsaved git work the way it says now, and fold the entries into lines with it in Step 3.

## Step 3: list what can go

Print one numbered list across four groups, the largest first in each. Every line gives its size, its file count, and what the backup holds.

| Group         | Lines                                                                                 |
| ------------- | ------------------------------------------------------------------------------------- |
| Old scratch   | Each `candidates` and `cited` entry, folded by `old-scratch.md`                       |
| Design rounds | Each project `frameboard list --root .canon/board --json` returns                     |
| Videos        | Each folder in `.canon/video/`, and each entry in its `renders/` as a line of its own |
| Stray folders | Each folder in `canon records size --json` where `known` is false                     |

Write a size the way canon does, such as `36B` or `7.0M`. For a folder no record measures, read `du -sh '<path>'` and `find '<path>' -type f | wc -l`. Say in one line when there is no `.canon/board/` or no `frameboard` command, and skip that group.

### What each line says

Each tells the operator what they would lose.

- Scratch gives `freed` as its size, being the space its removal gives back, and always reads `no backup`
- A scratch entry on its own line goes by its own path, such as `.canon/tmp/pr/review/4038`
- A design round gives its name and its newest frame's `modifiedAt`, never the project's own, which filing it moves
- A video folder or render reads `clips not in the backup`, and names a tracked copy in the project when `cmp` finds the same bytes
- A design round, video, or stray folder names each record that points at it
- Those three also say what the backup holds, in the words `${CLAUDE_SKILL_DIR}/references/backup-state.md` gives. Read it when the list has one.

Find those records with `grep -rlF '.canon/<folder>/' .canon canon --include='*.md' --exclude-dir=tmp --exclude-dir=node_modules`, where `<folder>` is such as `board/landing-v2`.

A design round, video, or stray folder a live plan names is in use, a live plan being one in `.canon/plans/` and not its `archive/`. Show it with the plan's name and no number, and give a render inside a video in use none either.

## Step 4: ask

Print the list, then the question, then end the turn:

```markdown
**Old scratch**

1. `.canon/tmp/old-spike`, 424M, 30229 files, no backup, named by 2 records
2. 36 smaller entries, at least 38M, 3412 files, no backup, named by 117 records
3. `.canon/tmp/hooks`, 1793 entries, at least 7.0M, 1793 files, no backup

**Stray folders**

4. `.canon/landing-v2`, 24M, 210 files, backed up

Lines 2 and 3 are spelled out in `.canon/tmp/records-tidy/list-<date>-<time>.md`.

In use, so not offered: `landing-v6`, by `feature-landing.md`

Which numbers should go? Say "all" for every numbered line no record names. What a record needs from a pick is saved first.
```

Go on only for numbers on the list, ranges such as 4-30 included, or a clear "all". A line a record names goes only by its number, in any group, so say which lines "all" left. Remove nothing on a question, a maybe, or a number not on the list. Answer it and ask again.

### A pick typed with an earlier list

A command typed with lines of an earlier list and a pick against them answers this step. Run Steps 1 to 3 again first, and remove a picked line only when the new list gives the same path, size, file count, and backup state, and records name it in both or in neither.

A line holding several entries also needs the list file it came with, naming the same entries. Any other line may hold something the operator never saw, so ask about it again.

## Step 5: check the picks

An answer can come hours after the list, so check it against the disk before saving anything, since a save changes sizes. Run all of Step 2 again, and read every picked line the way Step 3 did, each entry on a shared line against the list file.

Hold back each of these, and ask about it again with what changed:

- An entry or folder whose size or file count changed, or that is gone
- An entry picked as one no record names that is record-named now, since passing its path would delete it
- An entry with unsaved git work its line did not mention
- A design round, video, or stray folder a live plan names now, or one picked as a line no record names that a record names now

Hold back only the entry on a line of smaller entries, and the whole line on a folder such as `.canon/tmp/hooks`, since its path takes every old entry inside. Go on with the rest.

## Step 6: save what a record needs

Skip this step when no picked entry is record-named. Otherwise read `${CLAUDE_SKILL_DIR}/references/save.md` and follow it for the picked entries that are, and no others. An entry whose save failed or could not be judged is not removed.

Name each file saved and each record corrected. Push as in Step 1 so the backup holds them, then run all of Step 2 again and check it before removing anything:

- Stop with nothing removed when an entry that is staying has lost its last record since Step 5. A correction dropped a mention it should have kept, so name the entry and the record.
- Hold back an entry picked as one no record names that is record-named now
- Hold back a folder line when an entry in that folder is new, being on no list file and no picked line
- Leave out a picked path that is no longer listed, since one unmatched path refuses the whole call

## Step 7: remove picked scratch

Skip this step when no picked line is scratch. Otherwise name each picked path in one call, a folder line by its folder and a line of smaller entries by each path in its list file that Steps 5 and 6 left in:

```bash
canon records prune-tmp --write --json '.canon/tmp/old-spike' '.canon/tmp/hooks'
```

- A folder path also takes each entry inside it that `cited` does not hold. When one of those is staying, name the folder's other entries one by one, as with unsaved git work the operator left out.
- Take what went from `deleted` alone, since a deleted entry a record names still shows under `cited`. Name each path under `failed`.
- A `no-unit` refusal deleted nothing, so list and ask again

## Step 8: remove the rest

Remove each picked line with a command of its own. When a video folder is picked, skip its renders and count its size once, since they go with it.

| Picked         | Command                                                         |
| -------------- | --------------------------------------------------------------- |
| A design round | `frameboard project delete '<name>' --root .canon/board --json` |
| A video folder | `rm -r '.canon/video/<name>'`                                   |
| One render     | `rm -r '<path>'`, as its line gives it                          |
| A stray folder | `rm -r '.canon/<name>'`                                         |

Never pass `-f`, and never remove `.canon/`, `.canon/board/`, or `.canon/video/` itself. A command that fails is reported and not tried another way.

## Step 9: report

Say what went, how much space came back, and what was saved in Step 6. Add up `freed` for scratch, and call that total `at least`. Give a line of several entries as its count rather than every path. Name anything that failed or was held back, and why. Say so when a saved file has no backup.

For each removed folder whose line read `backed up`, give the command that brings it back, with the commit from Step 1:

```bash
git --git-dir=.canon/.records.git --work-tree=.canon checkout <commit> -- '<folder>'
```

Say that anything else removed cannot be restored.
