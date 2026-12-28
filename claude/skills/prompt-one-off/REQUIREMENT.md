---
name: prompt-one-off
description: Why taking one task from an idea to a reviewed draft is a saved prompt, and the prompt-only bound it keeps
---

# Prompt one off requirement

## Gap

Without this prompt, a single task that needs a plan, a build, and a review has no short way in unless an orchestrator runs it. The user writes a long prompt by hand each time, and a part they forget goes missing from the run. The session then builds before anyone agreed to the plan, or other sessions never learn the task is under way.

## Must

- The sent prompt asks for a plan in plain words, with the user's own choices in it, and a wait for their yes before anything is built
- After the yes, the task is on the board and marked as in flight, or a running orchestrator is told instead
- The work ends as a draft pull request a reviewer has settled, with the user's go to start that reviewer
- An ask that is really several tasks, or that shares files with other work, comes back to the user unplanned

## Must not

- Carry steps, guards, or command lines in the body, since the skills the session loads hold them
- Repeat how the reviewer is started and settled, since `prompt-ship-with-reviewer` holds it once
- Merge, or let anything but the user typing its name start it

## Out of scope

- Shipping work a session already built, which `prompt-ship-with-reviewer` owns
- Several tasks at once, which `role-orchestrator` owns
