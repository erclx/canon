---
title: Control states
description: The states a design-pick arm draws when it adds or changes a control, the one strip that holds them side by side, the test that holds a round when two states look alike, and how a state left out is named
---

# Control states

Read in Step 2 when an arm adds or changes a control, such as a switch, a button, or a toggle. A control picked from its resting look alone can be misread the moment it is used. A switch just turned off still has the pointer on it, and its hover look can read as on.

Read `${CLAUDE_SKILL_DIR}/../ui-craft/references/ready-made-parts.md` before drawing the first arm of a control. It names the shadcn component a common part starts from, whose states fill most of the list below, and when the project's own part wins instead.

## The states

Draw each state the control has, in this order. [Nielsen Norman Group](https://www.nngroup.com/articles/button-states-communicate-interaction/) names enabled, disabled, hover, loading, and selected as states a control must tell apart, and cancelled and failed come from work a person can stop or that can break.

| State                      | What it shows                                                       |
| -------------------------- | ------------------------------------------------------------------- |
| Off                        | At rest and ready, which for a button is its plain look             |
| Off with the pointer on it | The look just after a click turned it off, before the pointer moves |
| Busy                       | The work the click started is still running                         |
| Cancelled                  | The person stopped the work                                         |
| Failed                     | The work ended in an error                                          |
| On                         | The control is on, or the work finished                             |
| Unavailable                | The control cannot be used now                                      |

Draw only the states this control can reach. A control that saves at once has no busy, cancelled, or failed look, so never invent one to fill the list.

## The strip

Put the states side by side in one frame per arm, so the operator compares them without clicking.

- Draw it at the widest width the round draws, and at another only where the states look different there
- Name it `arm-<id>-states-<px>`, with no device, fitted per `drawing.md` beside this file, and give each changed control a row of its own
- Start it at the arm's widest column, 80px below the lowest bottom edge of the arm's group, and pass it in the arm's section

The strip has to show on a still what a live control shows in use.

- Caption each state outside the control, and write the pointer's look into the markup, since a still cannot hover
- Draw the strip for arm `0` too where the control ships already

### One strip for the round

Draw one strip where every arm carries the same new control, since a copy per arm shows nothing more. It belongs to no arm, so it takes a name and a place of its own.

- Name it `states-<k>-<px>`, `<k>` being the round's number, and wrap it in a section named `states-<k>`
- Place it at the first arm's x, below the round's arms, spaced as a later round is per `## Spacing from section boxes` in `sections.md`, so its box clears theirs
- Read a selection on it as no answer, since it stands for no arm

## Telling them apart

Look at the captured strip with the captions ignored, and name each state from the control alone. Two states that need a caption to tell apart hold the round.

- Fix the arm and capture again before the round goes to the judge or the operator
- Leave a shipped control in arm `0` as it is and name the two states beside the link, since the baseline is what the operator compares against

## Naming what is left out

Name each state left out and why, such as `no busy: it saves at once`, in the message to the judge and beside the link to the operator. A state nobody mentions reads as one that was checked.
