---
title: Adopted and declined
description: Which sources on Claude Code workflows this skill adopted, which it declined, and where each token figure came from, so a later session extends the position instead of re-deriving it
---

# Adopted and declined

External sources were read and filtered rather than imported. This file is the record, and a later session extending the skill adds to it rather than re-arguing an item settled here.

## Adopted from Anthropic's pages

### The workflows page

[Orchestrate subagents at scale with dynamic workflows](https://code.claude.com/docs/en/workflows.md) states what a saved workflow is and what a run costs.

- A script saved to `.claude/workflows/` in the project is "shared with everyone who clones the repo". Adopted as the save folder.
- "The workflow runs as `/<name>` in future sessions from either location." Adopted as the name the output line gives.
- The person saves a run from `/workflows` by selecting it and pressing `s`. Adopted as the fallback a refused write hands the operator.
- A saved workflow reads its input from the `args` global. Adopted as the rule that everything varying per run arrives through it.
- "To gauge the spend before committing to a large task, run the workflow on a small slice first". Adopted as the one-agent test.

### What the same page says of a run's script

The page also settles where an unsaved script lives and when a saved one loads.

- Claude Code writes each run's script under the session's directory in `~/.claude/projects/`. Adopted as the reason a one-off needs no save.
- `/reload-skills` re-reads the workflow directories in the current session. Adopted in the output line.
- Asking for a smaller model on stages that need no stronger one is among its ways to control model cost. Adopted as support for the reader's model.

### The permission modes page

[Choose a permission mode](https://code.claude.com/docs/en/permission-modes.md) lists "`.claude`, with a few exceptions" among protected directories, and the exceptions name no workflows folder. A write there prompts in the manual modes, goes to the classifier in auto mode, and is denied in the mode that never asks. Adopted as the save's warning and its fallback.

### The tool's own description

The `Workflow` tool's description lists the opt-ins the harness accepts, and one is that the person "invoked a skill or slash command whose instructions tell you to call Workflow". The workflows page does not list that route. Adopted as what lets this skill start its one-agent test, and as the reason its description claims saving alone.

## Deferred to the bundled skill

The `workflow-authoring` skill that ships with Claude Code holds the script API, the resume rules, and the quality patterns. This skill loads it and restates none of it, so a platform change reaches a session through that load.

- It says agents "get the same CLAUDE.md files injected at start that you did". Adopted as the mechanism behind the fixed start-up cost.
- It says of the model option, "Default to omitting it". Kept for every agent but a read-only reader, where the house choice below lays a small model over it.

## The reported run

The token figures in the body come from one run a project reported to the toolkit as feedback. It read 157 video transcripts with one small-model reader per batch, and its harness usage lines gave the numbers.

| Figure                          | Where it came from                           |
| ------------------------------- | -------------------------------------------- |
| 61k tokens for one item of 7k   | The run's cost test, one agent on one item   |
| 91k tokens for eight items, 30k | The run's first batch                        |
| About 50k of start-up per agent | The report's own subtraction of those totals |
| About 9.6M against about 1.5M   | The report's projection over 157 items       |

The toolkit has not measured these again. The same report named the reader copying one item's wording onto another and captions garbling place names, which is where the spot check comes from.

## House choices

No source states the rules below, so each is the toolkit's own call.

| Rule                                | Source                                                    |
| ----------------------------------- | --------------------------------------------------------- |
| Save only a fan-out that runs again | House choice: a one-off already persists with its session |
| One agent on one item before a save | House choice: the page's small slice, cut to its smallest |
| A small model at low effort to read | House choice: differs from the bundled skill's default    |
| Batch by size when items are uneven | House choice: the test reads one item only                |
| Never route around a refused save   | House choice: the folder is protected on purpose          |

The reasons behind the two that cost something follow.

- The reader's model trades accuracy for volume. A reader extracts from text it was handed, the job pays for it once per batch, and the spot check catches the errors a small model makes.
- One agent is the smallest slice that still pays the fixed start-up, so its reading splits a run's cost into the part batching spreads and the part it cannot.

## Declined

Each item below was read and left out, with what would bring it back.

### A rule for when a session may run a workflow

Declined because the harness already holds the opt-in, so a rule could only restate it. Every rule also loads into every workflow agent, which is the start-up cost the reported run measured. A session starting a workflow nobody asked for would revive it.

### A shared set of saved scripts

Declined because Claude Code already loads a project's workflows folder and a plugin's own, and one project's run does not show which shapes are shared. A second project writing the same batch reader by hand would revive it.

### A permission rule for the tool

Declined in both directions. A deny would end the case this skill serves, and an allow would skip the launch prompt in sessions that never asked for a workflow.
