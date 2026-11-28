---
title: Code routing rule ledger
description: Decisions behind governance/rules/code/routing.md, one row per bullet
---

# Code routing rule ledger

The rule is a core rule, so every row is a house choice rather than a citation. This ledger was written on 2026-11-28, when the rule-length intake moved each bullet's fallback clause to the `plugin` base rule, so the rows carry the reason each bullet's own text gives and none carries a date nobody recorded.

## Placement

| Bullet                              | Source                                                                                                                                                                        | Read    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Load codebase-layout before placing | House choice: a new file placed by the neighbor's pattern lands where the next change cannot find it. It beat leaving placement to whatever folder the session was already in | Unknown |

## Shape

| Bullet                         | Source                                                                                                                                                           | Read    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Load code-craft before shaping | House choice: a function shaped by the code beside it copies where reuse belonged and abstracts for a change nobody named. It beat leaving shape to the neighbor | Unknown |

## Interfaces

| Bullet                                  | Source                                                                                                                                                                                   | Read    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Load api-design before a public surface | House choice: a public function, flag, output, or format is a contract callers depend on, and a shape picked in passing breaks them later. It beat deciding the contract inside the diff | Unknown |

## Libraries

| Bullet                               | Source                                                                                                                                                 | Read    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Fetch the docs for a new library API | House choice: recall of a library API goes stale across versions, so a call matched to memory fails against the installed one. It beat trusting recall | Unknown |

## Declined

- Report an unresolved skill on each load bullet, moved on 2026-11-28 to the `plugin` base rule, which states it once for every rule.
