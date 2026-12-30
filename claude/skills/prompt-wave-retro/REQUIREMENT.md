---
name: prompt-wave-retro
description: Why a wave takes one retro across its sessions, and what keeps it to one question and no unpicked report
---

# Prompt wave retro requirement

## Gap

A retro reads only the session it runs in. Without this skill, the operator types the same request into every session of a wave and answers a question in each.

Two sessions that hit the same problem then file it twice, since neither sees the other's list. The orchestrator, which ran the wave, never learns what the others found.

## Must

- The operator asks once, in the session that ran the wave, and answers one question
- Every live session that worked in the wave is asked at once, and one that never answers is named rather than waited on for good
- A finding several sessions share appears once, with each of them named
- A finding an open issue or row covers goes out as a follow-up on it
- Each filed link is listed once with one plain line, and each session with a finding hears whether it was filed, joined, or dropped

## Must not

- Start on anything but the operator typing its name
- File a finding the operator did not pick, or name a project or a session in a public report
- Wake a session that did no work in the wave
- Read the log of a closed session whose pull request went well
- Restate the tests a finding passes, or raise the limit of two per session

## Out of scope

- Judging one session's own work and the filing routes, which `session-retro` owns
- Building and sending a report, which `canon-feedback` owns
- Carrying a message to a session, which `session-relay` owns
