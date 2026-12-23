---
title: Control states
description: The states a design-pick arm draws when it adds or changes a control, the one strip that holds them side by side, the test that holds a round when two states look alike, and how a state left out is named
---

# Control states

Read in Step 2 when an arm adds or changes a control, such as a switch, a button, or a toggle. A control picked from its resting look alone can be misread the moment it is used. A switch just turned off still has the pointer on it, and its hover look can read as on.

## The states

Draw each state the control has, in this order. [Nielsen Norman Group](https://www.nngroup.com/articles/button-states-communicate-interaction/) names enabled, disabled, hover, loading, and selected as states a control must tell apart, and the last two outcomes come from work a person can stop or that can fail.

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
- Stack it 80px below the last frame in the arm's widest column, and pass it in the arm's section

The strip has to show on a still what a live control shows in use.

- Caption each state outside the control, and write the pointer's look into the markup, since a still cannot hover
- Draw the strip for arm `0` too where the control ships already
- Draw one strip for the round where every arm carries the same new control

## Telling them apart

Look at the captured strip with the captions ignored, and name each state from the control alone. Two states that need a caption to tell apart hold the round.

- Fix the arm and capture again before the round goes to the judge or the operator
- Leave a shipped control in arm `0` as it is and name the two states beside the link, since the baseline is what the operator compares against

## Naming what is left out

Name each state left out and why, such as `no busy: it saves at once`, in the message to the judge and beside the link to the operator. A state nobody mentions reads as one that was checked.
