---
name: role-judge
description: What a judge session reads before judging another session's outcome against named criteria, the verdict it returns, the design and app modes it holds, and the two files it writes
---

# Role judge requirement

## Gap

Without this skill, every outcome a session produces waits on the operator, and a judge with no stated criteria judges by taste. A judge reading the options alone matched the operator on 13 of 21 recorded picks, and on 18 given the design record and earlier picks first.

A judge with no stated bounds writes the decision line or redraws the frame, landing a pick the operator never saw. One that ends at the first "locked" misses later changes, one reading only frames misses what a live page loses, and one driving a changing page judges a build already gone.

## Must

- The named criteria are read before the outcome, and a launch naming none blocks. A design round's criteria are the design record and the earlier picks, this run's included, plus the requirements record for a round depicting product behavior.
- The verdict takes the fields the criteria source sets plus `clear` or `close call`. A design round returns a pick and a reason naming its rule or precedent.
- A verdict with no deciding criterion, an unseen part, or two readings passing alike is a close call, and a design round where no arm passes returns a correction to redraw. An arm showing a feature the requirements record rules out is never the pick.
- Verdicts and findings sit in two files, the only records written. A finding is seen on the page, retracted by its `F` number when wrong, and re-checked after a redeploy.
- A live page is driven in both themes, on a copy where it saves or shares, and its verdict names its build. A change after the close is answered by number, and the operator's words are passed on.

## Must not

- Write a decision line, a board frame, an intake item, a plan, a board file, or a tracked file
- Ask the operator, answer for them, or report progress
- Build a taste profile from recorded decisions, or write a script that cuts pictures
- Borrow the design reads for an outcome kind with no reference of its own
- Exist for the author to type its name

## Out of scope

- Producing the outcome or writing its criteria, which a producing skill such as `design-pick` owns
- How a round reaches the judge and the batch review, which `judge.md` in `design-pick` owns
- Launching the judge, which `role-orchestrator` owns
- Landing a pick, which a worker does through `design-record`
