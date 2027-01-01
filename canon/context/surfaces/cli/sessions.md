---
title: CLI sessions
description: '`src/pr/`, `src/listeners/`, and `src/sessions/`, being the `canon pr` readers and writers, the port listener reads, and the live-session roster with the branch claim'
---

# CLI sessions

## Overview

Owns `canon pr`, the port listener reads, and the live-session roster with the branch claim. The layers they stand on are in `canon/context/surfaces/cli/overview.md`.

## Layout

### `src/pr/`

Holds the readers and writers behind `canon pr`, over REST wherever GitHub offers it. `merge.ts` pins its squash to the head it read, composes a bot pull request from its own body, ends on the branch's co-author lines, and reads `board` through `src/tasks/settle.ts` after the pull. `body.ts` carries the parts other verbs own into a sent body.

- `rest.ts` is the one boundary where REST payloads take the folder's field names
- `head.ts` and `checks.ts` key on the remote tip. `checks-wait.ts` ends on two agreeing reads, since GitHub lists a job late, and `prior-logs.ts` reads earlier logs to pass jobs without Playwright
- `evidence.ts`, `tick.ts`, `bijection.ts`, and `links.ts` own the marked comment, ticks, key-changes check, and its links. `frames.ts` files frames, captures, and reels on `canon/frames` until a prune
- `preview.ts` and `local.ts` find the two addresses, and `drive-copy.ts` owns the throwaway checkout three verbs run a head in
- `lift.ts` readies a pull request only when every gate passes, or returns a ready one to draft. `carry.ts` holds the push, rebase, and merge carries, which the tick shares with the UI gate

### `src/pr/drive-copy.ts`

Holds the detached checkout of a head in the temp folder, which three verbs share so a push or a builder's uncommitted file never reaches a run.

- `drive-copy.ts` adds a UI pass's copy and server, per app `preview-target.ts` picks. The server writes to `server.log` rather than a pipe, which closes when the verb exits and takes the server down
- `prove.ts` runs a project's proof command there and removes the checkout on every path out
- `review-copy.ts` leaves the checkout for a code reviewer, with the head's commands in a `node_modules/.bin` above it
- That folder is needed because lint-staged searches `node_modules/.bin` upward, then the folder Node runs from, then `PATH`. An installed `canon` beside Node wins over a `PATH` entry.

### `src/pr/wave/`

Holds the loop behind `pr merge --when-ready` and the release after it, both over injected reads. `src/commands/pr/merge-wave.ts` wires them, and `src/version/installs.ts` upgrades each `canon` on `PATH`.

- Each lift read and merge is a fresh `canon` process, since a wave can change the merge code the loop started with
- A Dependabot row merges on its standing, checks, and owed full run until `hasOutsideCommit` in `src/pr/merge.ts` finds another author. Merge commits do not count, and an unread list holds the row.
- `src/pr/hold.ts` owns the label behind `canon pr hold`. `merge.ts` reads it first and again just before the write, since the check and base reads between take seconds
- A run opens by clearing rows a stopped run left, through `finishStoppedArchives` in `src/tasks/archive.ts`, since a stop can fall between a task's move and its row's removal
- `src/commands/pr/main-code.ts` hands every merge in this checkout to the main worktree's `src/cli.ts`, so a branch's merge code runs only once it lands

### `src/pr/evidence.ts`

Holds the Evidence comment, one of three parts of a pull request page that each have one owner, so no two commands write the same fact.

- `canon pr evidence` renders the Evidence comment, with a before and after table per changed screen. It alone records the reel with its head and width, which the lift reads
- `canon pr body --reel` plays that reel in the description, in a marked block first under `## Outcome` that no other write changes
- `--post` writes both comments, as `evidence-post.ts` decides, and without it the command writes neither
- The links go in the Preview comment, `preview-comment.ts` reads them back, and `canon pr local --remove` deletes it on the close

### `src/pr/threads.ts`

Holds the split behind `canon pr post`, `thread --threads`, and `resolve`. Only a thread's state and its resolve go over GraphQL, beside the draft flips, since REST carries neither.

