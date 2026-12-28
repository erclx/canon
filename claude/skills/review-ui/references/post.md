---
title: Post the UI review
description: Step 7 of review-ui, which picks the heading and callout, puts what is owed above the folds, ends the body on the head marker, and scans and posts it in one call
---

# Post the UI review

Step 7 of `review-ui`.

## The heading

The heading reports whether the branch owes anything, the way the code review's does.

- `## UI review` when a box failed, the sweep raised a finding Step 6 names, an unpinned pass's worktree check read `changed`, a box went undriven for a cause the branch holds, or no box was driven.
- `## UI review` too when `${CLAUDE_SKILL_DIR}/references/reel.md` sorts a reel finding as wrong or badly recorded, whatever the boxes read, since a re-film or a fix settles it.

A missing fixture state opens the heading because a commit settles it, being the state the building session adds. That pass reaches `review-address` like a failed box, with the state to add named in the box's Not driven entry. A state no fixture file can hold, which `driving.md` names, is a cause off the branch and leaves the review closed.

- `## UI review closed` otherwise.

A needs-eyes box leaves the review closed, and so does a box not driven for a cause off the page, such as an address that did not answer or a `(local only)` box on a hosted preview, as long as something else was driven.

- Each is owed to the person who merges, and no commit can settle it, so opening the heading would hold the draft mark at every head
- Count each such box as not driven, name it in its Not driven entry, and waive them all per `${CLAUDE_SKILL_DIR}/references/waiver.md`
- Do not append the pull request number, which GitHub already renders

### A pass that drove no box

A pass with 0 failed, 0 need your eyes, 0 passed, and any box not driven looked at nothing, so it has not covered the head. It takes `## UI review` whatever the cause, including a checklist of only `(local only)` boxes on a hosted preview.

- Name the cause on a line directly under the count line, such as the addresses tried and what each returned
- Drop every fold, since one would read as proof, and put any worktree or server line still owed under the cause
- Message the controller with the cause and send the worker no `review-address`, since only a re-drive on an address that answers cures it. The exception is a reason `${CLAUDE_SKILL_DIR}/references/proof.md` routes to the worker, since a commit cures it.
- `canon pr lift` refuses a close of this shape as `ui-undriven`, waived or not, so a violation holds the draft mark
- A checklist with no box at all, which counts 0 not driven too, is an empty pass and takes the closed heading

## The body

Write it to `.canon/tmp/pr/review-ui/body-<number>-<short-sha>.md` at the main worktree root, sent as a heredoc the way `session-worktree` states for a main-root write. Load the `write-human` skill for the prose and follow `${CLAUDE_SKILL_DIR}/../markdown-craft/references/markdown.md` for punctuation.

```markdown
<## UI review, or ## UI review closed, by the rule above>

> [!<CAUTION, WARNING, or TIP>]
> **<the callout sentence>**

F failed · E need your eyes · P passed · N not driven

### Failed

**<n>. <the box as written, shortened>**
<the value read against what the box expects>

![box <n>](link)

### Found in the sweep

- <route>, <width>, <theme>: <console error, overflow, refused `httpStatus`, or axe gate rule, with its detail>

### Reel

<a wrong or badly recorded reel, as reel.md gives it>

### Changed in the worktree

- `<path>`

### Needs your eyes

**<n>. <what the box asks, as a question>**

| Light             | Dark             |
| ----------------- | ---------------- |
| ![](<light link>) | ![](<dark link>) |

### Not driven

**<n>. <box>**: <the reason, and whether the cause sits on the page or off it>.

<details>
<summary>Passed (P)</summary>

| Box                   | Proof                                                  |
| --------------------- | ------------------------------------------------------ |
| <n>. <box, shortened> | <the value read, and the evidence `<stem>` it matched> |

</details>

<details>
<summary>How it was run</summary>

Driven at `<short-sha>` on <address>, rendered by <renderer>.

<a clean, polish, unread, or missing reel, as reel.md gives it>

**Readings to confirm**

- <route>, <width>, <theme>: <probe reading, or a theme not driven since both painted one background>

**Guessed wording**

- Box <n>: <what the line left out and what the pass assumed>

</details>

<!-- review-ui: head=<head> -->
```

The post takes the length limits alone, with a box's reason split into the reading and its cause past 350 characters, and keeps its H3 groups and tables.

### The order

What holds the review open comes first, then what the operator owes, then the folds.

- Drop each section holding nothing, along with its heading, and keep the order above
- Move Not driven ahead of Needs your eyes when one of its boxes holds the review open
- A box takes exactly one section by its verdict, so a box that fails and also carries `(taste)` appears once, under Failed
- Never fold a finding that opens the heading or leave it as a mention alone. Its own section carries the detail.
- Quote page text in backticks as content, never as the pass's own words

When Step 1's first read printed an earlier verdict, read `${CLAUDE_SKILL_DIR}/references/later-pass.md` for what stands in for the Passed fold.

### The callout

The callout is always two lines, its type and one bold sentence. The sentence comes from the first row that applies, in the singular for one.

