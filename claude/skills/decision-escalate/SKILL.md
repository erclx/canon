---
name: decision-escalate
description: Collects every open decision turning on the operator's preference and asks them in one batch, then waits. Use when asked to "escalate this", "ask me the open questions", "what do you need from me", or "stop and ask before you pick". Do NOT use for a call it can decide. Do NOT auto-trigger.
metadata:
  family: decide
---

# Decision escalate

Put every open decision that belongs to the operator as one batch, each carrying its options and a recommended default, then stop until the batch is answered.

One batch is the whole point. A session that asks one question, acts, then asks the next spends the operator's attention once per decision and hides how many are open.

## Guards

- If nothing is open, stop: `❌ Nothing to escalate. Every open call is one this session can make.`
- Escalate only a decision whose answer turns on the operator's preference. A judgment call the session can weigh between two or three options is a pick taken without asking, its tradeoff in a sentence.
- Escalate only what is open now. A decision already taken this session goes to the artifact that records it rather than back to the operator.
- Do not act on any decision in the batch before it is answered. Continue the work that depends on none of them.
- Do not escalate a question the session can answer by reading the repository. Read first, and escalate what the tree does not settle.

## Step 1: collect what is open

Sweep the session for every decision still unmade. The usual sources:

- A plan question whose answer turns on preference rather than measurement
- A fork the session parked to keep moving, where both branches still ship
- A default the session took silently that changes what the operator receives
- A scope boundary the request left ambiguous, where the two readings produce different work

Drop anything the session can settle. What survives is the batch.

## Step 2: shape each question

Each entry carries a short header naming the axis, the question itself, and two to four options. An operator scanning four questions needs an axis on each to tell one from the next.

- Put the recommendation first and mark it, so the operator can accept it at once
- Give every option its cost beside what it means, the recommended one included
- Never write the free answer as an option, since the question tool adds its own and a written one spends one of the four

Cap the batch at four. A structured question tool takes four, and a batch past that is a session asking to be redesigned rather than answered. When more than four are open, send the four blocking the most work and say in one line how many are held.

### A question settled by looking

Options judged by eye are drawn before they are asked about, since a described option hides what the operator would be choosing. Any session asking one follows this, a planner included.

- Draft and render the options through `canon:design-pick`, whose pick question becomes an entry in this batch. A question escalated here counts as one the operator has to make.
- Name the page and each option's frame in the question and its options, so nothing depends on the message above it
- Put one drawn question in a batch, beside any asked in words, and count the other drawn ones as held, since frames on several pages send the operator hunting
- With neither `frameboard` nor `bunx` on PATH, show one picture holding every option, and say the board was not available
- Ask in words, and draw nothing, when the options have no visible form, such as a name or a limit

### Answers that go together

When several answers can go together, ask for one choice whose first option is the suggested set. A question with several ticks and no set leaves the operator to build the combination, and they answer by asking what you suggest.

- Name in the set what it holds and what it leaves out, so an operator who wants another mix can say so in the free answer
- Fill the remaining options with the other combinations worth choosing, each with its cost. The suggested set counts toward the four.
- Allow several ticks only when you have nothing to suggest, as on a question of pure taste, and say in the question that no pick is suggested
- Ask a plain single choice when the answers exclude each other

## Step 3: put the batch

Put every question in one turn, never splitting the batch across turns or asking the first while the rest stay unstated. Send the batch through a structured question tool wherever the session runs on one, and write the shape below where it does not. One call carries the whole set, one entry per decision, so the operator answers them together.

The test is the surface rather than the project's instruction file, since a session can reach the tool in a project whose file never names it.

### The fallback shape

Batch shape on the fallback surface:

```plaintext
<N> open decisions. <M> held.

1. <axis>: <question>
   a. <option> (recommended): <what it means>, <what it costs>
   b. <option>: <what it means>, <what it costs>

2. <axis>: <question>
   a. <option> (recommended): <what it means>, <what it costs>
   b. <option>: <what it means>, <what it costs>
```

### Text up for approval

A question call can hide the message above it, so an operator asked to approve text there approves something unseen. This covers any draft put up for a yes, such as a rule, a reply, or a plan passage.

- Put the text last in the turn, with no question call after it, and let the operator answer in chat
- Never point a question at text above it, as in "does the draft above work". Carry what the choice turns on inside the question and its options.
- Past a few lines, offer a board page with old and new side by side when `.canon/board/` exists at the main root, reached per `${CLAUDE_SKILL_DIR}/../design-pick/references/board.md`
- With no board, end the turn on the text

## Step 4: wait

Stop after the batch. Do not answer on the operator's behalf, do not act on the recommendation because it is the recommendation, and do not fill the wait with work the batch would invalidate.

An operator who answers some and not others has answered those. Continue on the answered ones and hold the rest.

## Step 5: record and continue

Restate each pick in one line, then continue the work.

A pick that changes a written artifact goes into it under the rule its own standard sets, and a pick that settles nothing written stays in the session.

- Record an answer to an open plan question per `### Overrides and settled questions` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`

Output after the answers land:

```plaintext
✅ <N> decisions answered
<axis>: <pick>
<axis>: <pick>
<M held, restated in one line each>
```
