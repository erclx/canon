---
title: Background rule ledger
description: Decisions behind governance/rules/claude/background.md, one row per bullet
---

# Background rule ledger

The rule is a core rule, so every row is a house choice rather than a citation. Each names what goes wrong without its bullet and the option the bullet beat, with the date it was decided.

## Slow commands

| Bullet                                    | Source                                                                                                                                                                                                                                                                              | Read       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Background past about a minute, by kind   | House choice: a foreground run holds the conversation, so the operator waits on a check they could have talked over. It beat a warning hook, which would only warn and still let the run block. Folded on 2026-11-28 with the list of slow kinds, which named what the minute meant | 2026-11-28 |
| Keep a seconds command foreground         | House choice: each wake costs a turn, so backgrounding a quick command spends two turns where one did. It beat backgrounding every command                                                                                                                                          | 2026-10-26 |
| End the turn on one line, act on the wake | House choice: a turn that stops silently leaves the operator unable to tell a wait from a stall. It beat ending on the tool call alone. Folded on 2026-11-28 with acting on the wake, since the two are one hand-off                                                                | 2026-11-28 |
| Keep working beside a server              | House choice: a dev server or a watch never exits, so a session awaiting its wake waits forever. It beat treating every background command as awaited                                                                                                                               | 2026-10-26 |
| Keep a skill's own wait                   | House choice: a skill owns the verb and the timeout it waits on, such as a review-state wait, and one rule-wide wait would override it. It beat a single wait for every caller                                                                                                      | 2026-10-26 |

## Declined

- No sleep, poll, or scheduled wait, cut on 2026-11-28 because the harness blocks a foreground `sleep` and wakes the session when a background command exits.
- Both `Revisit when` tails, cut on 2026-11-28 with the folds, since each revisit named harness behavior the remaining bullets no longer depend on.
