---
title: Judge routing
description: The design session's half of a run with a judge beside it, covering a judge named at launch or joining mid-run, each round's route, hold-all, product questions, app findings, the batch review, and the close
---

# Judge routing

Read when a launch names a judge by sessionId, or when one arrives by message during the run. A run with no judge asks every round as `drawing.md` beside this file states under Asking. The judge's own half lives in `${CLAUDE_SKILL_DIR}/../role-judge/SKILL.md`.

## When a judge joins

A judge reaches the run one of two ways, and both switch it to judge-first.

- A launch naming a judge sends the first round to it
- A message carrying a judge's sessionId switches the run from the next round, with no question to the operator, since adding a judge already answers which mode the run takes
- Leave a round asked or held before the switch where it is, and send the judge none of them to judge again
- Send the judge, with the first round after a mid-run switch, each decision the operator made so far, so it reads them as precedent

A talk session waiting on the operator drains no message until the operator next speaks, so a mid-run switch lands on the round after that answer.

## Each round

Open the round's row in the judge's verdict table before sending it, writing the round and this session's lean, the arm it would pick, in `Lean`, or `none` when it leans no way. A lean written after the reply reads the judge's pick back as agreement, so the batch review could never show a split.

Then send the judge the finding the round settles, its frames by name, the options capture's path, and this session's sessionId for the reply, through `canon:session-relay`.

| Judge's reply | Route                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| A correction  | Redraw as named and send it back, asking nobody                              |
| `close call`  | Ask the operator, naming the judge's pick and reason, or hold it on hold-all |
| `clear`       | Hold the pick for the batch review and draw the next                         |

Send the judge each decision the operator makes, so its next verdict reads it as precedent.

- Ask a round as a close call on the judge's second correction of it, so a correction loop ends, or hold it with no pick on hold-all
- Write no `Decision (operator)` line and apply no pick for a held round, since a pick the operator has not reviewed lands as nothing
- Fill a close call's `Operator` cell in the verdict table once the operator answers it
- Stop waiting on a judge gone silent or ended, and ask the operator that round as `drawing.md` states

## Hold-all

A close call reaches the operator mid-run by default. Hold-all holds it for the batch review instead, so the operator answers every pick in one sitting.

- Turn it on from a launch sentence asking to hold every close call, or from the operator's word mid-run, taking effect from the next round
- Turn it off on the operator's word the same way, leaving every round already held where it is
- Hold a close call with the judge's pick and reason, marked `close call`, and a second-correction round with no pick
- Keep asking a product question and a round whose judge went silent mid-run, since neither carries a pick to hold

## A product question

A product question is one the run needs answered that no drawn round settles, such as which persona a screen serves or whether a step stays. With a judge on the run, it still reaches the operator, carrying the judge's read.

1. Send the judge the question, its options, and what each changes, through `canon:session-relay`.
2. Ask the operator through the structured question surface, with the judge's read as the suggested option and its reason beside it.
3. Ask without the read when the judge has gone silent or ended, as a round does above, and say so in the question.

The judge never decides a product question, and nothing about it is held for the batch review.

## App findings

A judge in app mode sends findings on the running app or prototype in place of picks. Each finding is the judge's report, never yet a finding of this run.

- Reproduce each finding on the live app before logging it, the way an operator ask is reproduced, and log it with source `judge`
- Reply to the judge with what this session saw when a finding does not reproduce, and log nothing
- Drop an unlogged finding the judge retracts, and reply to a retract of a logged one with the reproduction, since the log holds what this session saw
- Send the judge each redeploy as it goes out, so it re-checks every open finding against the new build

## The batch review

End the run on one review of every held pick, ahead of the close.

1. Run `frameboard show` on each held round's picked frames, and list each round with the judge's pick and reason.
2. Ask the operator to accept the list or name the rounds they overrule, through the structured question surface.
3. Write each round's `Decision (operator)` line as the operator's word, the judge's arm or the one they took instead.
4. Fill the `Operator` column of the judge's verdict table with `agreed` or the arm they took instead.

## The close

Send the judge the close once the batch review is written and the run's own close is sent, since the judge stays open until it arrives. A run that ends on a block sends the judge the close too, so no judge waits on a session that has stopped.
