---
title: Read the retried tests
description: Part of Step 3 of review-pr, which reads the job logs for tests that passed only on a retry, waits for running jobs before a close, and grades or relays what it finds
---

# Read the retried tests

Part of Step 3 of `review-pr`, run on every pass. A check stays green when a test fails and then passes on a retry, so only the job log shows it.

## Read the logs

```bash
gh api --paginate "repos/{owner}/{repo}/commits/<headRefOid>/check-runs?per_page=100" --jq '.check_runs[] | select(.app.slug == "github-actions" and .conclusion != "skipped") | [.id, .status, .name] | @tsv' | { n=0; while IFS=$'\t' read -r id state name; do n=$((n+1)); if [ "$state" != completed ]; then echo "pending: $name"; continue; fi; log=$(gh api "repos/{owner}/{repo}/actions/jobs/$id/logs" 2>/dev/null) || { echo "unread: $name"; continue; }; found=$(printf '%s\n' "$log" | LC_ALL=C sed $'s/\x1b\\[[0-9;]*m//g' | grep -aE -A 50 ' [0-9]+ flaky$' | grep -a '›') && printf 'in: %s\n%s\n' "$name" "$found"; done; echo "checks read: $n"; }
```

- Each test sits under its `in:` line as project, file, line, and title. A runner that annotates prints it twice, which is one test.
- The pattern is the summary Playwright writes. Vitest prints nothing for a retried pass, so an empty answer says nothing about unit tests.
- Never read `checks read: 0`, an `unread:` line, a `pending:` line on a pass that posts, or a failed command as clean. Write `Retried tests unread: <names>` in the Step 5 output.

## Wait before a close

A `pending:` line means a job still runs. A pass that already carries a finding posts now, since the next head gets its own read.

A pass about to close waits instead, in the background, until no check run on the head is unfinished, for at most 20 minutes. It then reads once more, and past the bound it closes and says which jobs went unread.

## Grade each test

- A test in a spec file this pull request added or changed is a `should-fix` on that file, since it will fail again. The log prints paths from the test config's folder, so match on the end of the path.
- A test in any other file stays out of the comment and takes a `Retried outside the change: <file>, <title>, <job>` line in the Step 5 output, which `role-reviewer` relays
- Raise one outside the changed files as a finding when the diff plainly reaches the behavior it tests, naming the line that does
- Never blame the runner or ask for a rerun, since a pass on a rerun says the failure is intermittent and not gone
