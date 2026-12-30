---
title: Operator checks
description: Which checks a plan may hand the operator, the three reasons one names, and where every other check goes
---

# Operator checks

Applies to an `Operator check:` bullet under `## Outcomes` or `## Verification` in a feature plan. The other sections stay in `${CLAUDE_SKILL_DIR}/references/plan.md`.

A check handed to the operator costs their attention, so it names why no session can settle it.

## The three reasons

Write the reason in parentheses right after the colon.

| Reason       | The check needs                         | Example                                                                               |
| ------------ | --------------------------------------- | ------------------------------------------------------------------------------------- |
| `(decision)` | A choice only the operator may make     | `Operator check: (decision) the repository deletes a head branch after a merge`       |
| `(taste)`    | A judgment of how it looks or reads     | `Operator check: (taste) the 40 icons are easy to tell apart`                         |
| `(access)`   | A device, account, or place only theirs | `Operator check: (access) a push reaches a real phone on the station during an alert` |

`canon records validate plans` reports `operator-check-unreasoned` for a line naming none of the three. It cannot tell a true reason from one picked to pass, so apply the test below before writing one.

## Test the reason

Ask whether any session on this machine could settle the check without the operator's choice, eye, or device. When one could, it is not an operator check, however late or awkward the run is.

## Where every other check goes

- The builder can run it: write an ordinary outcome, with a `## Verification` bullet saying how to run it
- It can run only after the merge or from the main worktree: write a `## Verification` bullet opening on `Controller check:` that says how, and the controller runs it once the pull request merges
- It is a settings change the operator has to approve: mark it `(decision)` and name the change, so the controller can ask one yes or no and then make it
