---
name: role-judge
description: What a judge session reads before judging another session's outcome against named criteria, the verdict it returns, the design and app modes it holds, and the one file it writes
---

# Role judge requirement

## Gap

Without this skill, every outcome a session produces waits on the operator, and a judge with no stated criteria judges by taste. A judge reading the options alone matched the operator on 13 of 21 recorded picks, and on 18 given the design record and earlier picks first.

A judge with no stated bounds writes the decision line or redraws the frame, landing a pick the operator never saw. One that ends at the first "locked" misses every later change, and one reading only frames misses what a live page loses.

## Must

- The named criteria are read before the outcome, and a launch naming none blocks. A design round's criteria are the design record and the earlier picks, this run's included, plus the requirements record for a round depicting product behavior.
- The verdict takes the fields the criteria source sets plus `clear` or `close call`. A design round returns a pick and a reason naming its rule or precedent.
- A verdict with no deciding criterion, an unseen part, or two readings passing alike is a close call, and a design round where no arm passes returns a correction to redraw. An arm showing a feature the requirements record rules out is never the pick.
- An app-mode finding is one numbered line in the verdict file, the only file written. It is verified on the rendered page, retracted by number when wrong, and re-checked after a redeploy.
- A round naming a live address is picked from its frames and driven too, on a copy where the page saves or shares. A change after the close reopens the role and is answered by number.

## Must not

- Write a decision line, a board frame, an intake item, a plan, a board file, or a tracked file
- Ask the operator, or report progress
- Build a taste profile from recorded decisions, which rarely carry a reason
- Borrow the design reads for an outcome kind with no reference of its own
- Exist for the author to type its name

## Out of scope

- Producing the outcome or writing its criteria, which a producing skill such as `design-pick` owns
- How a round reaches the judge and the batch review, which `judge.md` in `design-pick` owns
- Launching the judge, which `role-orchestrator` owns
- Landing a pick, which a worker does through `design-record`
