---
title: Post the review to the pull request
description: Step 4 of review-pr, which names the body file, gives the body shape for a pass carrying findings, places the PR body block, carries the read-time marker, and scans and posts the body in one call
---

# Post to the PR

Step 4 of `review-pr`. The threshold that picks the heading and decides the dispatch sits in the skill body's opening, and this file applies it.

## Contents

- [The body file and finding links](#the-body-file-and-finding-links)
- [The body shapes](#the-body-shapes)
- [The marker, the scan, and the post](#the-marker-the-scan-and-the-post)

## The body file and finding links

Write the comment to `.canon/tmp/pr/review/body-<number>-<short-sha>.md` at the main worktree root, not the current worktree, which the rest of this step calls `<body-file>`. Resolve that root and send the write, both the way `session-worktree` states.

- The PR number stops two sessions reviewing different pull requests from overwriting each other between the write and the post
- The head commit stops a second pass overwriting the first one's body
- Derive both segments from Step 1. Never pick a suffix by hand, and never reuse a name the folder already holds.

### A repeated head

When `<prior-oid>` from Step 2 equals `headRefOid`, the folder already holds `body-<number>-<short-sha>.md`. Add a third segment taking the id of the reply Step 2 resolved, giving `body-<number>-<short-sha>-r<comment-id>.md` as `<body-file>`.

That satisfies both prohibitions above rather than carving an exception into either. Step 2 already stopped the pass when that resolution came back empty, so reaching this line means the comment id is in hand.

### Finding links

A finding bound to a line links to it, so a reader skips the hunt:

```markdown
- **should-fix** ([line 12](<repo-url>/blob/<headRefOid>/<path>#L12)): what breaks, in one sentence
```

- A span anchors as `#L12-L14`, with no spaces and no en dash, and a single line as `#L12`
- Take the line number from the file read at `<headRefOid>`, `git show <headRefOid>:<path>`, never from another checkout
- The URL carries the full 40-character `<headRefOid>`, never `<short-sha>`, `HEAD`, or the branch name, so the link survives a push
- A later pass restates a finding only when it has no thread, linked again at its own `<headRefOid>`

### Findings with no link

Four findings take the plain bullet with no link, since the head holds no line number for them.

- A `**PR body**` entry, and a finding about a whole file with no one line
- A finding on a file the head deleted, or on a line the diff removed from a file that survives
- A path holding a character a URL needs encoded, such as a space or `#`, is percent-encoded in the link or keeps the plain bullet
- Keep the file block header a bare backticked path, so the section-marker reading in `${CLAUDE_SKILL_DIR}/../markdown-craft/references/markdown.md` holds

## The body shapes

The comment is a rendered-for-human GitHub surface, so load the `write-human` skill for voice and word choice and follow `${CLAUDE_SKILL_DIR}/../markdown-craft/references/markdown.md` for punctuation. Cut editorializing, and keep every sentence load-bearing. Match this shape on a first pass:

```markdown
## Review

> [!WARNING]
> **3 findings to fix**

X critical, Y should-fix, Z minor. Reviewed against project docs and the board.

**`path/to/file.ext`**

- **should-fix** ([line 12](<repo-url>/blob/<headRefOid>/path/to/file.ext#L12)): what breaks, in one sentence.
  - the fact that proves it, with its link
  - Fix: the change
- **minor** ([lines 30-34](<repo-url>/blob/<headRefOid>/path/to/file.ext#L30-L34)): what breaks, in one sentence.
  - Fix: the change
- **Waived capture:** `src/client/board/overlay.tsx`: keyboard focus order only, no visible change in any reachable state
- **Waived reel:** a hover tooltip the screenshots already show

<details>
<summary>Review focus, N checked</summary>

- the case: the test or read that covers it

</details>

<!-- review-pr: commit=<headRefOid> read-at=<read-at> -->
```

A later pass carrying findings keeps that shape and changes only the summary line:

```markdown
## Review

> [!CAUTION]
> **1 critical finding to fix**

Re-reviewed `<short-sha>`, N commits since the prior pass. X critical, Y should-fix, Z minor.

**`path/to/file.ext`**

- **should-fix** ([line 12](<repo-url>/blob/<headRefOid>/path/to/file.ext#L12)): what breaks, in one sentence.
  - Fix: the change

<!-- review-pr: commit=<headRefOid> read-at=<read-at> -->
```

### The finding shape

Read `${CLAUDE_SKILL_DIR}/references/threads.md` before writing a finding, since the post opens each one on a line in the diff as a thread there.

- The subject is one sentence under 200 characters, naming what breaks rather than how the pass found it
- At most one nested bullet carries the fact that proves it, with its link, and the last one opens on `Fix:`
- A nested bullet stays under 200 characters too, since `canon labels scan` measures it as a bullet of its own

A Testing question or a `## For the reviewer` bullet Step 3 read takes its own block after the file blocks, per `${CLAUDE_SKILL_DIR}/references/body-variants.md`. A request or a focus case that fails leaves `<details>` and becomes a finding.

### The PR body block

A stale ticked box goes in a `**PR body**` block, ahead of every file block, since it precedes the code the diff carries rather than sitting inside it.

Save the pull request with `gh api repos/{owner}/{repo}/pulls/<number> --jq '{pull_request: .}' > <event-file>`, being `event-<number>-<short-sha>.json` beside `<body-file>`, then run `canon labels scan --event <event-file> --json`. Never open that file, since it holds the author's argument. A hit lands in the same block as a `should-fix`.

- Name the token quoted from the title or body for a phase label, a board identifier, or a session link
- Name the broken rule, being `structure`, a casing issue, or `length`, for a title-format hit
- A heading in `sections.outside` or `sections.missing`, an entry in `density`, or a character in `bannedCharacters`, is a hit of the same weight, naming the heading, the line and kind, or the character
- This reads the pull request under review, not the comment this pass posts

### Why the threshold ignores the grade

Keying either half of the opening's threshold on the grade was measured wrong. Across 8 findings on one archived pass, 3 were posted as minor and 2 of those were defects a worker fixed, so a floor at should-fix loses real fixes to a grade that runs low.

- Firing the dispatch lower than the heading left a thread reading closed while work was owed on it
- A Testing question sitting outside both is the same split, and it left the one party who could answer it with no route
- The cost is that the merge decision reads off the summary line's counts rather than the heading, since an open heading covers a minor and a critical alike
- No summary line reports the merge as unblocked under either heading, since a thread reading open cannot also report that nothing blocks it

### Declined minors and reopening

A minor the dispatched worker declines needs a surface that survives the merge, since one fixed on the branch needs no record and one left on the thread is lost at merge. Write it into the `## Findings` section of the task the branch closes.

- Open the line with the bold source-and-date label from `${CLAUDE_SKILL_DIR}/../task-create/references/tasks.md`, where the queue-refill sweep already routes such a finding
- Read the state off the most recent review comment rather than off the presence of a closed one
- A close-out does not close the pull request, so a later commit gets its own pass, which reopens under `## Review` on a finding of any grade

### Summary line and budget

Name the scope in every summary line after the first pass, since a reader cannot otherwise tell a narrow read from a full one. When the fallback in Step 2 fired, replace the commit count with `Re-reviewed the full change, the prior pass's commit is no longer on the branch`.

- Do not append the PR number to either heading, which GitHub already renders above the comment
- Omit files with no findings and do not lecture on process. The integration, contract, and consumer lenses stay as findings, not asides.
- Leave `What is right` out unless the author asked a direct question it answers, then cap it at three bullets
- Open on the two-line callout `${CLAUDE_SKILL_DIR}/references/body-variants.md` picks, with one bold sentence

## The marker, the scan, and the post

### The marker every body carries

End every body with this line, carrying `<headRefOid>` and `<read-at>` from Step 1 verbatim:

```markdown
<!-- review-pr: commit=<headRefOid> read-at=<read-at> -->
```

Every body this step writes carries it, being the full body under either heading, both close-out bodies, a withdrawal body, and the rewrite in `close-out.md`. A body missing it reads as a pre-marker pass, so the next reader falls back to the stamps and the pass loses its coverage.

- Last is load-bearing, since `canon pr review-state` reads the last non-empty line and searches nowhere else
- That position also lets a finding quote the format safely, even in a fence, since a quotation is never the line the reader takes
- Write it as an HTML comment, which GitHub renders as nothing, so a reader of the thread never meets it

### Why the marker exists

GitHub stamps `submittedAt` at submission, not at read, and `commit.oid` too unpinned. A push landing in the compose window moves them onto a commit this pass never opened, and the next pass reads it as covered. The marker is the read-time record those fields are not.

- `canon pr review-state` is the one place it is parsed, so Step 2 and the orchestrator poll read one answer rather than each copying the format
- It is inert data, so `canon labels scan` has nothing to fire on
- Confirm that against the posted body, since a phase label or board identifier inside a commit sha is not a shape either scan was written against

### The scan

`canon pr post` scans the body file and posts that same text in one call, so no scan runs ahead of it. It applies the rule in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md` and refuses `scan-failed` with the hits, sending nothing, so fix the file and run it again.

- A finding phrased against an internal phase label is what the label half of the scan catches here
- A `density` entry on the record is a finding too, naming a long bullet, paragraph, or run by its line, though it never blocks the post
- On one, fix the file and replace the post with `canon pr post <number> --body-file <body-file> --edit-review <id> --json`, taking the record's `id`

A `PreToolUse` hook on `Bash` runs the same scan on a bare `gh api` post and denies a hit, a shell variable, or a file the same call writes.

### The post-trigger re-read

`phase-label-gate.yml` reads the same text again once posted, on its `pull_request_review` trigger, which covers a review a person posts by hand with no hook in front of it.

- That workflow reaches every target on the `base` stack, seeded at `.github/workflows/phase-label-gate.yml`
- It invokes the published CLI rather than a checkout's own source tree, so a target gets the same re-read past the hook

### The post

Do not run the command below when `<prior-heading>` from Step 2 reads `## Review closed` and this pass carries nothing owed. Read `${CLAUDE_SKILL_DIR}/references/close-out.md` instead, since a second close is refused. Never edit a reopened review's heading to close it.

```bash
canon pr post <number> --body-file <body-file> --review --commit <headRefOid> --json
```

- `--commit` pins the review to the read head, so on `pin-refused`, unless `detail` names another cause, say above the marker that a rewrite dropped it and rerun unpinned
- `post-failed` with `mayHaveLanded` may be on the thread, so read that before a second run
- On `unknown command 'post'`, run `canon labels scan --body-file` and send the file with `gh api` to `pulls/<number>/reviews`, as `event=COMMENT` with `commit_id`
- A pass carrying nothing, a withdrawal, or only answered requests takes a close-out body, and only minors keep the full shape, per `${CLAUDE_SKILL_DIR}/references/body-variants.md`
- Raise a `risk:` label set too low, per `## Raising the risk` in `${CLAUDE_SKILL_DIR}/references/close-out.md`
