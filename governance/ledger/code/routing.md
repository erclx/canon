---
title: Code routing rule ledger
description: Decisions behind governance/rules/code/routing.md, one row per bullet
---

# Code routing rule ledger

The rule is a core rule, so every row is a house choice rather than a citation. It loads in every session, and on 2026-12-28 it took in ten short rules that each loaded only on a matching file.

A path-scoped rule loads when Claude reads or edits a matching file with its own tools, and most edits here run through the shell. Groundwork 314 found the matching rule loaded before a session's first change in 440 of 1,499 cases, so the pointers moved to where no path match is needed.

Claude Code's memory page states the same limit for a change made with `sed -i`.

## Before changing files

| Bullet                             | Source                                                                                                                                                                                                                                           | Read       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Open a file of the same kind first | House choice: a shell edit loads no path-scoped rule, so a long rule such as `react` never reaches a session that edits only through the shell. One read loads it. It beat folding the long rules in here, which would pass the word limit       | 2026-12-28 |
| Report an unresolved skill         | Decision: a project with governance and no plugin holds rules naming skills it lacks, and a silent skip reads as a load that happened. One always-on line beat 18 copies across 14 rules, and it moved here from the `plugin` rule on 2026-12-28 | 2026-11-28 |

## Code

| Bullet                                      | Source                                                                                                                                                                                                                                            | Read       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Load codebase-layout before placing         | House choice: a new file placed by the neighbor's pattern lands where the next change cannot find it. It beat leaving placement to whatever folder the session was already in                                                                     | Unknown    |
| Load code-craft before shaping              | House choice: a function shaped by the code beside it copies where reuse belonged and abstracts for a change nobody named. It beat leaving shape to the neighbor                                                                                  | Unknown    |
| Load code-craft before a comment, then scan | Decision: the skill's comments reference carries what a comment says in code and in a config `#` block, and `canon comments scan` gates the limits. One line beat the two rules, `code-comments` and `config-comments`, that named the same skill | 2026-12-28 |
| Load api-design before a public surface     | House choice: a public function, flag, output, or format is a contract callers depend on, and a shape picked in passing breaks them later. It beat deciding the contract inside the diff                                                          | Unknown    |

## Other files

| Bullet                                                           | Source                                                                                                                                                                                                                                                                                                                                                                                                                                      | Read       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Load ui-craft and design-taste                                   | House choice: a rendered edit made without the behavior floor or the layer order reaches for a model's defaults, and a second copy of either in the rule drifts from the skill that owns it                                                                                                                                                                                                                                                 | 2026-10-24 |
| Load design-taste, group related frames                          | House choice: a plain ask in chat to draw on the board loaded neither design skill, and a planner drew three frames that way and redrew them with `design-taste`. `ui-craft` waits for a screen, since nobody clicks a chart or a map. Grouping sits here because `design-taste` names no section rule and Frameboard's `draw` skill says never to write a section. It beat widening the bullet above, which would pass the character limit | 2026-12-28 |
| Load the three writing skills, then audit                        | Decision: format, voice, and figures each live in their own skill, and `canon markdown audit` reads the ban list from the package. It beat keeping a summary of each skill in the rule                                                                                                                                                                                                                                                      | 2026-11-28 |
| Load ci-workflow before a workflow                               | House choice: the skill carries the sourced directives on triggers, pinning, job shape, and commit-back. It beat a second copy of any of them here                                                                                                                                                                                                                                                                                          | 2026-10-18 |
| Load the write skill for a rule, `CLAUDE.md`, a skill, or a hook | House choice: hand edits without these skills shipped defects the audits passed (issue 2842), and sessions wrote new conventions into `CLAUDE.md` that the operator moved into rules by hand. `CLAUDE.md` joined on 2026-12-30, since nothing said what earns a line there. It beat relying on the audits alone                                                                                                                             | 2026-12-30 |
| Load context-sync before a hand edit                             | House choice: the skill carries the entry shape and content rules, so a hand edit without it breaks the shape the audit reads. It beat restating the shape in the rule                                                                                                                                                                                                                                                                      | Unknown    |

## Outside facts

| Bullet                                  | Source                                                                                                                                                                                                                                                                         | Read       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Fetch current docs for an outside fact  | House choice: recall of a library API or a vendor's console goes stale, and a walk built on remembered console steps lost about 15 operator turns to three stale ones. Widened on 2026-11-30 from library calls alone to what a session writes down, and it beat a second rule | 2026-11-30 |
| Groundwork for what the docs leave open | House choice: a behavior the vendor's docs leave open is settled only by a trial, so it is named rather than guessed and goes to groundwork only before a plan commits to it. Added on 2026-11-30                                                                              | 2026-11-30 |

## Degradation vocabulary

| Bullet                           | Source                                                                                                                                                                                                                                                                                 | Read       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Never write a deferred-work word | House choice: each term marks deferred work or a known defect in a place no tracker query reaches. Google's guides depart, asking for a `TODO` with an owner or a bug link, and govern Google's code rather than settling the field, so the ban stays and the work goes to the tracker | 2026-10-18 |

## Declined

Each line below sat in one of the ten rules folded in on 2026-12-28 and did not come along.

- Never commit back to the trunk from a workflow, cut because the `ci-workflow` skill's `## Commit-back` states it.
- Re-read a skill body this session edited before invoking it again, cut because it rarely applies and reads unclearly without its case.
- Do not read a resolved path in a held body as evidence the body is current, cut for the same reason.
- Let `CLAUDE.md` name another owner for a new convention, cut because `write-rule`'s `rule.md` states the exception.
