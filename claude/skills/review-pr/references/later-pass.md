---
title: A later pass
description: Part of Step 3 of review-pr on any pass but the first, which checks that each prior finding landed and says how one is settled by argument
---

# A later pass

Part of Step 3 of `review-pr`, read on every pass but the first. `scope.md` has already set the commits this pass reads.

## Check the prior findings

A later pass applies the same axes to the delta, and adds one check the first cannot make: did each prior finding land, and did the fix regress anything it touched. Settle each open thread per `${CLAUDE_SKILL_DIR}/references/threads.md`. Its own findings count the same, so a pass raising one is not a close-out at any severity.

## Settle a finding by argument

A prior finding can also be settled by argument, such as a reply naming the plan question that declined it or a constraint this session could not see. That withdraws the finding or moves its grade.

- State the outcome in the finding's thread, or in the body where it has none, naming the fact that produced it
- Dropping it silently leaves a withdrawal indistinguishable from an oversight, and the reasoning leaves with the session that heard it
- A withdrawal leaves the count, so a pass that withdrew every finding is a close-out
- Write the withdrawal into the body rather than the short close-out line in `${CLAUDE_SKILL_DIR}/references/body-variants.md`, which would credit a fix nobody made
