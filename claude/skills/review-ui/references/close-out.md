---
title: Close out a UI review
description: The branch of review-ui Step 7 which replaces a standing close in place rather than posting a second one, and the edit every close makes to drop the callout from each earlier open UI review
---

# Close out a UI review

Part of Step 7 of `review-ui`, reached from `post.md`. Every close runs the last section, and only a close repeating a standing one runs the rest. The body shape, the scan, and the marker still come from `post.md`.

## A close that repeats the standing one

When the newest UI verdict from Step 1 reads `## UI review closed` at an older head and this pass closes too, the thread already holds this verdict. Replace the standing close rather than posting a second one beside it.

- Only a closed prior is replaced, so after a prior `## UI review` this pass's close posts normally
- A pass that owes anything posts under `## UI review` whatever the prior read, since a rewrite would hide a failed box behind a closed heading

Resolve the standing close's numeric id off the REST listing, keeping the newest match across every page:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | select((.body // "") | split("\n")[0] | rtrimstr("\r") == "## UI review closed") | .id' | tail -n 1
```

## Write the replacement

Write the full body for this pass to the file `post.md` names, with the heading, the callout, the count line, and the folded Passed table regenerated from what this pass drove. Patching only the marker would leave a count line and an address naming the old head.

- The table is always the full one, since this rewrite overwrites the proof it would point at
- A loopback address reads as a local preview here too, as on a first post

Add one line under the address line in the How it was run fold, reading the prior head off the standing verdict's marker and the commit count off the compare:

```bash
gh api repos/{owner}/{repo}/compare/<prior-head>...<head> --jq .total_commits
```

```plaintext
Re-checked at `<short-sha>`, <N> commits since the prior pass.
```

Omit the line when the standing verdict carried no marker, since there is no prior head to count from. Then record the instant just before the call, in UTC, as `<posted-at>`, since Step 9 keeps only the review-event runs created after it and the `PUT` fires one on `edited`. Replace the comment:

```bash
date -u +%Y-%m-%dT%H:%M:%SZ
canon pr post <number> --body-file <body-file> --edit-review <review-id> --json
```

The call scans the file as a first post does and sends a `PUT`. On `unknown command 'post'`, run `canon labels scan --body-file` and `PUT` the file to that review with `gh api`.

## The marker

The body ends on `<!-- review-ui: head=<head> -->` at the full head this pass drove, with no line below it. `PUT` leaves the review's `commit.oid` pinned at the head the close was first posted against, so `resolveUiScope`, the lift gate, and the orchestrator poll read the marker in its place.

- A body missing it reads as the pinned stamp, so the lift refuses `ui-behind` and the poll reports the close as behind
- That refusal holds unless a push, a rebase, or a merge of the base changing no path a box observes carries the stamp to the head
- `PUT` keeps the comment's timestamp and place, so the poll's age test reads a rewritten close as old, the reading the code review accepts
- A submitted review cannot be deleted, which is why this rewrites the standing close rather than posting a fresh one
- The standing verdict's frames sit under their own pass stamp on the frames branch, so the new body links this pass's frames and the old stay reachable by path

## Clear the earlier callouts

A callout on a finished review still reads as something owed. Once a close has posted, first or rewritten, list every open UI review that opens on one:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | select((.body // "") | split("\n") | (.[0] | rtrimstr("\r")) == "## UI review" and ((.[2] // "") | startswith("> [!"))) | .id'
```

Write each body back without the callout's two lines and the blank under them, then replace the review:

```bash
gh api 'repos/{owner}/{repo}/pulls/<number>/reviews/<review-id>' --jq '.body | split("\n") | .[0:2] + .[5:] | join("\n")' > <main-root>/.canon/tmp/pr/review-ui/body-<number>-<review-id>.md
canon pr post <number> --body-file <main-root>/.canon/tmp/pr/review-ui/body-<number>-<review-id>.md --edit-review <review-id> --json
```

- The edit keeps the heading, the count line, every box, and the marker, so the thread still shows what the pass found
- Read the written file before the call. Its third line is the count line, and a file reading otherwise is left unposted.
- A refusal leaves that callout standing. Name the review and the `reason` in the closing output, and never hold the close for it.
