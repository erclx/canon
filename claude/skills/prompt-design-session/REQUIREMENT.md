---
name: prompt-design-session
description: Why the design session launch is a saved prompt, and the prompt-only bound it keeps
---

# Prompt design session requirement

## Gap

Without this prompt, the operator retypes the ask for a design talk session with a judge, and has to say each time whether the topic takes an app drive or a sketch round.

## Must

- The sent prompt asks the orchestrator for a design talk session with a judge beside it, on the topic in the argument
- A topic naming the running app, a release, or feedback reads as an app drive, and a feature or an idea as a sketch round

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill
- Restate how the orchestrator launches either session

## Out of scope

- Running the drive or the sketch round, which `app-drive` and `design-pick` own
