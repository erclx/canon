---
title: New product steps
description: The steps from a settled decision to build something new up to its repository, the owner and home of each, the two fixed places in the order, and how the session offers the next one
---

# New product steps

Read once a track settles on building something new that will live in its own repository. A track that settles on an existing tool, or on a change to this project, never opens this file.

## The steps

Offer them in this order. The files sit in the track folder, and the pages sit in the track's own board project, per `groundwork-board.md`.

| Step                      | Owner                   | File in the track    | Board page                    |
| ------------------------- | ----------------------- | -------------------- | ----------------------------- |
| Requirements and features | This session            | `05-requirements.md` | `requirements`                |
| Name                      | This session            | `04-picks.md`        | None                          |
| Logo                      | `canon:design-identity` | `04-picks.md`        | `q<n>-logo`                   |
| Look and prototype        | `canon:design-pick`     | `04-picks.md`        | `q<n>-look`, then `prototype` |
| Stack, tests, and release | A second track          | Its own folder       | Its own project               |
| Repository                | `canon:target-scaffold` | None                 | None                          |

Take the next free topic number when the track already uses `04` or `05`. Without a board, the files alone hold the results.

## Offering the next step

As each step ends, name the next one, what it needs from the operator, and where its result will land. Then ask whether to run it, skip it, or move it.

- Offer one step at a time, and offer requirements as soon as the track settles
- Take a skip or a move at the operator's word, without arguing for the step or offering it again
- Record each skip in `04-picks.md`, so a resumed session offers the step after it
- Where nobody can answer, name the next step in the output and stop there

### The two fixed places

Two places in the order hold whatever else moves.

- Requirements come before the prototype, since the operator agrees to what the prototype shows and a feature missing from it reads as left out
- A name comes before the repository, since the folder name becomes the package name

When a skip or a move would break one, say which and offer the missing step first. Every other step is free to move or drop, so a command-line tool can go from its name straight to its repository.

## What each step does

### Requirements and features

Draft the problem, the goals, the non-goals, and the features of the first version. Shape it per `${CLAUDE_SKILL_DIR}/../write-doc/references/requirements.md`, with the features under their own heading.

- It stays a draft in the track until the repository exists, since a track writes no tracked file
- When the operator already has requirements, read them, record their path in `04-picks.md`, and draft nothing

### Name

Check each candidate everywhere the product will be published, such as a package registry, a code host, a store, or a domain, before asking the operator to pick.

- Say which places were checked, and which could not be
- Report a taken name at this step, before any repository carries it

### Logo, look, and prototype

Stop each skill once its pick is final and recorded. The steps after the pick write into the current repository, which is not the new product's, so the kickoff note lists them as work left for the new one.

Check the prototype against the feature list before asking for the pick, and name every feature it does not show.

### Stack, tests, and release

Run `canon tooling list --json` first. Skip this step when a stack whose `scaffold` is `true` fits the product, and open a second track only when none does.

### Repository

Invoke `canon:target-scaffold` with the picked name. Its kickoff note points back at this track by absolute path, and names `05-requirements.md` as what fills the new project's requirements record.

Keep the track open until this step ends or the operator stops short of it, since `06-decision.md` closes it.
