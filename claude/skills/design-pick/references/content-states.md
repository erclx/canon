---
title: Content states
description: The states a surface that holds content draws on the board, being which ones a round draws on every arm, which ones wait for the winner, how a state that breaks the winner reopens the pick, and how the frames are named and placed
---

# Content states

Read before drawing a surface that a person or a system fills, such as a list, a table, a dialog, a form, or a feed. Picked at its normal look alone, it is first met empty, overfull, or broken after it is built.

Draw in two stages, so the frames stay few. The round draws only a state that could change which arm wins, and the winner alone takes the rest.

## When it applies

Most of what a round draws needs none of this, so settle that first and stop reading where it does not apply.

- A component with one look draws nothing more. Say so in one line, and list no state it lacks.
- A logo, a palette, and a page section with fixed copy draw as they do today
- A rule many surfaces follow draws the cases in `rule-rounds.md` beside this file instead
- A control alone draws the strip in `control-states.md` beside this file instead

A surface that also adds a control takes both this file and the strip. Draw each state once, so a button that is busy while the form saves sits in the strip, and the form around it is drawn only where the form changes too.

### A state or a scenario

A state is how something looks, and a scenario is a shortcut to it on a working prototype. Each saves the operator a different thing.

- Draw a state as a frame when its look is being chosen, so the options stand side by side
- Add a scenario to the prototype's bar when a case is rare or takes many clicks to reach, such as a failed save, per `prototype/versions.md` beside this file
- Add neither for something one easy click away, such as an open menu
- Do both where a rare case also has a look to choose

## Which states

Read the tables as what to check and never as a set to fill, since most surfaces reach only a few.

| State   | Name in the frame | Drawn when                                   |
| ------- | ----------------- | -------------------------------------------- |
| Empty   | `empty`           | Nothing is there yet, or nothing matches     |
| One     | `one`             | A single item reads differently from several |
| Many    | `many`            | There is enough to scroll or overflow        |
| Long    | `long`            | One name or value is too long for its place  |
| Loading | `loading`         | A person waits on it                         |
| Failed  | `failed`          | The load or the save can break               |

A person's own actions add four more.

| State            | Name in the frame | Drawn when                                           |
| ---------------- | ----------------- | ---------------------------------------------------- |
| Just changed     | `changed`         | Something was added, removed, or saved               |
| Selected         | `selected`        | One item can be chosen or is the current one         |
| Several selected | `selected-many`   | More than one can be chosen at once                  |
| Hidden           | `hidden`          | A part can be collapsed, filtered out, or turned off |

Take what each state owes from `${CLAUDE_SKILL_DIR}/../ui-craft/references/states.md`, and from `lists.md` beside it for a list a person edits.

- Check each state at the narrowest width and in both themes, since a selected row or a long name often fails in only one of them
- Draw both looks where one row holds two that differ, such as `empty` and `empty-filtered`, or `failed-load` and `failed-save`
- Name a state left out only where a reader would expect it, with the reason, such as `no loading: the list is already in memory`, in the message that hands the frames over

## In the round

Draw a state here only when it could change which arm wins, such as `many` between a grid and a table.

- Draw it on every arm alike, arm `0` included, since a state on one arm alone compares nothing
- Hold its content alike across the arms, so the frame varies the design and nothing else
- Draw none where no state could change the pick, which is common

## After the pick

Draw every other state the winner can reach, on the winner alone, before the pick is final. A pick that joins a page of other sections takes the restyle check in Step 5 of `design-pick` first, so the states are drawn once. A prototype leaves these states to still frames, so its offer, made once at the first layout pick, never waits for them.

1. Draw the states, and run `before-handoff.md` beside this file and the sideways scroll check in `widths.md` on their frames.
2. Fix a fault that leaves what won the pick unchanged, and capture again.
3. Send the frames to the judge where the run has one, as a round naming the arm they belong to, before the operator sees them.
4. Hand the set to the operator once, behind `frameboard show` on its frames, and ask whether the pick holds.

The winner owing no further state skips all four, and the pick closes as it would have.

### A state that breaks the winner

A state the arm cannot hold without losing what won it reopens the pick, whoever finds it. Never note the state and pass it.

- Name the state and what it breaks, and go back to the loop with a fresh round
- Draw that state on every arm of the new round, since it now decides the pick
- Offer each earlier arm that already holds the state, as `answering.md` beside this file states

### With a judge, or with no pick yet

A judged pick is held for one batch review, so its states are settled before that review rather than after it.

- Draw them once the judge's `clear` pick lands, or its `close call` on hold-all, and show them in the batch review in place of a question of their own
- Draw them after the operator's answer on a close call asked mid-run
- Draw them for the arm the operator names when the batch review overrules the judge, before that arm ships
- Draw them on the suggested arm, before the hand-over, where a run ends with no pick, such as an intake pass or a deferred drive finding. Say the other arms' states are undrawn.
- Draw them, look at each, and close as the run does today where no operator can answer

## How they are drawn

Each state is a frame of its own in the arm's group, with the same device and scroll flags as the arm's normal look.

- Draw at the widest width of the round, and at the phone width too where the state changes the layout there
- Use real-looking content of the right length, never filler, so `many` holds enough rows to scroll and `long` holds a name a person could have typed
- Lift a state from the running app where a drive can reach it, per `live-arms.md` beside this file, and draw it only where it cannot
- Label it inside the frame with its arm and its state, since the composite draws no captions

### Names

The state sits before the width, so the frame still reads as its arm.

| Frame                       | Name                           |
| --------------------------- | ------------------------------ |
| A pick round's arm          | `arm-<id>-<state>-<px>`        |
| A drive's option            | `<section>-<arm>-<state>-<px>` |
| A track's or item's option  | `<topic>-<arm>-<state>-<px>`   |
| A drive's row on `00-picks` | `<nn>-<state>-<px>`            |

Copy the winner's normal look alone onto a `00-next` page, under the name `drawing.md` gives it. The state frames stay on the question's page.

Never name a state `smallest`, `largest`, or `short`, which a rule round takes, `states`, which a control's strip takes, `window`, which the operator's own window takes, `page`, which a look round takes, or `compare`, which a compare frame takes. Tell the judge that a state frame names its arm, so a pick reads `arm-2` and never `arm-2-empty`.

### Place

Stack the states under the arm's normal look, one row per state in the order of the tables, each 80px below the lowest edge of the row above. Start below the control strip where the arm already has one. Then wrap the group's section again under the same name and tone, as `sections.md` beside this file states for a later frame.

Where a later round already sits below the winner, give the states a row of their own under the last round and wrap them in a section named `<arm section>-states`, such as `arm-2-states`. Continue on the page's next `-<k>` past the height limit in `drawing.md`.
