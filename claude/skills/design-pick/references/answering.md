---
title: Taking the answer
description: How a design-pick round takes its answer, covering the wait for a live judge, whose call a taste pick is, the one-sentence restatement of a reworded pick, the earlier arms a reopened question names, what holds a pick, and the one time a run asks whether a design is settled
---

# Taking the answer

Read at Step 4 before the pick question goes out, and again as each answer lands. An answer read too fast costs a redrawn round.

## Wait for a live judge

A run with a judge holds the operator's question until the judge's reply on that round, and `judge.md` beside this file routes the reply. A round sent to both at once gets picked before the verdict can help.

- Ask for the one-time idle notice on the message that carries the round, which is `notify_when_idle` on the `SendMessage` tool. It arrives by itself when the judge finishes its turn or exits.
- End the turn after the send, since the reply or the notice wakes the session
- Treat a question from the judge as a reply. Answer it, and ask for the notice again on that message, since each request brings one notice.
- Read the reply when both land, and ask the operator when the notice comes with neither a verdict nor a question
- Read a notice saying the subscription expired as a timer that ended, and take the steps below from there

### Without the notice

Take a timer instead where the client offers no such notice, or the judge runs on another machine, which the notice does not reach.

- Start a 20 minute timer in the background as the round goes out, such as `sleep 1200` with a tool timeout past it, and stop it when the reply lands
- When the timer ends first, read the judge's row in `canon sessions list --json`. Give a judge reading `busy` one more timer, and ask the operator now on any other reading.
- Ask the operator when the second timer ends, whatever the row reads, and at once when the judge has ended

### Asking with no verdict

The question then goes out without the verdict, and a late one can still arrive.

- Say in the question that the round carries no verdict when it goes out without one
- Report a late verdict in one line when it differs from the operator's pick, naming both arms, and leave the pick as the operator gave it
- Say nothing of a late verdict that agrees

## Whose call it is

Take no pick on the operator's behalf when two arms are both defensible and the difference is taste. That call is theirs, and a silent one is the failure this skill exists to prevent.

## Reading the pick

- Read the selection when the answer points at the board, such as "the selected one", which `board.md` beside this file maps to a pick, a revert, a correction, or no answer
- Hold a pick while any of its frames scrolls sideways, measured before Step 6 as `widths.md` beside this file states, and carry it into Step 5 naming each width that failed

### Restate a reworded pick

An answer in the operator's own words, such as "the second but calmer", has more than one reading. Say in one sentence what you took it to mean, naming the arm it starts from and what changes, before drawing anything.

- Keep it a statement and carry on drawing in the same turn, since a second question costs the operator more than the sentence saves
- Ask only when the answer points two ways, with each reading as an option of one question
- Skip it for an answer that names an arm by its id or its label and asks for no change, since nothing was reworded

### Look back when a question reopens

A question reopens when the operator goes back on a pick or asks for something the current round does not hold. Read every earlier round on the question's page against the new wish before drawing.

- Name each earlier arm that already meets the wish, by its id and its round, in the same turn as the restatement
- Offer each one in the next question beside the fresh arms, without drawing it again, and mark its frames with `frameboard show`
- Say that no earlier arm meets it when none does

## Ask once whether a design is settled

Ask once whether the design is settled, then wait for the operator to say so. Repeating the question on every message presses them to close a design they are still weighing.

- Never add the question to a later message, whatever that message reports
- Read an answer that asks for a change as not settled yet, and draw the change without asking again
- Ask once more, for the new version, when the operator reopens a design they had called settled
- Keep asking for a yes before a change to the full prototype, since that yes approves the change and says nothing about the design being settled
