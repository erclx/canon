---
name: prompt-ship-with-reviewer
description: Why shipping with a reviewer and no orchestrator is a saved prompt, and the prompt-only bound it keeps
---

# Prompt ship with reviewer requirement

## Gap

Only an orchestrator starts a reviewer, so work one session builds alone ships with nobody reading it. The user then writes a reviewer prompt by hand, pastes it into a new session, and has to know the id that session reports to. A prompt written by hand also tells the reviewer where to look, which costs the review its independence.

A reviewer started in the background can stop on a usage limit before it posts anything. A session left to itself starts another, which stops the same way.

## Must

- The sent prompt gives the building session the user's go to start the reviewers itself and to be their controller
- The reviewer learns what the user asked for when no plan holds it, in the user's words
- When the user says "by hand", they get each reviewer's prompt to paste and the model to pick, and none is started
- When a reviewer stops before it posts, no second one starts, and the user hears why and gets its prompt to paste
- The user hears only choices that are theirs, a review stuck after three rounds, and the result

## Must not

- Carry steps, guards, or command lines in the body, since the dispatch runbooks it names hold them
- Tell the reviewer what to look for, or pass on the builder's view of the work
- Merge, or let anything but the user typing its name start it

## Out of scope

- Work split over several sessions, waiting on other work, or sharing files with it, which `role-orchestrator` owns
- The review and the answer to it, which `review-pr` and `review-address` own
