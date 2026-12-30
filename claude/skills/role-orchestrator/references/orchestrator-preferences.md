---
title: Orchestrator preferences
description: What belongs in the operator's preferences file, where every other choice goes, how a line reads, when one replaces another, the word cap, and the check to run after a write
---

Read this before every write to `.canon/dispatch/preferences.md`, whether an answer arrives mid-wave, at a kickoff, or at a handoff. The operator reads the file at a glance and corrects it, so it stays short enough for that.

# Operator preferences

## What belongs

A line belongs when it passes all three tests. Write no file when no choice passes them.

- The operator chose it, in words this session can quote
- It lasts past the wave it was said in
- It differs from what canon does by default, or from what a runbook states

### Where the rest goes

A choice failing a test has a place of its own, or none.

| What the operator says                             | Where it goes                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| "Only ask me for what I alone can do"              | `preferences.md`                                                   |
| "UI reviewers on Sonnet", or background or by hand | The role's line in `launch.md`, per `orchestrator-saved-launch.md` |
| "Merge these three", "no new reviewers this wave"  | The session map, with its `(until <event>)`                        |
| "This row waits for that one"                      | The task board                                                     |
| A rule builders must follow too                    | `.claude/rules/project/`, through a worker, since it is tracked    |
| Something canon already does                       | Nowhere                                                            |

A choice for one wave waits in this conversation until the handoff writes the map, per step 1 of `## Write the map` in `orchestrator-handoff.md`.

## How a line reads

Each choice takes one bullet under `# Operator preferences`, written as a short instruction in the operator's voice.

- Quote the few words that carry the choice, as proof the operator said it. Cut a long quote down to them, and quote the option picked where the answer was a pick.
- Leave out the date and the reason
- Hold the file to about 10 lines and at most 150 words

```markdown
# Operator preferences

- Show me each pull request's link before a merge. "look at the prs first"
- Never tell me how full a session is. "stop raising context"
```

## Write a line

1. Read the file right before the write, since another turn may have changed it.
2. Compare the new choice with every line there.
   - A changed choice replaces its old line, and is never added below it
   - Merge two lines only when they ask for the same thing, keeping the operator's words. Lines that look alike and ask for different things stay apart.
   - Leave every other line as it stands
3. Write the file through the main-root route `session-worktree` states, without asking first.
4. Run `canon records validate preferences` and read `over` in its `length` report.
   - Past the cap, shorten the quotes, merge what repeats, and move out each line that fails a test above. Then run it again.
   - Never drop a choice that still passes the tests to reach the cap. Show the operator the count and ask which one goes.
   - A `canon` older than this page refuses the kind as `unknown-kind`, so count the words by eye and say the check did not run
5. Name each line replaced, merged, or moved in the reply of the same turn, old wording beside new, so a wrong merge is easy to see.
