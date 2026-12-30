---
name: target-update
description: Catches a target project up to the toolkit after a release, upgrading the binary and plugin, then migrating and syncing on the operator's word. Use when asked to "update this project to the latest canon" or "run the pending migrations". Do NOT use without the toolkit, which is `target-setup`.
metadata:
  family: upkeep
---

# Target update

Takes a target from behind the toolkit to current. Every fact comes from a `canon` verb, and this body holds the order and the judgment calls the verbs leave open. It names no migration, rule, or stack, so a later release reaches it with no edit here.

Read `canon docs migrate` for what each migrate verb moves and refuses, and `canon docs sync` for the drift causes. This body cites them rather than restating them.

## Guards

Stop with the line beside each state.

| State                                       | Stop                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `canon` absent from the path                | `❌ canon is not on PATH, so nothing can be read.`                                                |
| No `.claude/` directory at the working root | `❌ No .claude/ here, so the toolkit is not installed. Run /canon:target-setup instead.`          |
| A `claude/skills/` folder, no leading dot   | `❌ This is the toolkit itself rather than a target. Run this from the target's own session.`     |
| A dirty working tree                        | `❌ Uncommitted changes here. Commit or stash them first, since canon sync refuses a dirty tree.` |

Then hold two rules for every verb this body runs.

- Run it from the target root with no prefix, since a call with no terminal on stdin already runs headless
- Branch on its record's fields rather than its exit, which a shell function wrapping `canon` can flatten

## Step 1: bring the binary and plugin forward

Read `skew` off `canon sync --check . --json`. When `installed` trails `latest`, run `canon upgrade --json`, then `canon claude plugin-update --json` whatever the skew reads.

Both write to the machine rather than the target, and the preview needs the verbs and the changelog a newer binary carries, so they run before it. The permission dialog gates each. Report a refusal from either and continue on the installed binary, saying the preview reads against it.

## Step 2: read the pending work

Run these in parallel from the target root:

```bash
canon changelog --json
canon migrate status --json
canon sync --check . --json
canon labels sync --check --json
```

Skip the label check where the target holds no `canon/config/pr-labels.toml`.

Then take `<stack>` from the first name in the report's `tooling.chain` and run `canon tooling diff <stack> . --json`. Never run it bare, since the stack prompt refuses a headless caller. Report tooling unmeasured when `tooling.measured` is false or `chain` names nothing.

### When a read refuses

A refusal is a fact for the preview, never a gap to fill by reading files.

- `changelog` refusing `no-stamp` or `unknown-version`: say the summary is unread and why. Offer `--since <version>` when the operator names one, and never guess a start.
- `migrate status` carrying no such subcommand: the binary predates it. Stop, since pending migrations cannot be listed without detecting them here, which this skill never does.
- A missing report key is an older binary rather than an empty answer. Name the installed version beside it.

## Step 3: preview and wait

Write the preview from those records alone, then stop and wait for the operator. Nothing in the target is written before the go-ahead.

```markdown
Target update: `<path>`, canon `<installed>` to `<running>`.

**What changed since `<since>`:** <three to six bullets from the changelog entries, each naming what this project will notice, never the version>

**Migrations, in run order:** <each pending or refused entry from migrate status, with its verb>

**Retired calls:** <each `retiredCallers` entry from migrate status, with its file, line, the release that retired the verb, and where the work went, or omitted when the list is empty>

**Drift:** <each non-empty cause from sync --check, with its count and paths>

**Tooling holds:** <each tooling config the write would hold, being a drifted entry whose `cause` is `edited` or `unattributed`, then each `dispositions` entry, declined ones by path and customized ones marked when `moved` is true, or omitted when none>

**Where it lands:** <the linked worktree this run is already in, or the worktree `.claude/worktrees/<name>/` and the sync branch it will enter, or that branch created in place when the operator declines a worktree>

**Calls for you:** <each judgment call below this run meets, with the default this skill takes, then these three when they hold anything>

- Leftover permissions, kept by default: <each `permissions.leftovers` with its `removal`, then each `userSettings.leftovers` with its `command`>
- Outdated starter files, kept by default: <each tooling seed whose `cause` is `stale`>
- Label drift, left alone by default: <each `missing` label with `canon labels sync`, then each `drift` label with an edit on GitHub or in the map>

**Commands, in order:** <the exact commands Steps 4 to 6 will run>
```

### Reading the preview

Leave the last three calls to the operator. Read domains 4 and 6 of `${CLAUDE_SKILL_DIR}/../target-check/references/domains.md` for each state and how the operator takes it.

- A retired call is no migration, so no step here fixes it. Name it in the preview and leave the edit to the operator, who owns the script.
- Summarize the changelog for this project, not for the toolkit. Drop an entry that touches nothing the target holds, and lead with anything a migration or a sync will change.

### Nothing pending

When the changelog range is empty, `migrate status` lists nothing pending or refused and no `retiredCallers`, and the drift lines hold nothing a step here would take, write nothing. Invoke `canon:target-check` and report its table.

- List whichever of the last three calls hold anything under the table, in the preview's wording, since no preview ran to show them
- Report the target current only when the check reads no domain behind, which a missing or recolored label or a file no label row reaches does

### Take a branch after the go-ahead

The migrations, the sync, and the commits write the project, so they land on their own branch rather than on the one the shared checkout holds, where every other session in it would follow. Step 1 stays where it ran, since it writes the machine rather than the project.

