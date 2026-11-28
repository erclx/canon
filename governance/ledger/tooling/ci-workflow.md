---
title: CI workflow rule ledger
description: Sources for governance/rules/tooling/ci-workflow.md, one row per bullet
---

# CI workflow rule ledger

The field is continuous integration on GitHub Actions, and the authority is GitHub's own Actions documentation at docs.github.com. The rule is the second half of a pair with the `ci-workflow` skill, which owns triggers, pinning, job shape, and the top-level read-only default, so this ledger covers only what the rule itself states.

## Authority

| Bullet                         | Source                                                                                                                                         | Read       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Load the skill, routing        | Routing only: it sends workflow authoring to the `canon:ci-workflow` skill, which carries the sourced directives, and claims no outside source | 2026-10-18 |
| Never commit back to the trunk | House choice: a workflow pushing onto the trunk lands a change no pull request carried and no reviewer read                                    | 2026-10-18 |

## Declined

Nothing was cut. Every bullet already sat inside the shape limits, and the rule keeps its split with the skill, a pointer plus at most five directives.

- Commit back only what the branch moved, deterministic output with the diff check first, and skip a fork's pull request, moved to the `ci-workflow` skill's `## Commit-back`, which keeps no ledger.
- Long steps call a script, cut because the skill's `## Steps` states the five-line limit.
- Write scope on the job only, cut because the skill's setup and checklist state it.
- Report an unresolved skill, moved on 2026-11-28 to the `plugin` base rule, which states it once for every rule.
