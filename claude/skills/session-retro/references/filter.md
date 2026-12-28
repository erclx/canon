---
title: Retro filter
description: The six tests a session-retro candidate must pass to be proposed, the cost floor that sorts survivors into reports and a digest, and the fixed shape of the lists
---

# Retro filter

Applies to every candidate `session-retro` collects. A candidate is proposed only when all six tests hold. Run them in order and stop at the first that fails, recording it.

## Tests

1. **Observed cost.** The friction cost this session something that happened. A plausible failure names nothing.
   - The cost is an extra session, an extra review round, a wait, a wrong output, or an operator intervention
2. **Toolkit cause.** A skill, the CLI, a rule, a template, or a default caused it.
   - Friction the project caused fails here, and is offered for the project's own board through `task-create` instead
3. **Recurs.** It was seen twice or more, or once on a path every later session takes, such as a fixed default or a contract step.
4. **Fix direction.** A concrete change can be named, even roughly.
5. **Not already filed.** No open feedback issue covers it, and on a board arm no open row does either. A candidate one does cover passes as a follow-up on that issue or open row rather than failing.
   - An open digest, per `## Digest` below, covers nothing. A candidate matching one of its lines passes as graduated, never as a follow-up on it.
6. **Not a plain slip.** Where clear guidance existed and the session missed it, the candidate passes only when the surface made the slip easy.
   - The shortlist names that surface, such as a runbook missing from the index a session is told to read

Test 5 passes on its own when the open-issue or open-row match did not run, with the shortlist saying so.

## Merge by surface

Merge survivors naming one surface into one candidate before sorting, since two reports on one skill or verb split the evidence a fix needs. The merged candidate carries both lines of evidence, and its cost is the sum of both.

## Cost floor

Sort each survivor by what it cost rather than by how many there are. A count drops a strong candidate past it and passes a weak one under it.

- A survivor clears the floor when it cost an operator intervention, an extra session, a relaunch, an extra review round, about five wasted calls, or a wrong output a later step undid
- One that clears it goes under `## Worth filing` as its own report, highest cost first, with no limit on how many
- One below it goes under `## Digest`, a single record per retro holding every such line

The dropped list holds only candidates that failed a test. The floor sorts survivors and never drops one.

A graduated candidate clears the floor whatever it cost, since seeing it in a second retro is the recurrence the digest was waiting for. It goes under `## Worth filing` as its own report.

## Digest

The digest files as one record through the same route as a report, carrying the fixed phrase `minor friction digest`, so a later retro's Step 3 match recognizes it with no new field.

- Through `canon feedback`, `### Surface` reads `plugin skill, minor friction digest`, which the command turns into the title of the issue or the task
- Through `task-create`, the row's title reads `Minor friction digest`, which `canon tasks list` shows
- `### Observed` holds one line per entry with its cost, and `### Proposed fix` holds one fix line per entry

Omit the digest when no survivor sits below the floor. An open digest is left as it is when a line graduates from it.

## Shape

Render both lists as markdown, so a terminal shows each title in bold and each candidate on three short lines.

```markdown
## Worth filing

**1. <short title>** (<origin>, <repo>)

- **Cost:** <what it cost this session, with the number>
- **Fix:** <direction, one sentence>

## Digest

- <short title>: <what it cost, with the number>. Fix: <direction>

## Dropped

- <candidate>: <the test that dropped it, in plain words>
```

The `<origin>` reads `new`, `follow-up on #n`, `follow-up on the open row <title>`, or `graduated from the open digest <#n or row title>`.

Omit the `## Worth filing`, `## Digest`, or `## Dropped` heading and its list when it holds nothing. When the match did not run, put its line above the first heading.
