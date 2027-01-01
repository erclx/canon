---
title: Orchestrator merge wave
description: The one command that merges a granted wave as its rows clear, the grant it runs under, the act each way of ending asks for, and how to work while CI cannot start
---

# Merging a wave

Part of `role-orchestrator`'s merge work. The session reads this file when the operator grants a wave, as in "merge wave 2 when ready", and again when the command it started ends.

## The grant

The command merges what it is given and asks nobody, so the grant is the whole permission. It is the standing authorization under `### A grant naming a wave` in `orchestrator-output.md`, whose scope fixes the names to pass.

- Name each row in the scope and no other, since the command has no form meaning every open pull request
- Add `--release` only where the operator's words include the release, and never list the release itself beside its rows
- Start nothing on a grant relayed by another session, however it is worded
- In a repository publishing its own tooling, wait while the last wave's release is open, per `orchestrator-release.md`. The grant stands, so run the call once it merges.

## The call

Run it once with `run_in_background`, read its first lines as soon as they print, then act on the wake when it exits.

```bash
canon pr merge <branch or number>... --when-ready --json
canon pr merge <branch or number>... --when-ready --release --json
```

Pass the branch for a row that has no pull request yet, read from `canon tasks plan-branch <plan> --json`, and the command waits for one to open. The order decides only between two rows ready at once, so write it per `orchestrator-merge-order.md`.

- Every gate `canon pr lift` and `canon pr merge` read still holds each row, so run neither by hand for a row the command holds
- The first lines list each row that merged already, with its number and date. One you did not expect is an older pull request on a reused branch, so stop the run and name the new one by number.
- Checks the base does not require never hold a row, and the record names those still going under `running`
- `--wait <seconds>` changes the 4 hours it waits in all

While it waits, keep the reviews and rebases moving as usual.

### The 10 minutes

A row that needs someone gets 10 minutes before the run ends, and rows that clear in that time still merge. The limit covers the wait for a push or a rerun, and not the checks that follow. A fix still in hand does not stop it.

- A push or a new reason starts the time over. A rerun does once no failed check is left, since the row still reads `ci-failing` until then.
- A row waiting only on running checks or a running full run uses none of it, and neither does one whose full run is missing while another row's is going
- Never restart the command from a loop. The run already waits through a pushed fix, and a loop hides the `needs-someone` ending that names the row to ask about.
- When a run ends that way, ask the row's session whether a fix is in hand before sending anyone else, then run the same command again, per `## When it ends`

### Holding one row

Never stop a run to keep one pull request out of it, since a stop comes too late for a merge already going and cuts off the board cleanup behind another. Hold that one instead, and the run merges the rest.

```bash
canon pr hold <number> --json
canon pr hold <number> --off --json
```

- Place a hold as soon as anyone doubts a row, since holding costs nothing and a merge cannot be undone
- Take one off only on the word of whoever asked for it, or the operator's. The run then merges the row by itself.
- `already-merged` means the merge won, so report that rather than a hold
- Putting the pull request back to draft is no hold, since a reviewer's lift marks it ready again

## When it ends

Read `reason`, then the rows in state `left`, each with its own `reason` and `message`. Report each merge with its merge line and proof slot, per `orchestrator-output.md`.

| `reason`                     | Act                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `merged`                     | Report the merges and `release`, then run the after-merge checklist, reading `main` for each merge               |
| `needs-someone`              | Route each row reading `needsSomeone` per the next section, then run the same command again                      |
| `timeout`                    | Report each row left and why, a `held` one included, and ask before running it again                             |
| `no-pull` or `release-named` | Nothing merged, so correct the number that names nothing, or drop the release from the list for `--release`      |
| `already-released`           | Nothing merged, since a branch matched a merge a release already shipped, so name its new pull request by number |
| `several-releases`           | Put the numbers under `release.open` to the operator, since none was merged                                      |
| `release-behind`             | Read the runs under `release.failedRuns`, since the release may be missing the last merge                        |
| Any other                    | Report it with the record's `message`, and what `upgrade.notUpgraded` names where it is there                    |

Running the same command again is safe. Merged rows are skipped, a row a stopped run left on the board is cleared first, and a merge whose answer was unclear is read again before another is sent.

### A row that needs someone

Its `reason` says who.

- `standing-stale` or `standing-conflict`: send the branch's session to update it, per `### A stale refusal` in `orchestrator-output.md`
- `ci-failing`: read `failed`. A check reading `cancelled` never finished, so rerun it, and send any other to the branch's session.
  - On a Dependabot branch, which has no session, follow `## A bot pull request that goes wrong` in `orchestrator-release.md`. A stale or conflicting one goes there too.
  - `ci-not-started`: GitHub never ran the checks, so follow `## While CI cannot start`
- `not-marked-ready`: run `canon pr lift <number>`, since every gate reads clear
- `page-markup`: have the branch's session take the text under `markup` out of the body, or put it in a code span
- `merge-unclear`: read the pull request on GitHub before running anything again

### A row held on a full run

A project can name one workflow whose whole run a merge needs. Canon starts none, so this session does once the reviews and the checks are clear.

- `full-run-missing`: run the command under `next`, for the row next to merge alone, since a rebase owes another. Then run `canon pr lift <number>` in the background, which waits on the run.
  - GitHub lists a new run a moment late, so look again after a minute when the lift still reads missing, and start a second only if that look finds none
- `full-run-pending`: wait, since the run is going
- `full-run-failing`: send the branch's session the link under `run` on the `full-run` gate of `canon pr lift <number> --check --json`
- `full-run-misconfigured`: have the table fixed per `message`, and give the operator that pull request to merge on GitHub, since the gate holds it too
- A `rerun` link on a lift or a merge means the run failed first, so name it in the merge line

### The release

`release.reason` says what became of it, and a release that is not there is no failure.

- `not-asked` names the open release, so offer it to the operator as its own merge
- `no-release` means none was open once the last merge's runs had ended. Only release-please is recognized, so report another tool's release as one to merge by hand.
- A stale release has no session behind it, so refresh its branch per `orchestrator-release.md`
- After a merged one, run that file's `## After the merge`

## While CI cannot start

`ci-not-started` means GitHub failed the checks without running them, as when a private repository runs out of included minutes. Nothing on the branch is broken, so send it to no session as a fix. Each entry under `failed` carries GitHub's reason as `message`.

- Put that reason to the operator once for every pull request it holds, since only they can clear the account
- Keep the builds and reviews moving, since neither needs CI
- Have each branch's session run the project's full check on its own machine at the head, and report the command and its result. Nothing else vouches for the change.

### Merging with no CI result

The operator decides this for one pull request at a time, after its reviews close and its local check passes. A grant naming a wave does not cover it, and `--when-ready` refuses the flag.

```bash
canon pr lift <number> --allow-ci-not-started --json
canon pr merge <number> --allow-ci-not-started --json
```

- `ci-failing` under the flag means a check ran and failed, now or on an earlier attempt, or one has not passed yet. Read `failed` and treat it as any other failure.
- `not-mergeable` means the base requires a check that never started, so GitHub holds the merge itself. Tell the operator to wait for new minutes or raise the spending limit, then rerun the jobs.
- Only the operator may change the base's rules, and no session does it for them
