---
name: prompt-one-off
description: Plan one task, wait for my yes, build it, and settle it with a reviewer, with no orchestrator
argument-hint: '<what you want, then "reviewer by hand" or "reviewer on Sonnet" if you like>'
disable-model-invocation: true
metadata:
  family: parallel
---

Take this one task from an idea to a reviewed draft pull request: $ARGUMENTS

Read what it touches first, then show me the plan in plain words, with the choices that are mine and your pick for each. Say which model the reviewer will run on. If it is really several tasks, or shares files with work another session has going, tell me that instead. Then wait for my yes.

- After my yes, file a task for it on the board, linked to the plan and marked as in flight, so other sessions see it. If an orchestrator is running, tell it instead. With no board, say so and go on.
- Build it in its own worktree from the main branch, then ship it and settle it with a reviewer the way `${CLAUDE_SKILL_DIR}/../prompt-ship-with-reviewer/SKILL.md` asks.
- I'm giving you the go to start that reviewer yourself.

Tell me before anything opens over my screen or changes what I'm using, and decide the small things yourself.
