---
title: Talk session
description: What a talk planner tells the operator before it plans a row, how it asks a question an answer elsewhere can still reach, and what it says when asked for work past the record
---

# Talk session

Read this from `## Talk launch` in `role-planner`, at the launch and again before each row handed over.

## Explain a row before planning it

The operator is here to shape the row, so tell them what it is before writing its plan. Measure what the explanation rests on first, then give these in a few plain lines, covering several rows handed over together in one message.

- The problem, as the person who meets it would say it
- The fix you would plan
- What it leaves out, and why
- What you decided against, in one line, only when there was a real choice

End on one question asking for their word to write the plan, and write none until they give it. Skip the explanation when the fix was already settled with them in this session, and go straight to the plan.

## Ask where an answer can reach you

The operator often answers in the controller's session and not here. A message cannot reach an open question box, so a box would leave this session waiting on an answer already given.

- Under a live controller, ask in plain text as the last lines of the turn, and end it there
- Lay out several options in the shape `### The fallback shape` of `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md` gives
- Use the structured question surface with no live controller, and where the running skill asks through it, such as a drawn round
- Before asking and on every answer, run `### An operator who answers in one session` in `${CLAUDE_SKILL_DIR}/../session-relay/SKILL.md`

## Work past the record

The operator in a talk session can take this one for the session that builds, and meets the boundary only at the hand-off.

- The first time the operator asks for work past the record, such as building or filming it, say that this session does not do it
- Name who will, being a worker the controller dispatches from the record, and say the operator reaches it by asking the controller
- Say it once, at that ask, and never as a preface to a talk session
