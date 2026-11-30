---
title: Rule rounds
description: When a design-pick decision is a rule many surfaces follow rather than one surface, the three cases each arm draws beside its widths, the case frame names and layout, the short window's height, and the fixed-pixel question the judge asks
---

# Rule rounds

Read in Step 1 when the decision is a rule, before Step 2 adds the first frame. `widths.md` beside this file varies width alone, and one example at every width still hides the cases a rule exists to govern. A dialog rule drawn on one dialog can pass every read and still pin a small confirm high or run a tall dialog past its window once built.

## What makes a decision a rule

A decision is a rule when its answer is applied to many surfaces or many contents at once, rather than settling one page.

- A rule: where every dialog rests, how every toast stacks, how every table truncates a long cell, the spacing every card list takes
- Not a rule: one page's callout, one hero, a logo, a palette. These draw exactly as `widths.md` states, with no case frames.
- Say in the run's output that the round is a rule round and name the rule in one line, so a reader can correct the reading before the frames are drawn

## The three cases

Draw each arm's default case at every width `widths.md` resolves, then the three cases below at the widest of those widths alone. An arm costs its widths plus three frames.

| Case       | What it holds                                                              |
| ---------- | -------------------------------------------------------------------------- |
| `smallest` | The least content the rule governs, such as a one-line confirm             |
| `largest`  | The most content the rule governs, such as a dialog taller than its window |
| `short`    | The default case in a short window, at the height below                    |

Three rules hold what each case draws.

- Take each case's content from the surface the rule governs, never a placeholder, since the smallest and largest real contents are what the rule must hold
- Hold every case's content alike across the arms, so a case frame varies the rule and nothing else
- Draw the case frames whatever the arm's default case looks like, since the case is where an arm that reads well on one example fails

### The short window's height

The short window takes 720px, the shortest height among the leading rows of [StatCounter's desktop table](https://gs.statcounter.com/screen-resolution-stats/desktop/worldwide) whose width holds a 1280 frame.

- The October 2026 worldwide table's top five rows are 1920x1080, 1536x864, 800x600, 1366x768, and 1280x720
- The 800x600 row is passed over, since a screen 800 wide cannot show the widest frame a round draws
- The frame draws at the screen height, and a browser's own chrome makes a real window shorter still, so a rule failing at 720 fails sooner in use

## Names and layout

A case frame keeps the `arm-<id>` lead every reader of a round resolves, and puts the case between the id and the width.

| Frame        | Name                   |
| ------------ | ---------------------- |
| Default case | `arm-<id>-<px>`        |
| A case frame | `arm-<id>-<case>-<px>` |

`<case>` is `smallest`, `largest`, or `short`, so the short window at the fallback desktop width is `arm-2-short-1280`. The judge drops the case with the width when it names a pick, so every frame of an arm reads as that arm.

- Add a case frame the way Step 2 adds any arm frame, with `--device on --scroll`
- Add the short window with `--height 720` beside those flags, since `--scroll` alone holds the reference height of the width
- Stack the case frames down the arm's desktop column, in the order of the table above, each 80px below the bottom edge of the frame above, starting 80px below the default case's row
- Label each case frame inside it with its arm id, cost, reference, and its case, since the composite draws no captions

## The fixed-pixel question

A rule arm resting on a fixed pixel value, such as 120px from the top, is checked against `canon/DESIGN.md` before it reaches the operator.

- Name each fixed value an arm sets in its label, beside the record line that backs it, or `no record line`
- Send the round to the judge, or ask the operator with no judge, naming each value no line backs as a question rather than a settled part of the arm
- A value the smallest or largest case breaks is a correction to the arm, carried into Step 5 as any correction is
