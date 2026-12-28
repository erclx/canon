---
title: Surface capture reference ledger
description: Sources for claude/skills/ui-craft/references/capture.md, one row per bullet
---

# Surface capture reference ledger

The rule states canon's own evidence procedure for a rendered change, so most rows are house choices naming the bug the bullet prevents. The 320 floor rests on WCAG 2.2, and each explanation the old rule carried moved into a row here.

## What a surface is

| Bullet                         | Source                                                                                                                                    | Read       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Generated pages are surfaces   | House choice: reading a generated page's markup reports nothing about how it composes, so a page nobody captured ships its layout unseen  | 2026-10-18 |
| Skip build-stripped components | House choice: the production build removes a dev-only switcher before anything renders, so a capture of it compares nothing a person sees | 2026-10-18 |

## When to capture

| Bullet                                    | Source                                                                                                                                                                                                                                                                                                                           | Read       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Preview, not dev server                   | House choice: a dev server injects overlays and skips the production build's transforms, so its frame differs from what ships                                                                                                                                                                                                    | 2026-10-18 |
| Every theme, and again                    | House choice: a defect in the dark theme passes a light-only capture, and a repair inside a shared stylesheet can cancel a rule written earlier in the same file                                                                                                                                                                 | 2026-10-18 |
| Read the capture before the pull request  | House choice: a defect visible in the worker's own capture, such as a 20px target under the 24px bullet in `pointer.md`, reached review because nobody read the frame against the checklist first, and each review round re-runs both reviews. The skill ships with the plugin, so the bullet carries a report-if-missing clause | 2026-10-23 |
| A case per added or altered state         | House choice: workers read the old rule as covering new surfaces only, so new states of captured surfaces shipped with no case and the next pull request met the same thin fixture. Proof is owed by default.                                                                                                                    | 2026-11-03 |
| States that count as visible              | House choice: a focus ring, an outline, a toast, a tooltip, a size change from server-written markup, and a state reachable only by interaction each show on a page, and workers filed them as behavior with nothing to capture                                                                                                  | 2026-11-03 |
| Pointer-only pass, headed                 | House choice: an automated run read `:focus-visible` false on a surface where a headed browser drew a ring after a plain click, so the pass runs headed, and a clean frame is not proof, since synthetic input may never reach the engine's heuristic                                                                            | 2026-11-13 |
| Exemption stated in the pull request body | House choice: the reviewer needs the path and the reason in front of them to accept it, and a line in the body is the one place both reviewers read                                                                                                                                                                              | 2026-11-03 |
| Reviewer accepts through the waiver line  | House choice: the lift reads waivers from the newest review pass alone, so only that line holds the draft mark open to a painted path with no case                                                                                                                                                                               | 2026-11-03 |
| Uncovered painted path stays in draft     | House choice: a painted path with neither a case nor a waiver is the gap the lift refuses, so the rule names the outcome a worker meets                                                                                                                                                                                          | 2026-11-03 |

## When the fixture cannot reach a state

| Bullet                                      | Source                                                                                                                                                                                         | Read       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Extend the fixture in the same branch       | House choice: a drive fixture lacking a state made a box or reel skip and close, and only the building session can add the state before the pull request opens                                 | 2026-11-03 |
| Never record the state as a skip            | House choice: a skip leaves the fixture as thin as it was, so the next pull request meets the same gap and skips again                                                                         | 2026-11-03 |
| State the setup inline with no fixture file | House choice: a project with no `[drive]` table in `canon/config/app.toml` drives the served root, so a fixture file is not owed and the setup goes on the box, as `(local only)` already does | 2026-11-03 |

## What a capture covers

| Bullet                          | Source                                                                                                                                                                                                                                                                       | Read                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Full page                       | House choice: a component captured alone shows none of the spacing, overflow, or stacking its page imposes on it                                                                                                                                                             | 2026-10-18           |
| 320 plus breakpoints            | [Understanding Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html): the criterion tests "a width equivalent to 320 CSS pixels". A 320 frame proves a frame was taken there, never that the page reflows, which `a11y.md` states.                                | 2026-10-18, WCAG 2.2 |
| Chrome at both clamps           | House choice: a sidebar widened to its clamp leaves the content under the floor at a window width the criterion passes, and a frame where the chrome turned into an overlay shows none of the width it takes                                                                 | 2026-10-18           |
| State case at one width, driven | House choice: a case driving a menu open tests the state, and repeating it at every layout width multiplies the evidence with no layout to compare, and an initial render reports nothing about a menu that opens, an answer that is chosen, or a rail that tracks scrolling | 2026-10-18           |
| Case lives with the surface     | House choice: a surface with no case ships uncaptured, and a case left after its surface goes fails every later capture run                                                                                                                                                  | 2026-10-18           |

## Before anyone else sees it