| Case                    | Type      | Sentence                  |
| ----------------------- | --------- | ------------------------- |
| The checklist is empty  | `TIP`     | `No checks to run`        |
| No box was driven       | `CAUTION` | `No check was run`        |
| A box failed            | `CAUTION` | `N checks failed`         |
| Something else holds it | `WARNING` | `1 console error to fix`  |
| A box needs eyes        | `WARNING` | `N checks need your eyes` |
| A close waives a box    | `WARNING` | `N checks not driven`     |
| Nothing is owed         | `TIP`     | `All N checks passed`     |

The `Something else` row names what to settle, such as `Reel to film again`.

### A loopback address

A loopback address has `localhost`, `127.0.0.1`, `0.0.0.0`, or `[::1]` as its host, with any port. It never appears in the post, so the address line reads ``Driven at `<short-sha>` on a local preview, unverified, rendered by <renderer>.`` instead.

- The cause line of a pass that drove no box, and every Not driven entry, name a loopback address it tried as a local preview with its port, such as `a local preview on port 4211`
- A hosted address posts as written, since it outlives the session, and the close drops it from the evidence comment
- `<address>` is always the rung before the access join, followed by `behind the config's access` when one was joined, per `## The access join` in `${CLAUDE_SKILL_DIR}/references/driving.md`
- `canon pr local --remove` masks a loopback address left on a review's `Driven at` line when the pull request closes

### A failed box

A box in a section opens on its number and the box as written, in bold, with the reading beneath it in words. A failed box that rests on a read has no image.

- A failed box resting on a frame shows it inline under its heading, the `![box <n>](link)` embed with the link exactly as `canon pr frames` returned it
- That link names the frame's path on the frames branch, under this pass's stamp, so a later pass never changes the image

### The drive copy and the worktree check

The two `canon pr drive-copy` reads at the start of Steps 4 and 7 each leave a mark on the body.

- When Step 4 read `copied`, add `Drove a throwaway copy of <copied paths>.` on its own line under the folded address line, each path in backticks
- Add `drive-copy.md`'s pinned line under it, else under the address line. Every other line that page adds folds there too, bar the two below.
- When Step 7's check read `changed`, list each of its `paths` under Changed in the worktree, in backticks, no reading. The heading opens and nothing is ticked, unless every `--serve` gave `checkout`.
- When either read refused, add `### Worktree check` as the last section above the folds, holding `Did not run, <reason>.`, so a skipped check never reads as clean

### A needs-eyes box

A needs-eyes box shows its light and dark shots in a two-cell table right under its question, since the operator decides from them without opening the app. A box whose evidence holds one theme still renders both cells.

- A cell is the `link` Step 5 pushed, or for a theme the worker's evidence shows, `https://github.com/<owner>/<repo>/blob/<head>/<path>?raw=true` with the matching state item's `path` off the record
- A refused push leaves its cell reading `not shown, <reason>`, so the table keeps its shape, and the box's line names what the frame showed

### The folds

The Passed fold holds one row per passed box, with its measurement and the evidence stem it matched in backticks. A row citing a stem links it as the evidence image in the form above when the record holds the item.

- Omit the Passed fold and each bold label when it holds nothing
- Read the light and dark pass of one step at one route and width carrying one `background` as a page that never answered `prefers-color-scheme`, and name dark not driven

### The count line

The count line is read by two verbs, `canon pr tick` for the passed count and `canon pr lift` for the driven test, so keep it exactly in the form `F failed · E need your eyes · P passed · N not driven`. A line that drifts reads as no counts, and both checks then stand down.

It sits on its own line one blank line under the callout, never bold and never in a table. Step 10's printed line is the same four counts, which total the boxes beneath it.

## The marker

End every body on `<!-- review-ui: head=<head> -->`, carrying the full sha Step 1 resolved. A body that replaces a standing close by `PUT` carries it too, at the head this pass drove.

The orchestrator's poll reads it off the last non-empty line to decide whether the verdict covers the current head. The submission stamp cannot, since a rewrite keeps its first post's stamp.

## Posting

`canon pr post` scans the body and posts that same text in one call, which applies the rule in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md`. A `scan-failed` record names each hit and sent nothing, so fix the body and run the block again. A `density` entry never blocks, so fix the body and replace the post with `--edit-review <id>`.

- Post a review, never an issue comment, an approval, or a change request, since the poll reads none of those
- Read `${CLAUDE_SKILL_DIR}/references/close-out.md` instead of posting when Step 1's newest verdict reads `## UI review closed` at an older head and this pass closes too
- After a close posts, clear the earlier callouts per `## Clear the earlier callouts` in that file
- Record the instant just before the post, in UTC, as `<posted-at>`, since Step 9 keeps only later review-event runs and the code review fires one too

```bash
date -u +%Y-%m-%dT%H:%M:%SZ
canon pr post <number> --body-file .canon/tmp/pr/review-ui/body-<number>-<short-sha>.md --review --commit <head> --json
```

Branch on `reason`:

- `--commit` pins the review to `<head>`, since GitHub otherwise stamps the tip and a push landing mid-pass shows the verdict on a commit the pass never drove
- On `pin-refused`, unless `detail` names another cause, a rewrite dropped `<head>`, so say that above the marker, which still names the driven head, and run it again without `--commit`
- `post-failed` with `mayHaveLanded` may be on the thread, so read that before a second run
- On `unknown command 'post'`, run `canon labels scan --body-file` and send the file with `gh api` to `pulls/<number>/reviews`, as `event=COMMENT` with `commit_id`