Compare `git rev-parse --git-dir` with `git rev-parse --git-common-dir`, then take the first row that fits:

| State                                      | This skill                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Different, so already in a linked worktree | Uses it and enters nothing, since a second worktree would nest inside the first                |
| Equal, and the operator took the worktree  | Invokes `canon:session-worktree` with `<sync-branch>`, then runs Steps 4 to 6 from inside it   |
| Equal, declined, on `main` or `master`     | Invokes `canon:git-branch` for `<sync-branch>`, then runs Steps 4 to 6 in place                |
| Equal, declined, on any other branch       | Stops and says so, since `canon:git-branch` would rename that branch under every session on it |

Five points govern the choice:

- Resolve `<sync-branch>` before the preview, from `## Toolkit sync branches` in `${CLAUDE_SKILL_DIR}/../git-branch/references/branch.md`, and use the name the preview showed
- Offer the worktree as the default in the preview's `Where it lands` line, and take a decline from the operator's reply to it
- Report it rather than proceeding silently when `canon:session-worktree` does not resolve, as in a project that installed governance without the plugin, then fall back to `canon:git-branch`
- Stop when neither skill resolves, saying the run would otherwise write onto the shared checkout's branch
- Run the Guards' dirty-tree test again from the new tree. A fresh worktree starts clean, so a refusal there is a real one.

## Step 4: migrate

Run each pending migration in the order `migrate status` gave, one at a time, as the entry's `verb` with `--write --json` appended. The verb carries the flags its dry run used, so a bare `canon migrate <name>` would apply a plan the preview never showed.

- Run `canon migrate status --json` again after each write, since an applied move can turn a clean entry pending
- Stop and ask on a `refused` entry, quoting its reason and the remedy it names. Run the remedy only on the operator's word, since a refusal guards a destination the project may own.
- Stage each write with `git add -A`, since no migrate verb stages and the tree was clean before it, then commit through `canon:git-commit`, one commit per migration
- Skip the commit when the write changed no tracked file, as `record-tree` does by touching only gitignored records

### Markers

A planned rewrite can reach a line that names an old spelling on purpose, such as a dated note or a quoted history. Propose a marker for each such line in the preview, and add it before the write. `canon docs migrate` names the marker for each spelling.

### The record-tree backup

The record tree is untracked, so a `record-tree` rewrite has no undo. Run `canon records push --json` before its write. When that reports no backup repository, copy `.canon/` to a dated folder outside the project and name the path in the report. On `busy`, another push holds the lock, so run it once more and take the copy if it refuses again.

Take the copy too when the record's `skipped` list is not empty, since the push left those files out.

## Step 5: sync

Run `canon sync .`, then `canon tooling sync <stack> . --write` when the tooling diff named files to change. The write holds every config the preview listed under tooling holds.

- Add `--replace <path>` only for a held path the operator named in the reply, never for the whole list the write prints
- Offer `canon tooling customize <path>` for a held path the operator wants kept, and `canon tooling lift <path>` for a moved customized one they want to take
- Leave a declined path alone, since no write reaches it

Treat each governance drift cause the way the preview stated:

| Cause                       | This skill                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `stale`, `retired`, renamed | Takes the sync's write                                                                           |
| `customized`                | Keeps the project's file. Shows `git diff -- <rel>` as the toolkit's change, then `git restore`s |
| `stranded`                  | Names where the file sits and where the toolkit now installs, and moves it only on the word      |
| `seeds` drifted             | Merges by hand against `canon claude seeds list --json`, keeping the project's edits             |
| `seeds` stale or missing    | Takes the toolkit's copy whole                                                                   |
| `hooks.writes`              | Takes the sync's delete, and the plugin runs the check. `canon claude decline <check>` stops it  |
| `hooks.held`                | Runs the fix `hooks.pluginGap` names, or keeps an edit with `canon claude customize <check>`     |
| `newRules`                  | Lists them, and installs only the ones the operator picks, with `canon gov install --add`        |

Read a `customized` rule back after the sync, which replaces it. When a `renamed` entry's notice names it, merge per `${CLAUDE_SKILL_DIR}/references/rename-merge.md` instead. Report each kept file with the toolkit's change in a line.

### What the toolkit dropped

Read `reverse.unclaimed` by attribution. Delete a `dropped` folder, read an `unattributed` one and ask before deleting it, and leave a `project` one alone.

Read the report's top-level `superseded` and `unmigrated` lists apart from it. Each names a move only the operator can make, being a file a newer seed replaced or a domain still at the root layout, so name each and move nothing.

## Step 6: regenerate and verify

Run `canon indexes regen`, then the project's own check script when it carries one. Invoke `canon:target-check` last.

Stage the sync, the merges, and the regenerated indexes with `git add -A`, since `canon sync` leaves its writes unstaged, then commit through `canon:git-stage`. Name what changed in the project in each subject, such as the rules refreshed or the seeds merged, and never the toolkit version.

## Output

```markdown
Target update: `<path>`, now on canon `<version>`.

<the target-check table>

**Kept for you:** <each customized or drifted file left as the project wrote it, with the toolkit change it skipped>

**Remaining:** <each refusal, stranded file, or unread domain, with the command or decision it waits on>
```

Omit a section that holds nothing. End on the commits and the check, and leave the pull request to `canon:git-ship`.
