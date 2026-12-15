---
name: write-workflow
description: Writes a Claude Code workflow script meant to run again and saves it to `.claude/workflows/`, loading the bundled `workflow-authoring` skill first and trying one agent before any full run. Use when asked to "save this workflow" or "make a reusable workflow". Do NOT use to run a one-off fan-out.
metadata:
  family: generate
---

# Write workflow

A workflow script is worth keeping when the same fan-out runs again on new input. This skill holds the toolkit's choices around that script, being when to keep it, where it goes, and what to try before a full run. The script API belongs to the bundled `workflow-authoring` skill, which Anthropic updates with Claude Code.

## Guards

- If this session has no `Workflow` tool, stop: `❌ No Workflow tool in this session, so no script was written. Workflows are turned off or unavailable here.`
- If the `workflow-authoring` skill does not resolve, stop: `❌ The bundled workflow-authoring skill is not available, so no script was written. Update Claude Code and re-run.`
- If the job runs once, stop: `❌ Not saved. A one-off fan-out needs no saved workflow, and Claude Code already keeps the script of each run under the session's own directory, outside the repository.`

Take the request's word on whether the fan-out repeats, such as a later batch, every branch, or a sweep on a schedule. Ask when it does not say. Never write a script from memory of the API on either of the first two stops.

## Steps

1. Load the bundled `workflow-authoring` skill with the Skill tool before writing a line of the script. Every call, option, and resume rule comes from that load and none from this body.
2. List the items the job covers and their sizes in this session, since a script reads no file itself and the batch size below is sized from them.
3. Draft the script per `## The script` below.
4. Run it on one agent with one item, the only run this skill starts. Report that agent's total tokens and its time from the run's usage line before writing or committing anything.
5. Size the batch from that reading, per `## Batching`, and report the batch size and the projected total for the whole job.
6. Save the script per `## The save`.
7. Commit the saved file through `canon:git-commit`, since an uncommitted workflow reaches no other clone. Report it when that skill does not resolve.

A full run starts only on the operator's own ask. Invoking this skill asks for a saved script and one measured agent, so end on the output below and start nothing larger.

## The script

Everything that varies between runs arrives through `args`, so one file serves every later batch.

- Pass the item list, each path, the batch, and any output location through `args`. The saved file holds no path and no item list of the job it was first written for.
- Name the script in kebab-case for the fan-out it performs, never for the batch it first ran on.
- Give each reader a fixed output schema, so a later run returns the same shape.
- Brief each reader with the exact files it reads, and forbid search, commands, and writes in that brief.

### The reader's model

A read-only reader takes a small model at low effort. That is the toolkit's choice, laid over the bundled skill's own default of leaving the model unset.

- The reason is volume. A reader extracts from text it was handed, and the job pays for it once per batch.
- The spot check below is what catches the cost of that choice.
- Keep a stronger model for a stage that checks or judges what the readers returned.
- Leave the model unset on any agent that edits, decides, or plans, as the bundled skill says.

## Batching

Every agent pays a fixed start-up before it reads an item, being the project's instructions file and every installed rule. One item per agent pays that cost once per item, so batch items per agent to spread it.

| Reading from the one-agent test | What it sets                                        |
| ------------------------------- | --------------------------------------------------- |
| Total tokens less the item's    | The fixed start-up each agent pays                  |
| The item's own tokens           | How many items fit beside that start-up in one read |

Batch by size rather than by count when the items are uneven, since the test read one item and says nothing about the largest.

### A reported run

One project read 157 video transcripts this way, and its figures show the lever.

| Run       | Items | Item tokens | Total tokens |
| --------- | ----- | ----------- | ------------ |
| Cost test | 1     | about 7k    | 61k          |
| One batch | 8     | about 30k   | 91k          |

About 50k of each agent was start-up. The report's own projection put one agent per item at about 9.6M tokens, against about 1.5M batched. Both rows and that projection are one project's, so measure the job in hand rather than reusing them.

## The save

Write the script to `.claude/workflows/<name>.js` from the project root, where Claude Code loads it as `/<name>` for everyone who clones the repository.

- Claude Code protects the project's `.claude` folder, so the write may prompt, or be refused in a session that cannot ask.
- On a refusal, report it and print the path of the session's own copy of the script, which the run's result names.
- Then name the operator's own save, being `/workflows`, the run, and `s`, which writes the same file.
- Never route around a refusal with a shell write, another folder, or a renamed file.

## The spot check

A small reader can copy one item's wording onto another and garble a name it only half read.

- Read the test item's source beside the agent's result before trusting the shape.
- Check a doubtful result of any later run against its source before writing it anywhere.
- Raise the reader's model when the check fails often enough that rereading costs more than the small model saved.

Read `${CLAUDE_SKILL_DIR}/references/adopted.md` only when extending this guidance or arguing against a rule in it. It records which sources were adopted, which declined, and where each figure above came from.

## Output

End on these lines, with the second naming the refusal in place of the path when the save did not land.

```plaintext
🧪 One agent, one item: <tokens> tokens in <seconds> s
✅ Saved: .claude/workflows/<name>.js, run as /<name> after /reload-skills
📦 Batch of <n> per agent, about <total> tokens projected for <items> items. A full run starts on your ask.
```
