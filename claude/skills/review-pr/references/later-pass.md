---
title: A later pass
description: Part of Step 3 of review-pr on any pass but the first, which checks that each prior finding landed, says how one is settled by argument, and limits what may hold a pull request from the third pass on
---

# A later pass

Part of Step 3 of `review-pr`, read on every pass but the first. `scope.md` has already set the commits this pass reads.

## Check the prior findings

A later pass applies the same axes to the delta, and adds one check the first cannot make: did each prior finding land, and did the fix regress anything it touched. Settle each open thread per `${CLAUDE_SKILL_DIR}/references/threads.md`.

On a second pass its own findings count the same, so raising one is not a close-out at any severity. From the third pass on, the limit below decides.

## Settle a finding by argument

A prior finding can also be settled by argument, such as a reply naming the plan question that declined it or a constraint this session could not see. That withdraws the finding or moves its grade.

- State the outcome in the finding's thread, or in the body where it has none, naming the fact that produced it
- Dropping it silently leaves a withdrawal indistinguishable from an oversight, and the reasoning leaves with the session that heard it
- A withdrawal leaves the count, so a pass that withdrew every finding is a close-out
- Write the withdrawal into the body rather than the short close-out line in `${CLAUDE_SKILL_DIR}/references/body-variants.md`, which would credit a fix nobody made

## The limit from the third pass

Early passes find the real faults, and a late one can hold a pull request over a case hardly anyone meets. From the third pass on, a case that an unusual run alone reaches no longer holds one. A new finding still holds when any of these is true.

- **A person meets it in normal use.** The steps are ones the change was built for, at ordinary speed and on ordinary data. A page left saying something false counts, since a reader meets it by reading.
- **It loses something for good.** Deleted data and a leaked secret are both gone once it happens. A security hole counts however hard it is to reach, since a leak cannot be taken back.
- **It weakens a test.** A test skipped or emptied so that it passes hides a fault, which is no rare case.
- **It breaks a rule the project wrote down.** Name the rule and its file, as on any pass.

What is left is a rare case, being behavior only an unusual run reaches. It takes no severity, enters no count, and goes under `**Left for later**`, per `${CLAUDE_SKILL_DIR}/references/body-variants.md`. A pass left with rare cases alone closes.

### Count the passes

The limit starts once two earlier code reviews raised findings. Each open review's count line says whether it did:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | select((.body // "") | split("\n")[0] | rtrimstr("\r") == "## Review") | .body | split("\n")[] | select(test("[0-9]+ critical, [0-9]+ should-fix, [0-9]+ minor"))'
```

- Count the printed lines holding a number above zero. Two or more put this pass under the limit.
- A review that only asked a question prints zeros and does not count
- A close carried or rewritten across a rebase keeps its own heading, so it never reaches this count
- The UI review has its own fixed list of boxes, so it neither counts here nor takes the limit

### Scope added after a pass

Scope the operator added after an earlier pass starts its own count, since no pass has read it. Take it as a first pass over the files it touches, the run in `${CLAUDE_SKILL_DIR}/references/run-the-branch.md` included.

### What the limit never lets go

The limit covers new findings alone.

- A finding an earlier pass raised stays owed until it is fixed or withdrawn, so a fix that does not work holds on any pass
- A fault the last fix caused is a new finding, so it holds when a person meets it in normal use
- A Testing question and an unanswered reviewer request stay owed, since answering one costs the worker a line
- When you cannot tell whether a person would meet a case, name the steps that reach it. Ordinary steps hold. Slowed hardware or exact timing does not, unless something is lost for good.
