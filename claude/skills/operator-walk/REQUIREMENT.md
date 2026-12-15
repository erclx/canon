---
name: operator-walk
description: Why steps the operator runs by hand are written to one file before the first is said, and why a check rather than the operator's memory marks each one done
---

# Operator walk requirement

## Gap

Without this skill, a session walking the operator through hand steps says them one message at a time, and the list lives only in the chat. Two steps run in the wrong order, and a setting lost to an outage goes unnoticed because the operator said it was done. Nobody can tell which steps are left, and a later session has nothing to resume from.

Each turn also mixes a hold with the next step and asks two things at once, so a hold placed at the end is read after the action it held, and a bare yes answers neither question. A secret left in a terminal reaches a screenshot, and a question the operator asks between steps is answered in the chat alone, so a later session asks it again.

A console step written from recall rather than the vendor's current page sends the operator to a screen that has moved, and a fix proposed from the same recall diagnoses the wrong thing. A form step says to name a thing and gives no name, so the operator stops to ask, and runs by hand terminal steps the session could run.

## Must

- Every hand step is in one file at the main worktree root before the first is said, holding no secret value, and the file changes before the chat says a reordered or added step
  - The file records whether the operator handed the session its terminal steps, and the session runs no other
- Each step carries the exact action ready to copy, what the operator should see, what to do when it differs, and how it is checked
  - A console step also names the dated vendor page it came from, read again before a fix for a screen that differs
  - A form step carries every field and its value in a table, marking a field no live screen confirmed
- Each step reads `done`, `skipped`, or `blocked` from its read-only check where one exists, and says when the operator's word marked it instead
- A turn carries one step and one open question, opening on any hold, and a step asking for a screenshot clears the screen first
  - A screenshot is asked for only on a mismatch the re-read page leaves, or a form the source lists no fields for
- The operator's questions and answers are kept where they name, or in the walk file, and a resumed walk reads them back from the file's pointer

## Must not

- Run a check that changes state, or a step the operator has not handed over, since the operator decides who acts
- Trigger on anything but steps left to the operator, since `role-worker`'s talk clause, a planner, or an app drive loads it by its description rather than its author by name

## Out of scope

- Setting up a deploy and its host project, which `deploy-app` owns
- Teaching a subject so it sticks, which `teach-craft` owns
- Writing an operator's answer to a plan question, which `role-worker` owns
