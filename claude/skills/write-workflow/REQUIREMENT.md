---
name: write-workflow
description: Why a session asked to keep a fan-out needs the toolkit's choices on when to save a workflow script, where, and what to measure first, and where those choices stop short of the script API
---

# Write workflow requirement

## Gap

Without this skill, a session facing a read too large for one context writes its fan-out script from scratch and learns the cost by trial. Nothing it loads says when a script is worth keeping, so a one-off lands in the repository and a script that will run again is lost with the session.

A session that does keep one writes the first job's paths into the file, so the next batch needs an edit. It starts the full run with no measured agent behind it, and it pays the project's whole instruction set once per item because nothing told it to batch.

## Must

- The bundled `workflow-authoring` skill loads before any script is written, and the run stops with a message where that skill or the `Workflow` tool is absent
- A saved script takes everything that varies per run through `args` and holds no path or item list of its first job
- One agent runs on one item and its tokens are reported before anything is saved, committed, or run at size
- A refused save is reported with the session's own copy of the script and the operator's save from the run list
- Each figure and each choice differing from the bundled skill names its source in `references/adopted.md`

## Must not

- Restate a script API call, a resume rule, or a quality pattern, which Anthropic owns and updates with Claude Code
- Start a full run, which waits for the operator's own ask
- Save a script for a job that runs once
- Write the script anywhere else when the workflows folder refuses the write

## Out of scope

- The script API, the resume rules, and the quality patterns, which the bundled `workflow-authoring` skill owns
- Writing the commit message for the saved file, which `git-commit` owns
- A permission rule for the `Workflow` tool, which `update-config` owns
