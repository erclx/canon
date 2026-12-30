---
title: New product steps
description: The steps from a settled decision to build something new up to its repository, the owner and home of each, the two fixed places in the order, and how the session offers the next one
---

# New product steps

Read once a track settles on building something new that will live in its own repository. A track that settles on an existing tool, or on a change to this project, never opens this file.

## The steps

Offer them in this order. The files sit in the track folder, and the pages sit in the track's own board project, per `groundwork-board.md`. The prototype alone sits in the product's project.

| Step                      | Owner                   | File in the track    | Board page                                             |
| ------------------------- | ----------------------- | -------------------- | ------------------------------------------------------ |
| Requirements and features | This session            | `05-requirements.md` | `requirements`                                         |
| Name                      | This session            | `04-picks.md`        | None                                                   |
| Logo                      | `canon:design-identity` | `04-picks.md`        | `q<n>-logo`                                            |
| Look and prototype        | `canon:design-pick`     | `04-picks.md`        | `q<n>-look`, then `prototype` in the product's project |
| Stack, tests, and release | A second track          | Its own folder       | Its own project                                        |
| Repository                | `canon:target-scaffold` | None                 | None                                                   |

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

Both skills assume the product lives in the current repository, which this one does not. Hold them to the track on the way in and on the way out.

- Take the signal from the track's requirements and earlier picks, never from this repository's `canon/` records, `CLAUDE.md`, or stylesheet
- Draw no current-state arm from this repository's logo or screens, so arms start at `1`
- Once a pick is final, lock its frame on the board and record it in `04-picks.md`
- Skip every later step that writes into this repository, and list it in the kickoff note as work for the new one

Check the prototype against the feature list before asking for the pick, and name every feature it does not show.

### The prototype's home

Draw the prototype in the product's own project under `Prototypes`, on the board this track uses, per `${CLAUDE_SKILL_DIR}/../design-pick/references/prototype/home.md`. The product's repository does not exist yet, so its board does not either.

- Record the project in `04-picks.md`, and rename it with `frameboard project rename` if the product's name changes later
- Say in the kickoff note to copy it onto the new repository's board before its first change there, as a move in `home.md` does, giving the old project's absolute path

### Stack, tests, and release

Run `canon tooling list --json` first. Skip this step when a stack whose `scaffold` is `true` fits the product, and open a second track only when none does.

### Repository

Settle the parent folder with the operator first, and check that `git -C <parent> rev-parse --show-toplevel` fails there. Inside a work tree the scaffold starts no repository of its own.

- Invoke `canon:target-scaffold` with the absolute path `<parent>/<name>` as its target, never the name alone, which lands under the current folder
- Point its kickoff note back at this track by absolute path
- Name in that note the prototype's project to copy, and the requirements file the track recorded, whether its own draft or the operator's

Keep the track open until this step ends or the operator stops short of it, since `06-decision.md` closes it.
