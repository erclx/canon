---
title: Rewrite a repeated close-out, check the old callouts, and raise the risk label
description: The branch of review-pr Step 4 which replaces a standing close-out in place rather than posting a second one, the record that says which earlier callouts a close cleared, and the risk label any pass can raise
---

# After a close-out

Part of Step 4 of `review-pr`. Only a close repeating a standing one runs the rewrite, every close reads which earlier callouts were cleared, and any pass can raise the risk. The body shape and the marker still come from `post.md`.

## A close that repeats the standing one

When `<prior-heading>` from Step 2 reads `## Review closed` and this pass carries nothing owed, the thread already holds this verdict. Replace the standing close-out rather than posting a second one beside it.

### The rewrite

Resolve its numeric id off the REST listing, keeping the newest match across every page:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | select((.body // "") | split("\n")[0] | rtrimstr("\r") == "## Review closed") | .id' | tail -n 1
```

Write the replacement body to `<body-file>`, the name `post.md` already derived at the top of Step 4. Keep the heading, the callout, and the marker, and name what this pass covered on the scope line in place of what the old one covered.

Carry every `- **Waived capture:**` and `- **Waived reel:**` line the standing close-out holds into the replacement when this pass still accepts it. The lift reads waivers from the newest pass alone, so a rewrite that drops one withdraws it and the lift refuses `painted-uncaptured` or `reel-unsettled` again.

- Derive that name the same way whichever path reached here, since the guard reads `<prior-heading>` alone and a repeated head resolves the third segment as usual
- The folder then gains a record of every covered head rather than losing the one the standing comment named

```bash
canon pr post <number> --body-file <body-file> --edit-review <review-id> --json
```

The call scans the file as a first post does. It sends a `PUT`, which keeps the comment's timestamp and its position in the thread, so the verdict stays where a reader already found it. A submitted review cannot be deleted, which is why this rewrites the standing comment rather than posting a fresh one.

On `unknown command 'post'`, run `canon labels scan --body-file` and `PUT` the file to that review with `gh api`.

### When the guard fires

The guard fires on `## Review closed` alone.

- `canon pr post` holds the same rule on a new close. On `already-closed`, which sends nothing, run the rewrite above with the id in `standing`.
- Two open passes carry different findings and both are worth reading, so a repeated `## Review` posts normally
- A pass carrying anything owed posts normally under `## Review`, so a finding raised after a close-out is never swallowed by the guard

### What the PUT leaves pinned

`PUT` leaves the review's `commit.oid` pinned at the commit the close-out was first submitted against. Step 2's `<prior-oid>` and the prior commit `canon pr poll` derives would read too wide a range from it, and the poll's `SEEN` branch, firing on `prior` equalling the head, could never be reached.

The marker answers both, because `PUT` replaces the body and the marker is in it. It carries the commit this pass read, and every reader takes it in preference to the pinned field.

- `submittedAt` still stays at the original submission, and the poll's age test reads it
- A rewritten close-out therefore ages from when it first landed, which is the right reading for a thread waiting on a human

## The earlier callouts

A red or yellow callout on a finished review still reads as something owed. Once a close is up, first or rewritten, `canon pr post` turns it blue on each earlier open review this skill posted, keeping what was found and linking the close. Read `callouts` on the record it printed.

- `cleared` names the reviews whose callout turned blue, and nothing else in them changed
- Name each review in `left` with its `detail`, or the `failure` when the reviews went unlisted, in the Step 5 output, and never hold the close for it
- A record with no `callouts` came from an installed command older than this page. Say the earlier callouts still stand.

## Raising the risk

Raise the label when this pass found the change riskier than its `risk:` label says, on an open pass or a close-out alike:

```bash
canon labels raise <number> <medium|high> --json
```

- Grade by the levels under `### Risk` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`
- Skip it when the pull request carries no `risk:` label, and never lower one, which the verb refuses
- Continue on any refusal, since nothing gates on the label
