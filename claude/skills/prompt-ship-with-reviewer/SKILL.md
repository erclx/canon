---
name: prompt-ship-with-reviewer
description: Ship this session's work as a draft pull request and settle it with a reviewer, with no orchestrator
argument-hint: '<optional: a fact the reviewer needs, such as what merges first>'
disable-model-invocation: true
metadata:
  family: parallel
---

Ship what this session built as a draft pull request. If there's no plan, put what I asked for under "For the reviewer", in my own words, so the review can check it.

Then start its reviewer in the background the way `${CLAUDE_SKILL_DIR}/../role-orchestrator/references/orchestrator-review-dispatch.md` and `orchestrator-reviewer-launch.md` beside it state, with the UI reviewer beside it only where those call for one.

- There is no orchestrator and no task row, so I'm giving you the go to start them yourself, with you as their controller.
- Settle the findings with them until every review closes.

Bring me only the choices that are mine. If a review is still open after three rounds, stop and tell me what's left. When it's done, tell me in a few lines what the review caught and what changed. Never merge, that's my call. $ARGUMENTS
