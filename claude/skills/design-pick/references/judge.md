---
title: Judge routing
description: The design session's half of a run with a judge beside it, covering a judge named at launch or joining mid-run, each round's route and board labels, hold-all, product questions, app findings, the batch review, and the close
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

Then send the judge the finding the round settles, its frames by name, the options capture's path, and this session's sessionId for the reply, through `canon:session-relay`. On a rule round, name it a rule round and list its case frames and each fixed value no record line backs, per `rule-rounds.md` beside this file.

| Judge's reply | Route                                                                            |
| ------------- | -------------------------------------------------------------------------------- |
| A correction  | Redraw as named and send it back, asking nobody                                  |
| `close call`  | Label it, then ask the operator with the pick and reason, or hold it on hold-all |
| `clear`       | Label it, hold the pick for the batch review, and draw the next                  |

Send the judge each decision the operator makes, so its next verdict reads it as precedent.

- Ask a round as a close call on the judge's second correction of it, so a correction loop ends, or hold it with no pick on hold-all
- Write no `Decision (operator)` line and apply no pick for a held round, since a pick the operator has not reviewed lands as nothing
- Fill a close call's `Operator` cell in the verdict table once the operator answers it
- Stop waiting on a judge gone silent or ended, and ask the operator that round as `drawing.md` states

### Carry the notes

A reply may add `Notes`, per `${CLAUDE_SKILL_DIR}/../role-judge/references/design-rounds.md`. A note never changes which route above the reply takes.

- Carry each note with the round on every route, beside the pick and reason in a close call's question and in the batch review
- Draw a note naming a missing arm as a round of its own and send it to the judge, asking nobody, since a missing arm found at the batch review costs a second sitting
- Keep a note marked as the judge's read marked that way wherever it is carried, so taste never reads as the record

### Label each round

Label a round as soon as a `clear` or `close call` reply lands, so an operator watching the board sees the pick, and before the next round is drawn, since `drawing.md` spaces that round from this one's section boxes and no verb moves a box once added. The label decides nothing. A correction carries no pick, so add nothing until the redraw.

Run `frameboard section --help` once in the run. When it lists `add` and `tone`, wrap each group of the round's page in one section, through `frameboard section add <page> --name <name> --around <frames...>` with every width of the group's arm in `--around`, its case frames included on a rule round.

| Group                                           | `--name`      | `--tone`  |
| ----------------------------------------------- | ------------- | --------- |
| The judge's pick                                | `judge-<arm>` | `picked`  |
| The current set, when the judge did not pick it | `current`     | `current` |
| The lean, when it names an arm neither holds    | `lean-<arm>`  | none      |

A lean is only labeled where it splits from the pick, so the cases below cover where it lands.

- Name the current set's section `lean-current` when the lean falls on it, keeping its `current` tone
- Add no lean section when the lean matches the pick or reads `none`
- Give a round held with no pick its `current` and `lean` sections alone, once it is held
- Move the tone at once, as `### Ask by outcome` states for an overruled round, when the operator answers a close call mid-run with another arm
- Read a `name-taken` refusal as a page an earlier pass labeled, and leave it

Frameboard takes a section name of letters, digits, dots, dashes, and underscores, opening with a letter or digit, at most 64 characters, and refuses any other as `invalid-name`. Every name above keeps to it, so shorten an arm stem whose name would run past 64 rather than adding a separator the board refuses.

### Without the verb

A Frameboard whose `section --help` refuses, or lists no `add` and `tone`, runs every round unlabeled, since an unknown subcommand can print the top-level help and exit zero. Add no section and draw no banner frame, since a drawn banner is a frame the record keeps.

Say once, in the first round's turn, that the installed Frameboard has no `section` verb, so the board carries no pick labels until Frameboard is updated. A section that fails to add for another reason leaves that round unlabeled, named in the same turn.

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

End the run on one review of every held pick, ahead of the close. Each held round's page already carries the labels `### Label each round` drew, so read them there rather than labeling again, and add a section only where `### Ask by outcome` moves a tone.

### Ask by outcome

The question names what ships, round by round, rather than a list to accept.

1. Run `frameboard show` on each held round's picked frames, and list each round by the arm that ships and the judge's reason.
2. List a held close call first, marked as one, and a round with no pick as needing an arm the operator names under either outcome.
3. Name the lean beside a round only where it splits from the pick, as `ships <arm>, this session leaned <arm>`.
4. List each held round's notes beside its reason, so the operator decides on each fix or undrawn case in the same sitting.
5. Ask through the structured question surface with two outcomes, `Ship every pick as marked` first and `Change some rounds`, the second naming each round and the arm that ships instead.
6. Write each round's `Decision (operator)` line as the arm that ships, the judge's or the one the operator named.
7. Fill the `Operator` column of the judge's verdict table with `agreed` or the arm the operator named.

On an overruled round, move the `picked` tone so the page shows the decision. Clear it with `frameboard section tone <page> judge-<arm> none`, then set it on the section holding the operator's arm with `frameboard section tone <page> <section> picked`, or wrap that arm as `operator-<arm>` with `--tone picked` when no section holds it.

## The close

Send the judge the close once the batch review is written and the run's own close is sent, since the judge stays open until it arrives. A run that ends on a block sends the judge the close too, so no judge waits on a session that has stopped.
