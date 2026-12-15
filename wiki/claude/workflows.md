---
title: Claude Code workflows
description: Orientation to dynamic workflows, with the opt-in, the save folders, the off switch, and the toolkit's position on them beside the subagent deny
---

# Claude Code workflows

A dynamic workflow is a JavaScript script that fans work out to many subagents. Claude writes it for a task. A runtime then runs it in the background while the session stays free, and hands back one result when every agent is done. The script holds the loop and the intermediate results, so the session's context holds only the answer.

Source: [Orchestrate subagents at scale with dynamic workflows](https://code.claude.com/docs/en/workflows.md), read 2026-12-15. The script API is in the bundled `workflow-authoring` skill and not on this page.

## A workflow on the operator's ask is the supported fan-out

The toolkit denies the `Agent` tool so a session never starts a fan-out nobody asked for. A workflow is the fan-out it supports, since the platform holds the opt-in and this project adds no rule on top of it.

- A workflow starts when the person asks for one in their own words, types the `ultracode` keyword, runs a saved or bundled one by name, or turns ultracode on for the session
- A skill the person invoked may also say to start one, by the `Workflow` tool's own description and not the source page, which is how `canon:write-workflow` runs its one-agent test
- The keyword counts only in a prompt the person typed, never in a `-p` prompt, a scheduled task, or relayed text

## The subagent deny does not reach a workflow's agents

A deny on `Agent` blocks the tool a session calls to spawn a subagent. A workflow spawns its agents from the runtime, and a run under the toolkit's seeded settings started its agent and finished. See [permissions](permissions.md#blocking-subagents) for the deny itself.

- The seeded settings carry no `Workflow` rule in either direction, so the platform's own launch prompt governs
- `Workflow` and `Workflow(<name>)` are the permission rules that allow or deny a launch, the second for one saved workflow

## Saved workflows are commands in two folders

A script saved to `.claude/workflows/` in the project runs as `/<name>` for everyone who clones the repository, and one saved to `~/.claude/workflows/` runs in every project for one person. The person saves a run from `/workflows` by selecting it and pressing `s`.

- The project folder sits under `.claude`, which [permission modes](https://code.claude.com/docs/en/permission-modes.md) lists as protected, so a session's own write there can prompt or be refused
- A session whose write is refused hands the save to the person rather than writing elsewhere, which `canon:write-workflow` states
- The toolkit ships no saved workflow of its own and syncs none into a project

## Every installed rule loads into every agent

A workflow agent starts with the same instruction files the session did. The toolkit installs rules into a project, so part of each agent's fixed start-up cost is the toolkit's.

- One project reported about 50k tokens of start-up per agent, and a sixfold saving from reading eight items per agent rather than one
- Batching items per agent is the lever, and `canon:write-workflow` sizes the batch from a one-agent test
- That cost is why the toolkit adds no rule about workflows

## Turning workflows off

Three switches turn workflows off for one person, and the source lists what stops working with them.

- The Dynamic workflows toggle in `/config`
- `"disableWorkflows": true` in `~/.claude/settings.json`, or in managed settings for a whole organization
- `CLAUDE_CODE_DISABLE_WORKFLOWS=1`, read at startup

## Related

- [Claude Code subagents](subagents.md) for the worker a workflow orchestrates
- [Claude Code permissions](permissions.md) for the deny on `Agent` and the rule syntax
