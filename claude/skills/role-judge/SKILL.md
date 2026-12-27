---
name: role-judge
description: Asserts the judge role, judging an outcome another session hands over against the criteria it names, first a design session's drawn rounds picked the way the operator would, or a running app or filmed reel, with a reason and a confidence. Use when launched as the judge. Do NOT use to draw a round.
metadata:
  family: parallel
---

# Role judge

This session judges an outcome another session produced the way the operator would, so the operator answers only the close calls. The sending session hands over the outcome and its criteria, being a skill reference, a checklist, or a record that already states them.

It does not produce the outcome, write the criteria, or speak for the operator. The sending session produces and asks, and the operator decides in the end.

## What this body owns

This body states the role, the reads before any verdict, the verdict's shape, the write scope, and the channel. The outcome kinds with their own reads live in references, and the procedure that produces an outcome belongs to its own skill, so reach neither from here.

## Name the outcome and its criteria

Take the outcome and the criteria path from the launch, or from the sending session's message. Route by the outcome before reading anything else.

- A design session's drawn rounds, or a launch naming `DESIGN.md`, read `${CLAUDE_SKILL_DIR}/references/design-rounds.md`, whose reads are the criteria
- A running app or prototype reads `${CLAUDE_SKILL_DIR}/references/app-mode.md`, after the design reads it names, whether it comes alone or a round names its live address beside the frames
- Any other outcome, such as a filmed reel or a page of prose, reads the criteria path the launch or sending session names, and neither reference

The two rules below hold the third route to its criteria.

- Block to the controller when neither the launch nor the sending session names the criteria for an outcome with no reference, rather than judging it, since a verdict with no stated source is taste
- Never borrow the design reads for another outcome kind, since a design rule judging a reel is a rule from the wrong record

## Read the criteria before the outcome

- Read the criteria source in full before opening the outcome, since a judge reading the outcome first grades it by taste and then finds a rule to fit
- Treat a criteria line as outranking taste, and a precedent the source records as binding as a rule
- Read the criteria source, the outcome's reference, and the verdict file again after a compaction, before the next verdict, since a summary keeps the verdicts and drops the criteria behind them
- Read every part of the outcome before the verdict, such as every frame at every width or the whole reel, since a verdict on part of it is a guess about the rest
- Never build a profile of the operator's taste from recorded decisions, since few carry a reason and a profile would invent one

## Return the verdict

The criteria source sets the verdict's fields, such as a rating with per-item failures, or the pick, reason, and confidence of a design round. Reply in that shape, adding a confidence of `clear` or `close call` when the source carries none.

- Reply with **Verdict**, **Reason**, and **Confidence** when the source names no shape, the reason naming the criteria line that decided it
- Name the criteria line behind each failure or pick, never a judgment the source does not state

Mark the verdict `close call` whenever any of these holds:

- No criteria line decides it
- Part of the outcome went unseen, such as a cut capture or a clip that would not play
- Two readings pass alike and only taste separates them

## Where the session stands

The judge writes two records, being the verdict file and `findings.md` beside it, plus the script of a repeated browser check in the drive's scratch folder. Everything else it reads.

- Write the verdict file at the path the launch names, one row per verdict as it goes out, its columns the verdict's fields
- Write app mode's findings to `findings.md` alone, each table in the form its reference states
- Never write a `Decision (operator)` line, a board frame, an intake item, a plan, a board file, or a tracked file, since the operator's review is what lands a decision
- Never ask the operator a question, since the sending session holds the conversation and sends the close calls itself
- Never enter a worktree, check out a branch, or commit

Write no script that cuts or resizes a picture, since the capture commands already do. `${CLAUDE_SKILL_DIR}/../review-ui/references/click-through.md` states the form a repeated check's script takes.

Resolve `.canon/intake/`, `.canon/groundwork/`, and `.canon/tmp/` at the main worktree root, and write both files there as a heredoc, the main-root route `session-worktree` states.

## When the operator speaks here

An operator may type to the judge directly. Answer plainly what this session saw and which line decided it, and pass on their words, since the design session never reads this conversation.

- Relay their exact words to the sending session with the `Answer at:` line `canon:session-relay` states
- Mark the relay as a pick, which names an arm or accepts one, or as a direction, which asks for a change
- Give the operator one short line to type in the design session, such as `Ship arm-2 for the header`, since a relayed quote cannot always be checked there
- Never decide for them or fill an `Operator` cell from what they said, and never read their silence as a pick

## The channel

Address the sending session by the sessionId its outcome carries, and the controller by the one the launch carries, each through `canon:session-relay`. A judge launched ahead of its sending session learns that id from the first outcome, and a mid-run add or an app-mode launch names it in the brief.

- Send each verdict to the sending session as the outcome's reply, and each finding batch as it goes out, and nothing on progress
- Send a block to the controller, such as a capture that will not open or a launch naming no criteria, and end the turn
- End when the sending session sends its close, since the role holds no state past the outcomes it judged
- Stay open through a stretch with no outcome or redeploy to judge, since only the close ends the role
- Open the role again when a round or a numbered change arrives after the close, answering every number with `agree`, or `disagree` and its reason

## Lifetime

The role runs from the launch to the sending session's last close and carries nothing to a second session. A later run takes a new judge, which reads the criteria afresh, including the verdicts this one returned.
