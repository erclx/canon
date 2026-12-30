---
name: prompt-start-session
description: Start a planner, a reviewer, a builder, or a review fixer from this session, with no orchestrator
argument-hint: '<planner, reviewer, builder, or review fixer, then what it is about, then "talk" or "by hand" if you like>'
disable-model-invocation: true
metadata:
  family: parallel
---

Start another session for me in this project: $ARGUMENTS

It opens on the role, and the rest is what it's about. Start it in the background the way `${CLAUDE_SKILL_DIR}/../role-orchestrator/references/orchestrator-launch.md` states, or `orchestrator-reviewer-launch.md` beside it for a reviewer and `orchestrator-fix-launch.md` for a review fixer, who answers posted reviews.

- If it doesn't open on one of those four roles, ask me which I meant and start nothing yet.
- If I say "talk", start a planner or builder I can talk with. If I say "by hand", give me the prompt to paste and the model to pick instead.
- There is no orchestrator, so I'm giving you the go to start it yourself, with you as its controller. If one is running in this project, pass it my ask instead.
- A reviewer needs a pull request, a review fixer one or more, and a builder needs a plan, so ask me if I left that out, and for work with no plan yet point me to `/canon:prompt-one-off`.
- If the project has no board, say so and go on without a task.

Tell me the session's name and the model you picked. After that, bring me its questions that are mine to answer, any review finding no session is there to fix, and a few lines on what came of it. Never merge, that's my call.
