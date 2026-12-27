---
name: git-followup
description: Ships a small self-review edit on the current PR branch by staging, committing, pushing, and syncing the PR, replying to its review comments. Use when asked to "ship a followup", "push the PR fix", or "commit and push this small change". Do NOT use with no open PR, which is `git-ship`.
metadata:
  family: after-pr
---

# Git followup

Ship a small self-review edit on the current PR branch in one pass.

When invoked with `reply-owned`, a caller such as `review-address` posts
its own reply, so skip the comment in step 7. The push and body sync still run.

## Guards

- If `git branch --show-current` returns `main`, stop: `❌ On main. Switch to a PR branch first.`
- If `git branch --show-current` is empty, stop: `❌ Detached HEAD. Checkout the PR branch first.` This runs ahead of the next guard, which reads `@{u}`.
- If `git status --porcelain` is empty and no commit is unpushed, stop: `❌ No changes to ship.`
  - A commit is unpushed when `git rev-list @{u}..HEAD` lists one
  - Count against `origin/<branch>` when `@{u}` does not resolve and that ref does
  - Every commit is unpushed only when neither ref resolves
- Resolve `<number>` once, here, through `canon pr head --json`, reading the record's `number`. Every later step names this `<number>` rather than resolving it again.
- A record refusing with `ambiguous-pull` stops: `❌ Two open PRs on this branch. Name the one to update.`

### Fallback lookup

When no record comes back, or it carries no `number`, read the open pull requests on the branch over REST instead. The branch is encoded so a `/` in its name reaches the query as `%2F`:

```bash
gh api "repos/{owner}/{repo}/pulls?head={owner}:$(git branch --show-current | jq -Rr @uri)&state=open" --jq '.[].number'
```

- Nothing printed stops: `❌ No open PR for this branch. Use git-ship to open one.`
- More than one number takes the `ambiguous-pull` stop rather than the first, since two open pull requests on one head leave nothing to say which one this push updates

### REST and the tracking ref

Every read and write in this skill runs on REST rather than the `gh pr` subcommands, which run on GraphQL.

A missing tracking ref is not a guard, since an open pull request proves the branch reached the remote. A branch created by worktree entry carries an open pull request with no tracking ref, so step 4 sets the ref instead.

## Sequence

Steps 1 to 3 run only when the tree is dirty. A clean tree carrying unpushed commits already holds its commits, so it starts at step 4.

1. Run `git status` to confirm the changes are intentional
2. Run `git add -A` to stage every change
3. Invoke `canon:git-commit` to generate one conventional commit from the staged diff
4. Push, in one of two cases.
   - When `git rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null` is empty, no ref tracks the branch, so run `git push -u origin HEAD` to push and set the ref in one step.
   - Otherwise run `git push`, and when `git merge-base --is-ancestor @{u} HEAD` exits non-zero, a caller rewrote the branch, so run `git push --force-with-lease`, since a plain push is rejected.

   The lease is what stops the force from overwriting a commit this session never read. Type it with no remote or branch, the form the seeded allow rule matches. Run the ancestry test only where an upstream resolves, since it reads `@{u}`.

5. Invoke `canon:pr-evidence` with `<number>` on every invocation, `reply-owned` included, since it is not step 8's reply.
   - It edits the marked comment in place, carries the checklist forward, and mints the preview only when the thread still owes one
   - Report it rather than proceeding silently when the skill does not resolve
   - Then read `canon pr evidence <number> --check --json` once, branching on `reason` and `owed` rather than the exit
   - Report anything but `settled` and continue, since a refused deploy would otherwise loop. A binary lacking `--check` reports the thread unread rather than settled.

   Then run `canon labels apply <number> --json`, so the size label follows the push.
   - Leave `--risk` out, since the risk already on the pull request stays
   - Report `owed`, `stale`, or a `reason` other than `no-map` and continue, since no label gates the push

6. Check for existing review comments: `gh api 'repos/{owner}/{repo}/pulls/<number>/comments' --jq 'length'`.
7. Sync the body and title on every invocation, before the routing below decides on the reply.
   - Read the live title and body with `gh api repos/{owner}/{repo}/pulls/<number> --jq '{html_url, title, body}'`
   - Update the body with `canon pr body <number> --file <file> --json` when the new commit changes scope, writing the new body to `<file>` first, and branch on the record's `reason` rather than the exit
     - `patched` and `unchanged` mean the body is synced
     - On `marker-edited` or `scan-failed`, fix `<file>` as the record's `markers` or `hits` name and run the verb again
   - Link its Key changes paths first with `canon pr key-changes <number> --link --body <file> --base origin/<default>`, and send that output, or `<file>` on a refusal
   - Update the title with `gh api -X PATCH repos/{owner}/{repo}/pulls/<number> -f title="<title>" --silent` when the scope shifted enough to make it inaccurate
   - A fix commit answering a review changes what shipped exactly as much as an ordinary followup does, so the sync cannot wait on the invocation or the comment count below.
   - Judge a body a person edited by hand against the tree like any other, since a hand-edit the fix commit made stale is the drift this sync closes.
   - Leave the `<!-- pr-ui-pass -->` line, the `Fan-in members:` line, and the block between the `pr-reel` markers out of `<file>`, or copy them unchanged, since `canon pr body` carries all three and refuses an edit to any
   - On a binary reporting `unknown command 'body'`, copy all three into `<file>` unchanged by hand and send it with `gh api -X PATCH repos/{owner}/{repo}/pulls/<number> -F body=@<file> --silent`
8. Route on the invocation and the comment count for the reply alone.
   - When invoked with `reply-owned`, skip this step: the caller posts its own reply.
   - Otherwise, if the count is above zero, the followup addresses review feedback, so post the summary below.
   - If it is zero, nothing further runs. The sync in step 7 already did this branch's job.

### Posting the step 8 reply

Write a one-line summary of the fix to `.canon/tmp/pr/followup/summary-<number>.md`, which `canon pr post` scans and posts as one read.

- Post it with `canon pr post <number> --body-file .canon/tmp/pr/followup/summary-<number>.md --json`, which applies the rule in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md`
- On `scan-failed` nothing was sent, so fix each hit the record names and run it again
- On `post-failed` with `mayHaveLanded`, read the thread before a second run
- On `unknown command 'post'`, run `canon labels scan --body-file` and send the file with `gh api` to `issues/<number>/comments`
- The `pull_request` check the git-pr surface carries triggers on a push or an open rather than a plain edit, so neither this comment nor the step 7 sync reaches it

## After completion

Output one line:

```plaintext
✅ Followup shipped: <pr-url>
```

Take `<pr-url>` off the `html_url` step 7 read.
