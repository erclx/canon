---
title: REST reads
description: The reads review-address runs, being the open threads and the review comments on the pull request, plus the pull request lookup and the check runs it falls back to when the installed canon predates pr head or pr checks
---

# REST reads

The guard and Step 1 of `review-address`. The session reads this file on reaching Step 1, and from the guard when `canon pr head --json` hands back no `number`.

Every read runs on REST rather than the `gh pr` subcommands, which run on GraphQL. The one exception is a thread's open or resolved state, which REST does not carry.

## The findings

Read the open threads first, then the reviews and comments beside them:

```bash
canon pr thread <number> --threads --json | jq '{threads: [.threads[] | select(.state == "open")], reviews, comments}'
```

- Each open thread is a finding still owed, its text in `body` and any later word from the reviewer in `replies`
- The newest `## Review` or `## UI review` body holds every finding with no thread, so read both
- Answer a thread by its `path` and its original lines, `originalStartLine` where it is set and `originalLine` otherwise, since `line` goes null once a push changes it
- A thread whose `severity` is null was opened by a person or a bot. Address it the same way.

### When the threads cannot be read

On `unknown option '--threads'`, or a refusal reading `rate-limited` or `gh-failed`, read the same three listings over REST, whose quota is its own:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | {id, user: .user.login, state, commit_id, submitted_at, body} | @json'
gh api --paginate 'repos/{owner}/{repo}/issues/<number>/comments?per_page=100' --jq '.[] | {id, user: .user.login, created_at, body} | @json'
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/comments?per_page=100' --jq '.[] | {id, user: .user.login, path, line: (.original_start_line // .original_line // .line), in_reply_to_id, body} | @json'
```

No row says whether its thread is resolved, so take one as owed unless a later review or a reply under it settled it.

Each read prints one JSON line per row, oldest first across every page. A multi-line body stays inside its own row, and the newest review is the last line of the first read rather than the last row of its first page. `--paginate` runs the filter once per page, so never reduce inside it with `last` or `max`.

## The pull request on the branch

The guard's fallback, for a target whose CLI predates `canon pr head`. Read the open pull requests on the branch and the head of the one it finds:

```bash
gh api "repos/{owner}/{repo}/pulls?head={owner}:$(git branch --show-current | jq -Rr @uri)&state=open" --jq '.[].number'
gh api repos/{owner}/{repo}/pulls/<number> --jq .head.sha
```

The branch is encoded so a `/` in its name reaches the query as `%2F`. Written bare, it resolves nothing and reads as no open pull request.

Nothing printed takes the guard's no-PR stop. More than one number takes its `ambiguous-pull` stop rather than the first, since two open pull requests on one head against different bases leave nothing to say which one the review is on.

## The check runs on the tip

Step 1's fallback, for a target whose CLI predates `canon pr checks`:

```bash
gh api --paginate 'repos/{owner}/{repo}/commits/<tip>/check-runs?per_page=100' --jq '.check_runs[] | {name, status, conclusion} | @json'
```

A run whose `status` is not `completed` is pending. A tip listing no run at all is pending too rather than green, the same reading `canon pr checks` gives it.

Read the commit statuses beside them, since a project whose base requires no check gates on a status too, as a deploy reports through one:

```bash
gh api 'repos/{owner}/{repo}/commits/<tip>/status?per_page=100' --jq '.statuses[] | {context, state} | @json'
```

A status whose `state` is `pending` is pending, and one reading `failure` or `error` is failing. A tip with a status and no check run is pending rather than green.
