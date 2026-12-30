---
title: Orchestrator poll lines
description: Which poll lines end a wait, what CODE-CLOSED and HELD mean, and where each routes
---

Read this when the poll exits on a line the routing block in `orchestrator-poll.md` does not cover, or to learn why a wake carried nothing to act on.

# Poll lines

A `--wait` run ends on a line that routes to an act and holds every other line for the next exit, since a wake over a line nobody acts on costs a turn over the whole context.

## What ends a wait

This is the list without `--reported`.

- `READY`, `CONFLICT`, `STALE`, `OVERLAP`, `EVIDENCE`, `UI-CLOSED`, `CODE-CLOSED`, and `UNMATCHED` end it
- A `poll:` line is reported as it always was, a failed read holding to the cap rather than ending the wait
- `OPENED`, `SEEN`, `MOVED`, `REBASED`, `RESPONSE`, `STALLED`, `UI-OPEN`, `UI-STALE`, and `GONE` are held, printed with the next exit, and printed at the cap when nothing actionable came
- A held line is already in the baseline, so it waits in `.canon/tmp/pr/poll/held.txt` until a run prints it, which a wait stopped early still honors, and the run with no `--wait` prints every line
- `HELD      <n> line(s) above ended no wait` closes an exit that carried held lines, and it asks nothing

## What ends a reported wait

`canon pr poll --wait 3600 --reported` ends on four lines, the ones no session owes a message for.

- `STALLED` is an open review nobody answered for two hours, so whoever owed the message is gone
- `CONFLICT` comes from a merge elsewhere, and `OVERLAP` needs a merge order only this session sets
- `UNMATCHED` is a comment under a heading nobody recognizes, so no session claims it

### Why it holds the rest

Every other line prints at the cap with the `HELD` count.

- `CODE-CLOSED`, `UI-CLOSED`, `UI-OPEN`, and `READY` repeat the reviewer's message
- `OPENED`, `EVIDENCE`, `MOVED`, `REBASED`, and `RESPONSE` repeat the builder's work, which it announces or takes to its reviewer
- `STALE` and `UI-STALE` wait on the builder, which rebases off its own standing wait. Each merge in a wave would otherwise wake this session once per open pull request.
- `SEEN` and `GONE` ask for a report and a sweep, which the cap still brings
- A message that never came, from a reviewer that died or a pull request nobody announced, is seen at the cap, up to an hour late

## Reading a held line

A held line routes by its own rule in the block, a wake later than the pass that posted it.

- A held line waits at most the wait's cap by choice, since the worker's message reaches the reviewer and the controller reaches the rest, and `held.txt` keeps it until printed
- An `OPENED` with no live reviewer waits for the next exit, at most the wait cap, since the poll reads no roster.
  - The worker's announcement already starts the code reviewer, and the UI reviewer waits for the code close
- A `MOVED` waits the same way, since the re-review request comes from the worker's message

## CODE-CLOSED

`CODE-CLOSED #<number> at <head>` prints when a pull request's code review moves to closed, once for each close. A first sighting prints `SEEN` rather than this line.

The UI review and the film both start here. The code reviewer's close message brings the same news sooner, so act on whichever arrives first and read the other as a repeat.

- On a pull request deferred behind an `OVERLAP`, start neither until it is next, per `### Deferred behind an OVERLAP` in `orchestrator-review-dispatch.md`
- When the evidence record counts a drivable box, message the worker to film, unless a reel already names the head
- Then launch its UI reviewer under `## The UI reviewer` in `orchestrator-review-dispatch.md`, unless one was already launched
- When a checklist first counts a drivable box after the close, take both steps on the `EVIDENCE` or `MOVED` line that brought it, unless its push reopened the code review
- Otherwise report it and stop, since a close with nothing owed needs no act
