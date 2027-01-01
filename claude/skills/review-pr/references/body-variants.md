---
title: Body variants for the review comment
description: The callout every body opens on, the Testing, reviewer, and left for later blocks a pass may carry, and the close-out bodies for a pass carrying nothing, only minors, a withdrawal, or only answered reviewer requests
---

# Body variants

Step 4 of `review-pr`, beside `post.md`. That file names the body file and gives the shape a finding-carrying pass takes, and this one holds the callout, the blocks, and the close-outs that vary it.

## Contents

- [The callout](#the-callout)
- [The testing block](#the-testing-block)
- [The reviewer block](#the-reviewer-block)
- [The left for later block](#the-left-for-later-block)
- [Close-out bodies](#close-out-bodies)

## The callout

Every body opens on a two-line callout under its heading, its type and one bold sentence. Take the first row that applies, in the singular for one.

| Case                                  | Type      | Sentence                     |
| ------------------------------------- | --------- | ---------------------------- |
| A critical finding is owed            | `CAUTION` | `N critical findings to fix` |
| Any other finding is owed             | `WARNING` | `N findings to fix`          |
| A question or a request alone is owed | `WARNING` | `N questions to answer`      |
| A close that withdrew a finding       | `TIP`     | `All N findings settled`     |
| A close after fixes                   | `TIP`     | `All N findings fixed`       |
| A close with no finding before it     | `TIP`     | `No findings`                |

The sentence follows three rules:

- `N` counts what is owed now, a finding still open in its thread included, and a close counts every finding raised before it
- A red callout names the critical findings alone, since the count line under it carries the rest
- Leave one blank line on each side, since GitHub draws the box only from a quote standing on its own

## The testing block

A Testing box the Step 3 check raised goes in a `**Testing**` block placed after the file blocks, one bullet per box, each quoting the box and naming what would drive it.

- It carries no severity and enters no count, and it is still owed, so the pass takes `## Review` and the full body rather than a close-out
- Say so on the summary line as `plus N testing question(s)`, since the three counts read as zero and would otherwise report a silent pass
- Keep it to the boxes the check raised, since restating a box whose stated requirement holds teaches the author to skip the block

```markdown
**Testing**

- `- [ ] <the box as written>` names no capability the agent lacks. `canon sandbox run <arm>` drives it. Was there a reason to leave it?
```

## The reviewer block

Every `## For the reviewer` bullet Step 3 read gets one bullet in the reviewer block, placed after the Testing block. It carries no severity and enters no count, and a request the pass answered against the author becomes a finding under its file block instead.

- An answered bullet is not owed, since the answer is discharged in the same comment that carries it
- It folds under `<details>` with the count in its summary, as the request shortened and the read or test that settled it
- An unanswered bullet is owed like an unanswered Testing box, so it stays out of the fold in a `**For the reviewer**` block naming what would settle it, and the pass takes `## Review` and the full body
- A pass already posting a numeric summary line adds `plus N reviewer request(s)` to it
- The all-answered close-out below carries the folded block in place of that line and needs no addition

```markdown
<details>
<summary>For the reviewer, N confirmed</summary>

- The 401 and 403 split: `AuthService.authenticate()` returns 401 for an expired token and 403 for a missing scope

</details>
```

## The left for later block

From the third pass on, each rare case the limit in `${CLAUDE_SKILL_DIR}/references/later-pass.md` let through gets one line here. The block goes after the prior findings on a close, and after the other blocks on an open pass.

- It carries no severity and enters no count, so a pass holding nothing else takes `## Review closed`
- Keep the opening sentence, since the worker reads this comment for work and must find none here
- Each line names the surface, what happens, and the unusual run it takes, so the operator can ask for one back
- Repeat a case an earlier pass left unless it was fixed, so the close names them all

```markdown
**Left for later**

Noted for a later change. Nothing here is owed on this pull request.

- `src/list/keys.ts`: two keys pressed within 100 ms select the wrong row, only while rows load slowly
```

## Close-out bodies

A pass carrying nothing at all takes `## Review closed` and a short body under a green callout, ending on the marker. Post a close-out even with nothing to report, since a review left with no closing comment reads as one nobody answered.

- On a first pass, post `Reviewed against project docs and the board.` under the callout
- On a later pass, post the count line, then one line per prior finding, minors included, so a closed review always says what it closed

```markdown
## Review closed

> [!TIP]
> **All N findings fixed**

N prior findings addressed at `<short-sha>`. Re-reviewed the N commits since the prior pass.

- **<severity>**, `<path>`: what now holds, in one line

<!-- review-pr: commit=<headRefOid> read-at=<read-at> -->
```

Resolve every thread this pass confirmed before posting a close, per `threads.md`, and read which earlier callouts the post cleared, per `close-out.md`.

- Each line names what holds now rather than the commit that fixed it, and stays under 200 characters
- A prior finding this pass withdrew leaves the count, and its line names the fact that settled it rather than a fix, per the withdrawal rule below
- A closing remark that fits no prior finding, such as a ticked Testing box, takes one line of its own after them

Each waiver this pass still accepts takes its `- **Waived capture:**` or `- **Waived reel:**` line last, unfenced. The lift reads waivers from the newest pass alone, so a close-out that drops one withdraws it.

### Only minors

A pass carrying only minors is an ordinary finding-carrying pass, so it takes the open heading and the full shape, since neither close-out reports the minors. A pass carrying only Testing questions or only an unanswered reviewer request takes the same route. Keep whichever scope sentence the pass owes on the summary line:

```markdown
## Review

> [!WARNING]
> **Z findings to fix**

0 critical, 0 should-fix, Z minor. Reviewed against project docs and the board.

**`path/to/file.ext`**

- **minor** ([line 12](<repo-url>/blob/<headRefOid>/path/to/file.ext#L12)): what breaks, in one sentence.
  - Fix: the change

<!-- review-pr: commit=<headRefOid> read-at=<read-at> -->
```

### A withdrawal

A pass that closed by withdrawing a finding rather than reading its fix takes the `settled` callout, per `${CLAUDE_SKILL_DIR}/references/later-pass.md`. The other sentence claims a fix landed, which credits work nobody did on the comment a reader treats as the verdict.

Write the withdrawal and the fact that settled it in place of the count line, keeping the heading and the marker. A finding with a thread takes that fact there too, per `${CLAUDE_SKILL_DIR}/references/threads.md`.

### Only answered reviewer requests

A pass whose only content is a `## For the reviewer` block with every bullet answered, owing nothing else, takes `## Review closed`, the `No findings` callout, the folded block in place of the count line, and the marker. The heading reports what the author still owes, and an answer discharged in the same comment owes nothing back.
