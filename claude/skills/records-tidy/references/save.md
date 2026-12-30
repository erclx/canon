---
title: Save what a record needs
description: How records-tidy keeps the files a record rests on before the scratch holding them is removed, where each kind goes, and when the entry stays
---

# Save what a record needs

Read at Step 6 of `records-tidy`, once the operator has picked and the picks still match the disk. Work through each picked entry a record names, one at a time, and touch no other entry.

Scratch has no backup, so an entry stays whenever this file leaves a doubt. Report it as held back, with the reason.

## Read the records

Gather the records from the entry's `citedBy` in the last run, not from the list, and from this search, which also covers `canon/`:

```bash
grep -rnF 'tmp/<entry>' .canon canon --include='*.md' --exclude-dir=tmp --exclude-dir=node_modules
```

For an entry under `pr/review/` or `pr/review-ui/`, search for its number instead, since the files it covers never sit under its path:

```bash
grep -rnE 'pr/review(-ui)?/[^ ]*<number>' .canon canon --include='*.md' --exclude-dir=tmp --exclude-dir=node_modules
```

Read each one whole. It needs a file when it rests a finding on it, or tells a reader to open or run it. A record that only says where a session worked does not, and that mention stays as written.

A record can name a folder or a pattern such as `shots/failed-*.png`. It then needs every file that matches.

## Where each file goes

Save the file by what it is, and correct the path in every record that names it.

| The file                  | Where it goes                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------- |
| One we made               | The record's own folder, beside its other evidence                                 |
| One for a flat record     | `.canon/evidence/<nn>-<slug>/`, on the next free number, as a plan has no folder   |
| Finished film or footage  | `.canon/video/<slug>/`                                                             |
| A download or a clone     | Nowhere. Write its address and its commit or version into the record, for the path |
| Output a command rebuilds | Nowhere. Write the command and the commit or version into the record, as below     |

Never save into a folder on a picked line, such as a picked video or stray folder, since it is removed later in this run. Use `.canon/evidence/` instead.

## Moving safely

A move is safe only when no record is left pointing at nothing.

- Never move onto a path that already exists. Pick another name.
- Change only the mention of the file being saved. Another scratch path in the same record can be all that holds a different entry.
- Read a clone's address with `git -C '<clone>' remote get-url origin`, and leave out any user name or token in it
- A moved file over 25 MB stays out of the backup, so say so

### Unsaved git work

A clone with edits, new files, unpushed commits, or a stash holds our own work, so save that in the record's folder too. Run each of these with `git -C '<clone>'`:

- Edits: `diff --binary HEAD`, written to a patch
- New files: copy each one `ls-files -o --exclude-standard` prints
- Commits: `bundle create '<file>' --branches HEAD --not --remotes`, with a full path for the file
- Stashes: `stash show -p --binary --include-untracked 'stash@{<n>}'`, one patch each

## Output a command rebuilds

A scaffold, a build, or an installed package tree can go once the record says how to get it back.

- Take the command from the record or the project's own docs, and confirm it still exists, such as by its `--help`. Never run it. With no such command, treat the files as ones we made.
- Write the command beside the path in each record naming the folder, with the commit or version it was built at, or today's where nothing says
- Add that it rebuilds from today's setup and is no exact copy
- Save a log, a screenshot, or a measurement the record relies on as a file, since a new run gives a different one

### Files changed by hand

The command does not bring back a file someone edited or added after it ran. Look for them before the entry goes.

- In a repository, save everything changed since the command's own commit as unsaved git work. The command's edits and ours look alike there, and saving both loses nothing.
- Read what git ignores too, with `git status --porcelain --ignored`, and save anything there that is not installed packages or build output
- With no repository, look for files newer than the rest of the folder and save each one
- When none of these can tell, the entry stays

## Check the save

Before the next entry, confirm each saved file opens at its new path with the size it had. Search again for the old path, and confirm that no record still needs a file there.

A save that failed partway leaves its entry in place. Say which files moved and which records changed, since both stay as they are.
