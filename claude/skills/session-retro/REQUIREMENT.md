---
name: session-retro
description: Why a session's toolkit friction is sorted by a fixed filter before anything is filed, and where filing stays
---

# Session retro requirement

## Gap

Without this skill, deciding what a session's friction is worth filing is rebuilt by hand each time. The operator asks in several wordings, and the session re-argues the same filter in prose, asking whether a cost was observed, whether the toolkit or the project caused it, whether it is already filed, and whether it was a slip.

A session asked for candidates lists volume over value, files a repeat of an open issue as new, or sends project friction to the toolkit.

## Must

- Propose only a candidate passing the six fixed tests, showing every dropped one with the test that dropped it, and propose nothing when the session holds no toolkit friction
- Match each candidate against the open feedback issues through the CLI, so a repeat becomes a follow-up, and say so when the match did not run
- Match against the open rows `canon tasks list --json` lists too when the CLI's `route` reads `board`, or `checkout`, where the operator asked for the toolkit board on this machine
- Sort survivors by a cost floor rather than a count, offering each one that clears it as its own report and the rest as one digest, and ask about every survivor
- File only the operator's picks, one record each, through `canon-feedback`, or through `task-create` when the CLI's `route` reads `board`
  - Strip project names on a public route, and keep them on `checkout`, which writes nothing public

## Must not

- Run on its own, at a handoff, or at a compaction. Only the operator invokes it, so nothing else ever does, and a review weighs whether that still earns a catalog entry.
- Probe the project or toolkit surfaces to find or enrich a candidate, or read the board past the open rows the verb lists
- Post an issue or a comment itself, or write a row itself

## Out of scope

- Building and sending one report, which `canon-feedback` owns
- Placing a project row on the board, which `task-create` owns
- Draining the toolkit's feedback queue, which the toolkit's maintainers do
