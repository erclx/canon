---
title: Ship together
description: Which answered items count as small, the one question that offers to ship them as one pull request, and the overview rows its answer lands as
---

# Ship together

Step 7 of `plan-intake-answer`. The session reads this file once every item in the folder is answered.

## Which items count

An item counts as small when all of these hold:

- Its answer settles on `plan`, an `ok` over a `plan` verdict included. A `sketch` answer is undecided, so the item stays out.
- Its `fix` touches one surface, leaves no call open, and would grade light alone, per `## Weight` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`
- No live, archived, or declined task cites it, read across `.canon/tasks/`, its `archive/`, and its `declined/`, so a reopened folder never offers shipped work
- No row under `## Ready` in `00-overview.md` already carries it with `agreed by the operator on`, so a reopened folder asks about its new items alone

Skip the question when fewer than two items count. Skip it too when an answer already named a grouping, and record that grouping as below.

## Put the question

Send it through the surface Step 3 used, listing each small item by its cluster, label, and title in plain words. Say that one pull request means one review, and that a revert takes every item in it.

1. The suggested group first, marked as the suggestion, being every small item unless some read better apart. Give the reason.
2. A smaller group, where one makes sense
3. Keeping them apart, which costs a plan, a branch, and a review for each item

An operator who names a grouping of their own gets that one. No answer bundles nothing and records nothing.

## Record the answer

The answer lands under `## Ready` in `00-overview.md`, never in a `You:` slot, and only from words the operator gave. Date it today.

- Write one `Bundle` row per group agreed, in the agreed form the intake standard's template shows, and delete the own row of each item it names
- Write one `Kept apart` row for the small items left out of every group, which no check reads and a reopened folder needs
- Rewrite a shared-file bundle row in place when the answer covers its items, so no item sits in two bundles
- Write the overview back whole at the main root, per `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md`
- Run `canon records validate intake <slug> --json`, and fix a new row it reports as `bundle-unshared` or `bundle-unresolved`

```markdown
- Kept apart: `NN-<domain>.md` items <n> and <n>, agreed by the operator on <YYYY-MM-DD>
```