| Bullet                     | Source                                                                                                                                                                                                                                                                                 | Read                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Sweep the widths between   | House choice: a landing page clean at every drawn width ran its code up to 154 px past its box from 901 to about 1055 wide, and cut a line from 641 to about 657. One loaded page covers the whole range.                                                                              | 2026-12-28           |
| Hover each kind of control | House choice: a hovered row turned bright orange on a page that had passed 791 checks, since none of them moved the pointer                                                                                                                                                            | 2026-12-28           |
| Menus after a scroll       | House choice: a fade under a sticky header lay over the open menu only once the page had scrolled, so a menu opened at the top read clean                                                                                                                                              | 2026-12-28           |
| Every control by keyboard  | [Understanding Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): "all functionality of the content is operable through a keyboard interface"                                                                                                                       | 2026-12-28, WCAG 2.2 |
| Twice the text size        | [Understanding Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html): "text can be resized without assistive technology up to 200 percent without loss of content or functionality". Halving the width stands in for full-page zoom, which the page also accepts. | 2026-12-28, WCAG 2.2 |

## What a moving change owes

| Bullet                        | Source                                                                                                                                                                                                                           | Read                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Real input at each width      | House choice: on a proximity-snap page, `scrollIntoView` reached section 3 while six spaced wheel notches left `scrollY` at 0, so a scripted scroll passed a page a wheel could not move                                         | 2026-11-08           |
| Notches at two paces          | House choice: on the same page, six notches one call apart stayed at 0 and six notches 50 ms apart reached 522, so each pace catches a stall the other misses                                                                    | 2026-11-08           |
| Keyboard through the same     | [Understanding Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): "all functionality of the content is operable through a keyboard interface". Arrow keys and Page Down reached 783 and 1566 on the snap page | 2026-11-08, WCAG 2.2 |
| Sample at fixed steps         | House choice: a read taken only at the end reports where the page settled and hides a notch that moved nothing, which a read after each notch shows                                                                              | 2026-11-08           |
| Touch and hover in touch mode | House choice: a desktop session refused a tap and kept `(hover: hover)` true when resized, while a mobile session reported hover false and took the tap                                                                          | 2026-11-08           |

## Sharing a capture

| Bullet                    | Source                                                                                                                                                                                                        | Read       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| An `evidence` folder      | House choice: the pull request comment collects an image only when a path segment is literally `evidence`, so any other name drops the capture. Several such folders, one per surface, is the ordinary shape. | 2026-10-18 |
| Commit flagged cases only | House choice: recommitting an unbounded sweep on every run reaches a gigabyte of history inside a hundred merges, while a small committed set lets GitHub draw its own before and after comparison            | 2026-10-18 |
| Byte-identical twice      | House choice: a case whose output varies between runs shows a diff on every pull request, so the comparison stops meaning a change                                                                            | 2026-10-18 |

## Masking a moving value

| Bullet                | Source                                                                                                                                                                                                                                                        | Read       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Mask the moving value | House choice: an elapsed-time counter or a relative date differs on every run, and masking the smallest element keeps the check running on the rest of the frame                                                                                              | 2026-10-18 |
| Skip a covered mask   | House choice: a mask's bar is drawn above every layer, so an edited time on a card under a new-project dialog drew a bar across the dialog in a pull request's evidence. A dimmed backdrop leaves the value readable, so only an opaque cover skips the mask. | 2026-11-17 |
| Name the variance     | House choice: a value whose width reflows its neighbors survives the mask, and re-running until two frames match hides the variance rather than removing it                                                                                                   | 2026-10-18 |

## Declined

Every bullet the rewrite removed or reshaped, grouped by why.

### Moved into a row as the reason

- Moved "judge a generated page by the same rule as a route, since reading its markup reports nothing" into the generated pages row.
- Moved "read a capture at 320 as proof that a frame was taken there, not that the page reflows" into the 320 row.
- Moved "several `evidence/` folders in one project is the ordinary shape" into the folder row.
- Moved "recommitting an unbounded sweep reaches a gigabyte of repository history" into the commit row.
- Moved "do not commit the state as evidence when the masked outputs still differ" into the variance bullet and its row.

### Cut as stated elsewhere

- Cut "`git-pr` and `git-followup` maintain a comparison comment automatically", which those skills own and which directs nothing at the edit.
- Cut "fall back to the 320 floor alone when the project has no `DESIGN.md`", merged into the 320 bullet's "or at 320 alone".
- Cut "read those bounds from the code that clamps the chrome", merged into the chrome bullet's "clamp".
- Cut "do not impose another project's breakpoints", which the bullet reading `## Layout` already prevents.

### Merged or reworded

- Merged "run the capture command", "against a running preview", "every theme", and "capture again" into two bullets.
- Merged "do not commit the sweep" with "commit a flagged case's evidence" and the established convention exception.
- Merged "add a case" and "remove a surface's case" into one bullet.
- Shortened every bullet past 200 characters, cutting the rule from 27 bullets and 840 words to 15 and under 300.
