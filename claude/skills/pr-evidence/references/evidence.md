---
title: Rendered-surface evidence
description: How pr-evidence finds the UI checklist and the local server, films a reel of the checklist's interactions, posts the preview links and the evidence comparison or the checklist alone as the fallback for a git refusal, plays the reel in the description, and adds the hosted address
---

# Rendered-surface evidence

The procedure of `pr-evidence`, run in order against one pull request number. It runs on every pull request with no test on the diff ahead of it, since `no-evidence` is the silent branch for one that changes no rendered surface.

## Contents

- [Find the UI checklist](#find-the-ui-checklist)
- [Find the local server](#find-the-local-server)
- [Film the reel](#film-the-reel)
- [Post the evidence comparison](#post-the-evidence-comparison)
- [Play the reel in the description](#play-the-reel-in-the-description)
- [Post the UI checklist alone](#post-the-ui-checklist-alone)
- [Post the preview address](#post-the-preview-address)

## Find the UI checklist

`ui-checklist` writes a visual checklist to `.canon/tmp/handoff/ui-checklist/<slug>.md` at the main worktree root when a change needs visual verification, with `<slug>` derived per `${CLAUDE_SKILL_DIR}/../git-branch/references/slug.md`. This skill is the file's sole consumer.

- Resolve the main root the way `session-worktree` does, per `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md`, falling back to `pwd`
- A missing file means no checklist was produced, and the two steps below each skip their checklist half
- Scan an existing file against `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md` before either step posts it, the same as the body
- The evidence step decides where it lands, since a checklist reads next to its screenshots and posting it alone is the fallback for a refused render

## Find the local server

A reviewer on the operator's machine can open the branch's running dev server, which screenshots and a checklist cannot stand in for. Ask the verb before the evidence step, so the first run already posts the link:

```bash
canon pr local --json
```

The verb reports the lowest port serving an HTML page whose process runs inside this worktree, never one in another worktree or the main checkout, which shows a different branch. `canon pr local --help` states the contract. Read `reason` on the record rather than the exit code.

- `ok`: hold the record's `url` for the evidence step below.
- `no-server`, `no-listener-reader`, `unhealthy`, or `invalid-config`: hold the reason and the record's `message` for the closing report and for the evidence step's `--local-skip`, and pass no link.
- `unhealthy` means a page answered but a health path the `[health]` table declares failed. `invalid-config` means that table cannot be read, so nothing was checked.
- Never start a server here, since the ship chain cannot own one. A worker starts one under `role-worker`.
- Anything else, including no record or an older binary's unknown-subcommand error: move on silently, as a skip rather than a stop.

### Where the link lands

Pass `--local` to the evidence step only on an `ok`. The binary answering `ok` is the one carrying the flag, so a binary lacking the verb never meets a flag it would reject.

- The link goes in the Preview comment, a table of the hosted and local addresses, and never in the evidence comment
- With a checklist, a diff carrying no evidence image still renders `ok`, so the link posts beside it
- A link with neither an evidence image nor a checklist still reports `no-evidence`, so a branch changing no rendered surface gets no comment holding a link alone
- A seeded workflow deletes the Preview comment once the pull request closes, so neither link outlives its branch

## Film the reel

A screenshot cannot show an interaction move, so a pull request whose checklist asks a reviewer to click, fill, or scroll gets one short looping reel of it in the evidence comment. This skill never starts a server, so on any local reading but `ok`, a missing one included, `reel.md` turns a trailing reel into a skip.

Read what the comment already carries first, since a later head reaches this step with the handoff file deleted:

```bash
canon pr evidence <number> --check --json
```

- Take the checklist from the handoff file when one exists, and from the record's `checklist` field otherwise
- Skip filming a width whose entry in the record's `reels` has a `head` that is a prefix of the `tip` that `canon pr head <number> --json` reports, since that reel already shows this head
- With no checklist from either source, skip silently, since nothing names an interaction to film

Read `${CLAUDE_SKILL_DIR}/references/reel.md` and run it with the number, the local `url` or reason, the local record's `targets` when it carries any, the checklist, and the check record. It films one reel per width, checks each beat's closing still, pushes each reel to `canon/frames`, and hands back a `link` or a skip reason per width.

It reads the filming rules in `ui-film`. Report it rather than proceeding silently when the `ui-film` skill does not resolve, and post the evidence without a reel.

- Hold each width's `link` for the evidence step, which links each under its own width
- Pass a film the pull request commits as its change, such as a dark and light pair, as `--reel` with its raw URL at the head, one flag per file and all of them on every render
- Hold a skip's reason and message for the closing report and for the evidence step's `--reel-skip`, which a silent skip never passes
- A skip never stops the chain, and a reel already on the comment, passed again or not, carries forward under the older head it names
- On a drivable checklist, a missing reel or a skip the lift does not settle holds the merge until a reel lands at the head or a review waives it

## Post the evidence comparison

Run the verb once against the pull request number. Pass `--checklist` when the checklist step found a file, `--local` when the local step returned `ok`, and `--reel` once per link the reel step returned, and leave each flag off otherwise:

```bash
canon pr evidence <number> --checklist <main-root>/.canon/tmp/handoff/ui-checklist/<slug>.md --local <url> --reel <link> --post --json
```

The command scans the text, then settles the Preview comment and the evidence comment under the ids it reads from the pull request.

Pass `--local-skip '<reason>: <message>'` in place of `--local` when the local step held a refusal, and `--reel-skip '<reason>: <message>'` per reel skip, prefixed `<width>=` for one width. Each puts the line the closing report prints onto the comment, so a reader of the pull request sees why the link or the reel is missing.

- Pass the same text the closing report carries, so the comment and the report agree
- Pass one `--reel-covers '<coverage>'` per `--reel`, since the verb reads the Nth covers as describing the Nth reel
- A later run that posts the link or films the reel drops the line, and one passing neither flag carries it forward

One call answers both questions because a checklist decides `no-evidence`. A diff carrying a checklist and no evidence image renders `ok` with the checklist in a marked body, so the checklist lands in the one comment a later call finds and edits.

- Pass `--checklist` only for a file that exists
- The verb refuses as `unreadable-checklist` on a path it cannot read or one holding nothing, a caller bug rather than a transient failure
- Stop and repair the path on that refusal rather than posting a body with the checklist silently dropped

### Reading the record

Read `reason` on the record rather than the exit code.

- `no-evidence`: nothing changed under an `evidence/` segment and no checklist was passed. Say nothing about the evidence and move on.
- `ok`: `posted` holds the `action`, `id`, and `url` of each comment written. Run the cleanup below when it names `evidence`, since the checklist now lives on the pull request.
- `scan-failed`: nothing was sent. Fix each hit in the handoff file or the flag it came from and run the call again. For a carried checklist, pass the corrected text as `--checklist`.
- `post-failed`: `posted` names what landed and `failed` what did not. Report each `detail`, skip the fallback below, and run the cleanup only when `posted` names `evidence`.

On a binary reporting `unknown option '--post'`, run the call without it. On its `ok`, save `previewBody` and then `body` to files under `.canon/tmp/pr/evidence/` at the main worktree root, and send each:

```bash
canon pr post <number> --body-file <file> --json
```

- Add `--edit-comment <id>` when the record carries a `previewCommentId` or a `commentId` for that body
- Never open a new comment for a body reading `No picture, reel, or check on this head.`, since it has nothing to compare
- Leave a Preview comment that has an id and no `previewBody`, and report it as stale
- Delete both files once they are sent

A refresh too large for one comment renders a summary in place of the per-image blocks, being a count of each kind of image, a sample, and a link to the full diff. It keeps the marker, the reels, and the checklist whole, so it settles the evidence gate the same as the full form.

### Painted paths with no capture

An `ok` or `no-evidence` record can carry `uncaptured`, the painted paths this pull request changed while no evidence image did, in a project whose base branch keeps captures. Hold a non-empty list for the closing report and keep going, since no step of this skill or the ship chain can take a capture.

- The fix is a recapture by the session that built the change, pushed as a follow-up, after which this skill renders the comparison on the new head
- An empty list or an absent field adds no report line. An absent field means the base keeps no capture or its tree went unread, which the review weighs on its own.
- A changed design picture an older project still tracks never empties the list, since it shows the accepted design rather than the built app
- A path the pull request deletes never lists, and a deleted evidence image empties nothing, since a deletion captures nothing

### Git refusals

Any other `reason` is a mirrored git refusal, being `gh-missing`, `gh-failed`, `no-base`, `unreadable-changes`, or `would-empty`. Report it and move on without stopping the chain, since a branch that rarely carries evidence images should not fail on a transient read.

Fall through to the checklist step, which posts the checklist alone rather than losing it.

## Play the reel in the description

Run this once the evidence comment is posted, since the verb reads the reel off it. It writes one block under `## Outcome` and touches nothing else, so a newer reel replaces the older one on the page.

```bash
canon pr body <number> --reel --json
```

- `patched` or `unchanged`: the newest reel plays under the summary
- `no-reel`: the comment names none, so there is no block to place. Say nothing and move on.
- Any refusal: report its `message` and move on. The reel stays one click away in the evidence comment, and a later run places it.
- On a binary reporting `unknown option '--reel'`, report the older `canon` and move on

## Post the UI checklist alone

Run this step only as the fallback, when the evidence step reported a git refusal and a checklist file exists, since every other branch with a checklist rendered `ok` and carried it. The comment carries no marker, so a later `canon pr evidence` call reports no `checklist` for it.

```bash
canon pr post <number> --body-file <main-root>/.canon/tmp/handoff/ui-checklist/<slug>.md --json
```

### Cleanup

Run the cleanup only once the call that carried the checklist reports success, whichever step that was. On a failure, stop and leave the file, since a retry needs it and deleting it loses the only copy.

The cleanup is a main-root delete, so it goes out as a plain `rm` and then a plain `rmdir`, routed the way `session-worktree` states:

```bash
rm <main-root>/.canon/tmp/handoff/ui-checklist/<slug>.md
```

```bash
rmdir <main-root>/.canon/tmp/handoff/ui-checklist 2>/dev/null || true
```

- The `rmdir` is a no-op while another branch's pending checklist sits in the folder, so this step never deletes a handoff not its own
- `git-followup` re-runs `canon pr evidence` with no `--checklist`, and the verb carries the checklist forward out of the comment it edits
- Drop a carried checklist with `canon pr evidence <number> --no-checklist --post --json`, never a hand edit, which the next render undoes
- A tick survives a render at the head its stamp names and is cleared by one at a newer head, so the next UI pass earns it again

## Post the preview address

Run this step when the evidence step returned `ok`, the fallback posted a checklist, or `canon pr evidence <number> --check --json` lists `preview` in `owed`. Otherwise skip it silently.

Read `${CLAUDE_SKILL_DIR}/references/preview.md` and run it with the number. It dispatches the Pages deploy, reads the record, and puts the hosted address in the Preview comment.
