---
title: Worktrees rule ledger
description: Decisions behind governance/rules/canon/worktrees.md, one row per bullet
---

# Worktrees rule ledger

The rule is a core rule, so every row is a house choice rather than a citation. This ledger was written on 2026-11-28, when the rule-length intake cut the bullets `session-worktree` already states, so the older rows carry the reason their own text gives.

## Entering a worktree

| Bullet                                 | Source                                                                                                                                                                                            | Read    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Enter a worktree before a feature edit | House choice: parallel sessions editing one checkout overwrite each other's changes, and a feature built in the main worktree blocks every other session there. It beat editing the main checkout | Unknown |

## Shared session scratch

| Bullet                                            | Source                                                                                                                                                                           | Read    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Resolve scratch at the main root, route the write | House choice: the scratch folders are gitignored, so a linked worktree's copy is absent and a read there reports nothing written. It beat resolving against the current worktree | Unknown |

## Declined

- Read the main root from `git worktree list`, cut on 2026-11-28 because `session-worktree`'s `main-root-writes.md` states the command and its fallback.
- Never take the redirected worktree copy, cut on 2026-11-28 because `main-root-writes.md` states it, and `session-worktree`'s description fires on the refusal that offers the redirect.
- Report an unresolved `session-worktree`, moved on 2026-11-28 to the `plugin` base rule, which states it once for every rule.
