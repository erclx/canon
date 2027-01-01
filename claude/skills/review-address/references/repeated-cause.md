---
title: Check every place a repeated cause reaches
description: Step 2 of review-address on a finding whose cause repeats a recent fix, which lists every place that cause reaches, then fixes them together or reports the rest as one row
---

# Check every place a repeated cause reaches

Step 2 of `review-address`, read when a finding's `Cause:` line ends on `Repeats` and names an earlier fix. The cause was fixed once in one place and came back in another, so fixing this place alone invites a third.

## List the places

1. Read the earlier fix, and say what the code it changed had in common with the code in the finding.
2. Search the whole project for that shape rather than the files in the diff, such as every caller of one function or every handler that applies a reply.
3. Settle each place by reading it, or by a failing test, as broken, safe, or not checked. Say what makes a safe one safe.

When the two causes turn out to differ, say so in the finding's reply line with the fact that separates them, and skip the rest of this page. The fault itself is still fixed.

## Fix them together or hand the rest over

- Fix every broken place inside the plan's scope in this change, at the shared point where one exists, with a test for each place
- Report the broken and unchecked places outside that scope as one row, never one each, and build none of them
- Send the row to the controlling session with its title, origin, and surface, per `## Scope after dispatch` in `${CLAUDE_SKILL_DIR}/../role-worker/SKILL.md`
- Name the row in the Step 8 output when the launch named no controller, since it reaches nobody otherwise

The row holds nothing, so this pull request merges without the places it names.

## Say what was checked

The finding keeps its one reply line. Put the list after the findings in the reply, so the reviewer reads it beside the fix:

```markdown
**Places this cause reaches**

- `src/list/reload.ts`: broken, fixed here
- `src/board/reload.ts`: safe, since it drops a reply older than the last save
- `src/export/poll.ts`: broken, outside this plan, left as a row
```

A list holding only the finding's own place is an answer too. Write that line, with what was searched.