- `post.ts` scans a comment or review, splits it, adds the links `post-links.ts` finds, and sends each write once. The one resend follows a 422 on a line, and a refused reply goes back into the comment.
- The module decides what leaves a `## Review` for a thread, and which reply a `## Review response` line becomes
- A reply matches on severity and any original line, since GitHub nulls the current one after a push. Two matches, or a finding the review still lists, keep it in the comment.
- `post.ts` refuses a close over a standing one and an edit that swaps a heading. A close turns its kind's earlier boxes blue only once it is up, so a failure there never costs it.
- A reply a response sent ends on a hidden marker, since the reviewer and the worker post from one account and a later edit has to find its own

### `src/listeners/`

Holds the port listener reads and their `stop.ts`, shared by `pr local`, `worktrees reclaim`, and `sessions reap`.

- `machine.ts` reads through `/proc` first and lsof second, and reports no reader at all rather than an empty list on a machine with neither
- `parse.ts` turns each tool's output into pid and port pairs. `belongs.ts` is the nesting test that keeps a listener in the main checkout or a sibling worktree out of a worktree's set

### `src/sessions/`

Holds the live-session roster and the branch claim, split by what a stub has to replace. `transfer/` moves a session between machines and treats a transcript as opaque bytes. `reap.ts` judges each stop by a fresh roster read, and reads a pull request as landed from the local trunk alone, so a clone behind the remote keeps skipping a busy reviewer.

- `registry.ts` reads one JSON file per session under `claudeConfigDir()`. No published contract describes it, so an absent registry refuses rather than reporting an empty roster
- `live.ts` matches a record to its stamped start time, and marks it unverified where it can only probe a signal or, across pid namespaces, a socket file. `liveness()` stays synchronous for the gate
- `resolve.ts` joins a session to its branch, scoping `--branch` to the shared directory, and confirms a row `via: 'listener'` when its socket accepts, since macOS has no process filesystem
- `claim.ts` composes `claimed` from the roster, worktrees, and `branchRefs()`, which misses a branch pushed since the last fetch. Two readable flags stay apart so a failed read never reads unclaimed

### `src/sessions/tail.ts`

Holds the shared log reads the other log readers stand on. No contract describes a log entry, so each reader answers with doubt on a shape it does not know rather than skipping it.

- `tail.ts` reads a transcript's last 1 MiB per roster row, where `stop.ts` answers `unknown` and `context.ts` answers `null`
- `said.ts` streams one whole log for the operator's words, and answers `unread`
- `lines.ts` streams the lines holding a needle, for the plan guard and the `unread` report on plans, whose writer is the session the guard logged, or else the caller if it typed two fifths of the plan
- `find.ts` matches a name against this repository's logs alone, and `conversation.ts` streams one whole log for its turns, answering `unread`

### `src/sessions/reopen.ts`

Holds the decision behind `canon sessions reopen`, pure over the session found, its log, and the saved list. `launchReopen` then runs `claude` through `client.ts`, which `reap.ts` shares.

- A session `claude agents --all` lists was stopped, and resumes with no option, since Claude Code answers any option with a copy under a new id and exits 0
- One off that list was removed and lost its settings and name, so both are passed again, from its last reply and its last title
- `printedId` in `client.ts` reads the `backgrounded` line alone, since an error or the note on a copy names a session the launch never started
- The launch is judged by that id alone, and a copy is closed by the id just printed, so a change in how Claude Code resumes shows as a failure

## Gotchas

- `pr merge` reads stale from the fork point through the lift's `readBaseReading`, never from the last CI run, so a branch sharing a file with a merged sibling updates first even when both edits pass
- The `full-run` gate reads one workflow run, never check names, which differ between a pull request's run and a hand-started one. `src/pr/full-run.ts` takes its table from the base branch
- A plain `gh api` GET through `gh()` reads conditionally against the store under `~/.cache/canon/gh-etags/`. A fake gh prints no headers, so tests set `CANON_GH_ETAGS=off`
- The reviews, comments, files, and open listings walk `?per_page=100&page=<k>` without `--paginate`, so each page keeps its own etag, read in process by `pr poll`
- Linux recomputes `btime` from the current clock, so a clock step forward carries it past running sessions. `boot.ts` bounds it by the `/proc` and `/sys` mount times
