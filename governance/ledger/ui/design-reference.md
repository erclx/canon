---
title: Design reference rule ledger
description: Sources for governance/rules/ui/design-reference.md, one row per bullet
---

# Design reference rule ledger

The rule states canon's own design handoff, generalized from Frameboard's project rule, so every row is a house choice naming the bug the bullet prevents.

## Where the design lives

| Bullet                         | Source                                                                                                                                                                                                                    | Read       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Build against the tracked copy | House choice: a canvas changes under the build with no history, so a reviewer cannot tell which version a surface was built against. Scoped on 2026-11-28 to the folder the plan cites, since a built frame is a snapshot | 2026-11-28 |
| Load the keeper skill          | House choice: the rule governs an edit and carries no procedure, so a session without the skill copies frames in by hand or skips the group index file                                                                    | 2026-10-21 |
| No hand edits                  | House choice: a reference edited by hand drifts from its canvas source, and the next sync overwrites the edit or reports it as a change nobody made                                                                       | 2026-10-18 |

## Showing the comparison

| Bullet                                     | Source                                                                                                                                                                                                                                                                          | Read       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Reference beside capture, departures named | House choice: a reviewer shown the build alone has nothing to compare it to, and approves a departure without seeing it. Folded on 2026-11-28 with naming each departure, so the description carries both in one place, and scoped the same day to the reference the plan cites | 2026-11-28 |

## Declined

The first rewrite kept every bullet. The cuts below were made on 2026-11-28, from the rule-length intake, because a skill the rule points at already states each one.

- Group index before the sync and reference lifetime, cut because `design-record` states both in its steps.
- Land a design with its build, cut because `role-worker`'s `build-to-design.md` lands a redraw in the branch's first commit.
- Open both themes first and values from the frame HTML, cut because `build-to-design.md` states both.
- Unexplained departure is a finding, moved to `review-craft`'s `ui.md`, which keeps no ledger.
