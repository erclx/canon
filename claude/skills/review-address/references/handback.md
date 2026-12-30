---
title: Hand-back addressees
description: Which reviewers a re-review request goes to after the review-address push, derived from canon pr review-state at the new head rather than from memory
---

# Hand-back addressees

Read from Step 6 of `review-address`, and from `role-worker`'s re-review bullets, once the reply posts after the push. A worker that picked its addressees from memory skipped the UI reviewer and left a UI pass behind the head with nobody driving it.

## Settle the evidence first

A review fix on a painted pull request can leave the evidence comment on an earlier head. `git-followup` re-runs `pr-evidence` on its push but continues on anything owed, so a re-review requested now can close clean and still meet a lift refusing `evidence-owed`. Read the thread once the reply posts, before any request goes out:

```bash
canon pr evidence <number> --check --json
```

Branch on the record's `reason` and `owed` rather than on the exit.

| Reading                        | Route                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `settled`                      | Nothing is owed, which a diff painting nothing always reads. Go on to the families.                  |
| `owed` lists `evidence`        | Invoke `canon:pr-evidence` with `<number>` once, then read `--check` again and route on that reading |
| `owed` lists `preview` alone   | The deploy of the new tip is still building, so go on and name `preview` owed in each request        |
| A refusal, such as `gh-failed` | Go on and name the evidence thread unread in each request, never reading the refusal as settled      |

Re-run `pr-evidence` once and never loop, since a preview still building reads owed however often the skill runs. Whatever stays owed after the second read rides in the requests below and is read again under `## On the CI wake`.

## Read the families at the new head

Read both families at the tip the push left, with no wait, since the request goes out now and the wait comes after it:

```bash
canon pr review-state <number> --json
```

Branch on each family's fields rather than on the exit, which a shell function wrapping `canon` can flatten to zero.

| Reading                                                     | Addressee                                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `review.isCovered` false                                    | The code reviewer, since the open pass or the close sits behind the new head                             |
| `ui-missing`, `review.reason` set, and no UI reviewer named | Nobody yet, since the controller starts the UI review when the code review closes                        |
| Any other `ui.isCovered` false                              | The UI reviewer, since a bound checklist owes a re-drive at the new head                                 |
| A family reading `isCovered` true                           | Nobody for that family. A close carried across the push, or `ui.isBound` false leaves nothing to drive.  |
| Both families covered                                       | Nobody. Say so in the turn, since a push both closes carried owes no pass.                               |
| A refusal, such as `gh-failed`, or no record                | Every reviewer the launch or a dispatch named, UI reviewer included, saying the review state went unread |

A family the record shows is owed but whose reviewer is unnamed, or whose sessionId resolves to no live session, goes to the controller instead, naming the family and the new head.

## What each request carries

Each request carries what was addressed, the new head, CI marked running, and the evidence reading the settle step ended on, being settled, the item still owed, or unread. The CI watch runs beside the review. Resolve each addressee from its sessionId at sending through `canon:session-relay`, never by name prefix.

- Send the UI reviewer the new head and the boxes the fixes touched, since it reads no diff and never hears the code verdict
- Read the record again before a second request after a later CI fix, since a push can uncover a family the first read found covered

## On the CI wake

Run this first on the Step 7 wake whenever the settle step ended on anything but `settled`. The deploy has had the CI run's length to finish, so the thread can settle now where it could not at the push.

- Read `canon pr evidence <number> --check --json` again, and on `owed` invoke `canon:pr-evidence` with `<number>` once and read it a last time
- Send each reviewer a request went to the reading it ended on, being settled, the item still owed, or unread
- Send it to the controller instead when no request went out, since both families read covered and an owed item would otherwise reach nobody
- Never re-run past that one invocation, since a preview still owed now holds the lift and the reading is what the controller acts on
