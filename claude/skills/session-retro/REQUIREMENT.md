---
name: session-retro
description: Why a retro suggests two changes at most and usually none, and where filing stays
---

# Session retro requirement

## Gap

Without this skill, a session asked what is worth filing lists every bit of friction it can find and offers to file all of it. Small problems seen once become tasks, and each task costs a plan, a build, and a review that the problem never did.

The session also files a repeat of an open issue as new, sends project friction to the toolkit, and leaves the operator a long list to sort.

## Must

- Say in one line that there is nothing to file, and ask nothing, when the work went fine or no problem passes the tests
- Suggest a change only for a problem Canon caused that repeated or did real damage, with a fix that costs less than living with it
- Suggest two changes at most, follow-ups included, with one question that offers filing none
  - When the session's controller asks for a wave's retro, send it two findings at most and two more marked as seen once, and ask and file nothing
- Match each problem against the open feedback issues through the CLI, so a repeat becomes a follow-up, and say so when the match did not run
  - Match against the open rows too when the CLI's `route` reads `board` or `checkout`
- File only the operator's picks, one record each, through `canon-feedback`, or through `task-create` when the CLI's `route` reads `board`
  - Strip project names on a public route, and keep them on `checkout`, which writes nothing public

## Must not

- Show or count what was dropped
- Run on its own, at a handoff, or at a compaction
  - Only the operator invokes it, or the session's controller passing on the operator's `prompt-wave-retro`
  - A review weighs whether that still earns a catalog entry
- Probe the project or toolkit surfaces to find or enrich a problem, or read the board past the open rows the verb lists
- Post an issue or a comment itself, or write a row itself

## Out of scope

- Collecting and merging the findings of a whole wave, which `prompt-wave-retro` owns
- Building and sending one report, which `canon-feedback` owns
- Placing a project row on the board, which `task-create` owns
- Draining the toolkit's feedback queue, which the toolkit's maintainers do
