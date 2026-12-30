---
name: plan-change
description: What feature planning is for, the gaps it closes, and why it stops before implementing
---

# Plan change requirement

## Gap

Implementation starts before anyone knows what it touches. A session rediscovers a settled constraint halfway through, and an ambiguity gets resolved silently in whichever direction the first edit went. A feature stacked into pull requests over the same files pays the review cost once per slice. Each repeat invocation re-sends the whole body.

A constraint naming a surface to leave alone forbids two acts at once, conforming it and retargeting a pointer into it. A plan names a review case nothing in it handles, or misses a page still telling the old behavior. A vague ask reaches the plan with no checkable criterion, and a decision rests on recalled practice.

## Must

- Read the Claude setup and the domain's context entry, run the existing thing once read-only, scan source, and name each file touched with its reason, checking each new path against the layout guidance
- Reframe a vague ask as success criteria the verification carries, ask when none can be predicted, and quote the tool's own docs behind each outside behavior the plan states, or mark it unverified
- Slice by user-visible path with the riskiest batch first, and fold a stacked batch sharing most of its files into its parent unless the plan says why they differ
- Match each review case to a listed file or settled wording, list each page telling the old behavior beside the callers, and hand the operator a check only for a decision, taste, or access
- Surface each ambiguity as a numbered question with a suggested answer and an empty slot, and stop at the plan, with every guard and the write scope in the body and step detail in references

## Must not

- Implement, or edit any file the plan describes
- Read directories speculatively, since context spent on files the feature does not touch is context the plan does not get
- Run a form that writes to the tree being planned against, since a planner writes its plan and nothing else
- Bundle independent concerns into one plan, outside a bundle row the operator agreed to
- Restate the plan in chat during follow-up rounds, since the file is the source of truth

## Out of scope

- Executing the plan, which `auto-ship` owns
- Creating a task for the plan, which `task-create` owns
- Reconciling the context entries after the work lands, which `context-sync` owns
- Marking the board, which `task-complete` owns
