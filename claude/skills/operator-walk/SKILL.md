---
name: operator-walk
description: Writes the operator's hand steps to one file, then walks it one step per turn, marking each from a read-only check. Use when a plan leaves console or terminal steps to the operator, or when asked to "walk me through it". Do NOT use to set up a deploy, which is `deploy-app`.
metadata:
  family: answer
---

# Operator walk

A list of hand steps said one message at a time lives only in the chat. Steps get swapped, a setting lost to an outage goes unnoticed, and nobody can say what is left. This skill writes the whole list to a file first, then walks it one step per turn, marking each step from a check rather than from memory.

Read `${CLAUDE_SKILL_DIR}/references/walk-file.md` before Step 1, for the step table, its states, and the fields each step carries.

## Steps

1. Write the walk file before saying any step.
   - Find the file at `.canon/tmp/<slug>/walk.md` at the main worktree root first, taking `<slug>` from the plan's filename, or a kebab slug naming the walk when no plan names the steps
   - When it exists, read it and the log its `Questions kept at:` line points at, then open on the first step neither `done` nor `skipped`, writing nothing, since a fresh write erases every mark
   - Otherwise take the steps from the plan the session runs under, gathering every one its sections leave to the operator, or from the ask
   - Fetch the vendor's current page for each third-party console step through `search-craft` before writing it, recording the page and date on its `**Source:**` field
   - Write each console step in the shape the reference fixes, with every value the session decides typed into its field table and each field no live screen confirmed marked
   - Sort each step by who can run it. The session's share is a terminal step needing no secret value and no interactive login, state-changing ones included, and the rest is the operator's.
   - Write it at that path, which outlives the worktree and stays out of every records push, routed as `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md` states
   - Give the operator the file's path and the step count
   - Offer once to keep the questions they ask and your answers, at a path they name or in the file's own `## Questions` section when they name none
   - Write the pick, or `declined`, on the `Questions kept at:` line before going to Step 2
   - Offer once to run the session's share, naming those steps, and write the pick on the `Session steps:` line
   - Skip both offers on a resumed walk, whose lines already hold the picks
2. Walk one step per turn.
   - Set the step to `next` in the file, then say it in the shape the file holds it, with each command in its own fenced block
   - Wait for the operator's reply before the next step
   - Run a `session` step yourself on its turn when the `Session steps:` line reads `yes`, then its read-only check, and say what ran and what the check read
   - Hand a `session` step back when a permission refuses its command or it prompts for a credential, rewriting its `Where` to `terminal` and never typing the value or trying another route
   - Run the step's read-only check on the reply, and mark it `done` only when the check passes. Mark `done, by the operator's word` where the step has no check.
   - Re-read a console step's `**Source:**` page when the operator's screen differs, and rewrite the step and its read date from it before proposing a fix, the only time a resumed walk fetches again
   - Ask for a screenshot only when that re-read page still differs from the operator's screen, or the source lists no fields for a form, then rewrite the step in the file from it before saying it again
   - Follow the step's `If it differs` path when the check fails or the operator reports something else, and mark it `blocked` with what it waits on when that path does not clear it
   - Go past a `blocked` step only to a later step that needs nothing it produces, and go to Step 3 when none is left
   - Mark a step `skipped` with its reason only on the operator's word
3. Close the walk.
   - Say which steps are `blocked` or unreached, with what each waits on, and the file's path
   - Leave the file in place, since a later session resumes from it

## The turn

Each turn carries one step and is read top to bottom, often in a hurry.

- Open the turn on a hold, ahead of the step, whenever the operator must not do something yet, such as merging or deleting the old setting
- Ask one open question per turn, since a bare yes to two questions answers neither
- Say to clear the terminal or close the tab showing a secret before any step that asks for a screenshot
- Keep a step's own output out of the turn when it printed a secret, and say only what it showed

## The file

The file is the record, and the chat is only where it is read aloud.

- Edit the file before saying a reordered, added, or changed step, so the chat never runs ahead of the record
- Write into the file only what a later session needs to resume, never a secret value, per `walk-file.md`
- Run nothing as a check that changes state. A check reads, and a change is a step the operator runs or handed over at Step 1.

### The question log

A question the operator asks between steps is answered once, so the log keeps it where a later session can read it back.

- Write each question and your answer to the place the `Questions kept at:` line names, before the turn that answers it ends, unless the line reads `declined`
- Route a log path under the repository the way the walk file is routed, since a plain `Edit` there can land in the worktree copy
- When a write to a path outside the repository is refused, say so in that turn and append the entry to the walk file's `## Questions` section instead, so the answer is not lost
- Name where a secret went in an answer that touches one, never the value
