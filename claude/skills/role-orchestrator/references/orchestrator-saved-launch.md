---
title: Orchestrator saved launch
description: The layout of `.canon/dispatch/launch.md`, being where each role runs, the most rows a wave holds, and the lines every prompt carries, what each part means, and the calls that bring queued and background prompts up to date after a change or a merge
---

Read this to write `.canon/dispatch/launch.md` or to act on a change to it. Which route wins for a row, and what a spoken change covers, stay in `orchestrator-hand-launch.md`.

# Saved launch

## The file

The file holds two short lists, one for where each role runs and one for the lines every prompt carries. A `## Waves` section between them is optional.

```markdown
# Launch

## Where each role runs

- **Builders:** by hand
- **Planner:** background, kept open
- **Code reviewer:** background, shared by the wave
- **UI reviewer:** background, shared by the wave, sonnet at medium
- **Review fixer:** by hand

## Waves

At most 5 rows per wave.

## In every prompt

- If a permission check refuses a command, send the controller the exact command rather than working around it.
- **Builders:** Do not wait on the macOS tests.
- **Judge:** Open every frame at both widths.
```

A file holding four plain lines and no heading, such as `Builders: by hand`, is the older shape. It means the same and adds no line to a prompt. Move it to the two lists the next time the operator asks for a change to it.

## Where each role runs

Each item opens on `by hand` or `background`. After a comma it can say what stays open, and after another which model the role runs on.

- `shared by the wave` gives either reviewer one session per wave, per `orchestrator-reviewer-launch.md`. Without it each pull request takes its own.
- `kept open` sends every later row to one planner the operator can talk to, per `orchestrator-planner-reuse.md`. Asking for "one planner I can talk to, from now on" saves it.
- `sonnet at medium` sets the model and effort for every launch of the role, which `## Pick the model` in `orchestrator-dispatch.md` honors. Add `on a heavy plan` to bind one plan weight alone.
- Without a model, the role takes that section's own test. A role with a saved model and no stated route takes `background`, the default.

## Waves

The line sets the most rows `canon tasks waves` puts in one wave, on every split from then on. Write it when the operator names a size for every wave, since no command writes it. A size for one split is `--most <n>`, which wins over the saved line.

- Keep it a plain line in the form above, with only the number changed. An older `canon` refuses the whole file over a list item there.
- The verb refuses `malformed-launch` on any other text under the heading, or on this line outside it, and names the line
- With a limit set, a split uses the fewest waves that fit rather than the count the board numbers

## In every prompt

Save a wish here when the operator wants it in every prompt from now on, rather than passing it as `--line` on each row. An item reaches every role unless it opens on one of the six role names, being the five above and `Judge`, and a colon. Then it reaches that role alone, and the prompt leaves the name out.

- Write each wish as one list item on one line. The verbs refuse `malformed-launch` on a paragraph, a nested item, or a code fence under the heading, and name the line.
- They refuse a list item anywhere else in the file unless it says where a role runs, since a misspelled heading would otherwise drop the whole list
- A name that is none of the six, such as `**Note:**`, goes to every role as written
- Keep out what one task needs, which is a `--line` on its row, and anything a role's own skill already states

## After a change

A change to the list reaches a prompt through a command, never on its own.

```bash
canon dispatch prompts refresh --json
```

- Run it in the turn that changes the list. It rewrites the saved lines and the changed-files line in each queued prompt and leaves `--line` text alone.
- Read `refreshed` in the record for the rows that changed, and tell the operator which prompts now read differently
- `canon dispatch prompts add` puts the lines in a new prompt and updates the queued ones too, so pass no `--line` repeating one
- On `malformed-launch`, nothing was written. Show the operator the line the message names, and fix it on their word.
- On `malformed` at a `Saved lines:` line, somebody edited the end of that fence by hand. Undo the edit, or delete the `Saved lines:` line to keep the fence's text as typed.

Two other changes owe the same command while prompts are queued.

- After a merge, run `git fetch` and then `refresh`, so each worker prompt names the plan files `main` has changed by now. A plan it could not compare is under `driftUnread`.
- After moving a board row, run it to put the prompts back in the board's order, which it reports as `reordered`. A move alone leaves the wrong prompt first.

A session already running keeps the prompt it started on, so message it when the change matters to it. For a prompt sent to the background, add the lines as `orchestrator-launch.md` states.
