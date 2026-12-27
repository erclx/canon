---
title: Judge routing
description: The design session's half of a run with a judge beside it, covering a judge named at launch, started here, or joining mid-run, each round's pictures, route, and board labels, one build per verdict, hold-all, product questions, app findings, the batch review, and the close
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

### Start a judge from here

An operator may ask this session itself to start a judge. Launch it with the brief under `### Add a judge mid-run` in `${CLAUDE_SKILL_DIR}/../role-orchestrator/references/orchestrator-design-launch.md`, giving this session's sessionId as both the controller and the design session. Send it the next round.

## Each round

Write this session's lean, the arm it would pick or `none`, to `leans.md` beside the verdict file before sending the round. A lean written after the reply reads the judge's pick back as agreement, so the batch review could never show a split.

- Name neither that file nor the lean in anything the judge reads, since a judge that saw the lean cannot be shown to differ from it
- Copy the lean into the round's `Lean` cell once a pick or a second correction lands, and never on a first correction, since the redraw is still to be judged
- Add the row and its lean yourself when the judge ends without replying

Then send the judge the finding the round settles, its frames by name, the picture folder below, and this session's sessionId for the reply, through `canon:session-relay`. On a rule round, name it a rule round and list its case frames and each fixed value no record line backs, per `rule-rounds.md` beside this file.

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

### Send readable pictures

A composite of a whole round shrinks past reading when a model opens it, so it stays for the operator and the judge gets one picture per frame. Hide earlier rounds first, as `drawing.md` states for a composite.

```bash
frameboard capture --page <page> --root <board> --project <project> --out <folder> --json
canon capture <url>/frames/<project>/<page>/<frame>.html --sections --selector body --width <px> --color-scheme <theme> --out <folder>/<frame>-<theme> --json
```

- Run the first on every round, which writes each frame in both themes
- Add the second for a frame that scrolls or stands taller than 2,400px, once per width and theme, with `--selector body` since the default skips what sits outside `main`
- Say that a round about a sticky or fixed part is read from the first command's pictures, since the second hides those parts

### Carry the notes

A reply may add `Notes`, per `${CLAUDE_SKILL_DIR}/../role-judge/references/design-rounds.md`. A note never changes which route above the reply takes.

- Carry each note with the round on every route, beside the pick and reason in a close call's question and in the batch review
- Draw a note naming a missing arm as a round of its own and send it to the judge, asking nobody, since a missing arm found at the batch review costs a second sitting
- Keep a note marked as the judge's read marked that way wherever it is carried, so taste never reads as the record

### Label each round

Every group already sits in its section from the draw, per `sections.md` beside this file, so a verdict changes only what the pick marks. Label a round as soon as a `clear` or `close call` reply lands, so an operator watching the board sees the pick, and before the next round is drawn. The label decides nothing.

- Set the `picked` tone on the section holding the judge's pick, the current set's included, with `frameboard section tone <page> <section> picked`
- Rename the section holding this session's lean to `lean-<arm>` where the lean splits from the pick, with `frameboard section rename`, keeping its tone. A lean on the current set reads `lean-current`.
- Rename nothing when the lean matches the pick or reads `none`
- Set no `picked` tone on a round held with no pick, and rename its lean alone
- Move the tone at once, as `### Ask by outcome` states for an overruled round, when the operator answers a close call mid-run with another arm

A correction carries no pick, so change nothing until the redraw is judged. A Frameboard with no `section` verb takes the route `## Without the verb` in `sections.md` states, and the round goes to the operator with its pick in words.

## One build per verdict

A page that changes while the judge drives it earns a verdict on a build already gone. This section covers a served page or prototype, and a round of still frames alone carries no build number.

- Show a build number on the page, and raise it on every save, never reusing one however close two saves fall
- Send the number with the round and the path of the file behind the page, and send each later build too, since the judge gives no verdict on a number no message named
- Leave the files the judge drives alone until it replies, drawing another round meanwhile, and end the hold when the judge goes silent or ends
- Make an operator's change at once, since it never waits on a judge. Raise the number and message the judge before saving, so it repeats what the change touched.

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

A judge in app mode sends findings on the running app or prototype, beside the pick when the round also has frames. Each finding is the judge's report, never yet a finding of this run. Read them from `findings.md` beside the verdict file, and cite each by its `F` number, since a bare number is a round's or a change's.

