---
title: Read the retried tests
description: Part of Step 3 of review-pr, which lists the tests that passed only on a retry, waits before a close for the jobs that could show one, grades or relays what it finds, and looks for the repeated runs a new end to end test owes
---

# Read the retried tests

Part of Step 3 of `review-pr`, run on every pass. A check stays green when a test fails and then passes on a retry, so only the job log shows it.

## Read the logs

A pass that already carries a finding posts now, so read once, since the next head gets its own read:

```bash
canon pr checks <number> --retried --json
```

A pass about to close first waits for the running jobs that could show a retried test. Run this in the background and act on the wake:

```bash
canon pr checks <number> --wait 1200 --retried --json
```

- The wait passes a running job whose earlier logs show no Playwright, and holds for any job it could not settle
- Add `--skip <name>` to either call for each job the launch said not to wait on, by any part of its name, such as `--skip macos`
- `retried` lists each test with its `file`, `line`, `title`, and `job`
- The command reads the summary Playwright writes. Vitest prints nothing for a retried pass, so an empty list says nothing about unit tests.
- When `tip` is not the `<headRefOid>` this pass read, a push landed, so nothing here answers for the head under review

## Read the record

Never read any of these as clean, bar `withoutPlaywright`. For the rest, write `Retried tests unread: <names>` in the Step 5 output, naming each job.

| Record                          | What it means                                                            |
| ------------------------------- | ------------------------------------------------------------------------ |
| `unreadLogs` names a job        | It still ran, or its log could not be read                               |
| `withoutPlaywright` names a job | It still ran, but could show no retried test, so it is not an unread log |
| `skipped` names a job           | It was left out as told                                                  |
| `unmatchedSkips` names one      | The skip matched no job, so fix its spelling and run again               |
| `logsRead` is 0                 | No log was read at all                                                   |
| `reason` reads `timeout`        | The wait ran out. Close, and say which jobs in `unreadLogs` went unread  |
| `reason` reads `conflicted`     | No job will start until the branch is rebased, which the worker owes     |
| Any other `reason`              | The read was refused, bar `finished`                                     |

On `unknown option`, the installed command is older than this page. Run `canon pr checks <number> --json` for the state alone, and report the retried tests as unread for every job.

## Grade each test

- A test in a spec file this pull request added or changed is a `should-fix` on that file, since it will fail again. The log prints paths from the test config's folder, so match on the end of the path.
- A test in any other file stays out of the comment and takes a `Retried outside the change: <file>, <title>, <job>` line in the Step 5 output, which `role-reviewer` relays
- Raise one outside the changed files as a finding when the diff plainly reaches the behavior it tests, naming the line that does
- Never blame the runner or ask for a rerun, since a pass on a rerun says the failure is intermittent and not gone

## Look for the repeated runs

One green run says little about a new test, so the `e2e-reliability` rule asks the builder to run each new or changed end to end test ten times before review.

- File a `should-fix` on the test file when the diff adds or changes an end to end test and the `## Testing` section gives no count of repeated runs for it
- Treat a count where any run failed the same way, since a pass on nine of ten is a flaky test
- Keep reading the retried list whatever the count says, since ten runs miss a test failing 1 time in 20 about 60 times in 100
