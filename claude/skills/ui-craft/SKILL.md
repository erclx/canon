---
name: ui-craft
description: Carries behavior rules for rendered UI, being accessibility, input, motion, states, and copy. Use before building a page, form, dialog, menu, panel, or list, plugin or extension included, or when asked "is this accessible" or "what states does this need". Do NOT use for layout, see `design-taste`.
metadata:
  family: build
---

# UI craft

A rendered change that skips this practice ships a control a keyboard cannot reach, a list with no empty state, or an error that names the fault and never the fix, and none of it fails a build. The references below carry the rules. This body routes a change to the ones it reads.

Load this before building rather than after, since a missing state or a trapped focus is cheaper to design in than to retrofit.

## Read by the change

Read every reference on the always row for any rendered change, then each row the change matches.

| The change                                                                                                         | Read                                  |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| Any rendered change                                                                                                | `a11y.md`, `keyboard.md`, `states.md` |
| A click, press, drag, gesture, or popover dismissal                                                                | `pointer.md`                          |
| A context menu, a right-click, or a touch and hold                                                                 | `menus.md`                            |
| A list a person adds to, renames, or removes from                                                                  | `lists.md`                            |
| A form, a field, validation, or a sign-in step                                                                     | `forms.md`                            |
| An animation, transition, autoplay, carousel, scroll-driven or dragged motion, or a marker for the section in view | `motion.md`                           |
| A modal, tab bar, searchable or filtered list, hover or disabled state, or control-like chrome                     | `controls.md`                         |
| A destructive action, a permission request, or an edit cancel                                                      | `controls.md`                         |
| An undo, an unsaved-text handover, an icon-only control, a read-only field, or an action repeated often            | `controls.md`                         |
| A button, input, tab row, menu, table, dialog, card, badge, tooltip, or message, drawn or built                    | `ready-made-parts.md`                 |
| A rendered string, heading, label, or link                                                                         | `copy.md`                             |
| A headline or section copy on a page a stranger reads to decide, or text past a line or two in an app              | `page-copy.md`                        |
| A rendered surface has changed and is about to be handed over, or a change scrolls or snaps                        | `capture.md`                          |

Each name sits under `${CLAUDE_SKILL_DIR}/references/`. A row's reference is read whole, since its sections name the cases a change reaches without saying so.

## Hold the floor over taste

The references state a floor, and no aesthetic choice trades against it. A contrast ratio, a focus ring, or a state the design leaves out is restored before the look is judged, and `design-taste` decides the look inside that floor.

## Sources

Read `${CLAUDE_SKILL_DIR}/references/adopted.md` only when extending this guidance or arguing against a rule in it. It names the authorities the references draw on and where each bullet's source row sits.

## What this delegates

- How a surface looks, being the layer order, the coherence locks, and the defaults a model reaches for: `design-taste`
- The design document and how a pick's values land there: `design-record`
- The visual checklist a reviewer reads beside the screenshots: `ui-checklist`
- Reading source for roughness a rule does not state: `ui-audit`
- Long-form body text on the surface, and the voice and word choice every string keeps: the `write-human` skill
