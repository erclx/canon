---
name: prompt-wave-retro
description: Why a wave takes one retro across its sessions, and what keeps it to one question and no unpicked report
---

# Prompt wave retro requirement

## Gap

A retro reads only the session it runs in. Without this skill, the operator types the same request into every session of a wave and answers a question in each.

Two sessions that hit the same problem then file it twice, since neither sees the other's list. A problem each of them saw only once is dropped by both, though it happened twice in the wave.

## Must

- The operator asks once, in the session that ran the wave, and answers one question
- Every live session that worked in the wave is asked at once, and one that never answers or has already closed is named rather than waited on or dropped
- A finding several sessions share appears once, with each of them named
  - A problem two sessions each saw once reaches the operator, and one a single session saw once does not
- A finding an open issue or row covers goes out as a follow-up on it
- Each filed link is listed once with one plain line, and each session with a finding hears whether it was filed, joined, dropped, or late

## Must not

- Start on anything but the operator typing its name
- File a finding the operator did not pick, or name a project or a session in a public report
- Wake a session that did no work in the wave
- Read the log of a closed session, other than a builder whose pull request went badly
- Restate the tests a finding passes, or let a problem seen once take the place of one that passed them all

## Out of scope

- Judging one session's own work and the filing routes, which `session-retro` owns
- Building and sending a report, which `canon-feedback` owns
- Carrying a message to a session, which `session-relay` owns