- Name the page's live address in the round when it has one, with the operator's note on it word for word, since the judge checks the page against that note before clearing it
- Reproduce each finding the way an operator ask is, on the copy when one was made and on the served app only when it writes and shares nothing, then log it with source `judge`
- Reply to the judge with what this session saw when a finding does not reproduce, and log nothing
- Drop an unlogged finding the judge retracts, and reply to a retract of a logged one with the reproduction, since the log holds what this session saw
- Send the judge each redeploy as it goes out, so it re-checks every open finding against the new build

Before it drives, the judge asks what the page writes and who else is connected. Answer both, and make it a throwaway copy where the page writes or shares state.

- Make the copy per `${CLAUDE_SKILL_DIR}/../app-drive/references/isolate.md`, with its own data and a stand-in for each write that lands outside it, and send the judge its address
- Copy the page's folder outside the repository instead when git does not track it, such as a board prototype, since a worktree leaves it out
- Remake the copy from the build being judged before sending a redeploy or a numbered change, and send its new address, since an old copy reads a shipped fix as still open
- Stop the copy's server and remove the copy once the judge has its close, making a new one if a later change opens the judge again

## The batch review

End the run on one review of every held pick, ahead of the close. Each held round's page already carries the labels `### Label each round` drew, so read them there rather than labeling again, and change one only where `### Ask by outcome` says to.

### Ask by outcome

The question names what ships, round by round, rather than a list to accept.

1. Run `frameboard show` on each held round's picked frames, and list each round by the arm that ships and the judge's reason.
2. List a held close call first, marked as one, and a round with no pick as needing an arm the operator names under either outcome.
3. Name the lean beside a round only where it splits from the pick, as `ships <arm>, this session leaned <arm>`.
4. List each held round's notes beside its reason, so the operator decides on each fix or undrawn case in the same sitting.
5. Ask through the structured question surface with two outcomes, `Ship every pick as marked` first and `Change some rounds`, the second naming each round and the arm that ships instead.
6. Write each round's `Decision (operator)` line as the arm that ships, the judge's or the one the operator named.
7. Fill the `Operator` column of the judge's verdict table with `agreed` or the arm the operator named.

On an overruled round, move the `picked` tone so the page shows the decision. Clear it with `frameboard section tone <page> <section> none`, or `current` where the judge picked the current set, then set `picked` on the section holding the operator's arm.

Then mute each answered round that has a later round below it on its page, renaming its winner to end on `-picked` first, as `## Tones` in `sections.md` states. The hold kept it bright past the draw that would have muted it.

### Lock the finished version

Lock the picked frames, and send the controller the pick, only once the judge has passed the finished version, in place of the lock Step 6 of `SKILL.md` runs. A planner reads the lock as final, so a design still changing costs an amended plan.

- Read it as passed when the judge's own pick stands unchanged, or it agreed to every numbered change since, an operator's other arm counting as one
- Lock on the operator's word alone when the run has no judge, when the judge is silent or gone, or when they release the pick over a `disagree`

### When the picks answer an intake

A batch review whose picks leave no item unread in an intake folder closes that folder too. Put the grouping and the reach questions in the same call as the outcomes, per `${CLAUDE_SKILL_DIR}/../plan-intake-answer/references/ship-together.md`, and land both in the folder's overview, so the intake walk asks neither again.

## The close

Send the judge the close once the operator ends the session and the run's own close is sent. An operator calling the design locked, or finishing the batch review, has not ended the session, since changes keep arriving after both. A run that ends on a block sends the judge the close too, so no judge waits on a session that has stopped.

### A change after the lock

A change made once the design is called locked goes to the judge like any round, whether or not the close already went out. A judge that has its close opens again on that message.

1. Number each change, counting on from the last one sent, and send the list with where each shows, being its frames or a live address.
2. Ask for `agree` or `disagree` on every number. Never ask the judge to write only on a fault, since its silence would then read as approval.
3. Read a number with no reply as unjudged, and ask for it again by number.
4. Take a `disagree` to the operator with its reason, since the change was their ask, and send a reworked change under a new number.
5. Unlock each frame a change reworks with `frameboard frame lock <ref> --off`, and lock the final frames once that change is agreed.
6. Send the close again when the operator ends the session, if a change opened the judge after the last one.

Tell the operator which changes are judged and which are not, by number, in every reply that hands over a change and again before the session ends. Report each change as unjudged when the judge session is gone or silent, and never as passed.
