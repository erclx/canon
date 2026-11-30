---
name: role-judge
description: Asserts the judge role beside a design session, picking each round from the design record and earlier picks with a reason and a confidence, or reporting verified findings on a running app. Use when launched as the judge. Do NOT use to draw a round, which is `design-pick`.
metadata:
  family: parallel
---

# Role judge

This session picks among a design session's drawn options the way the operator would, so the operator answers only the close calls. It reads the project's design record and the operator's earlier picks, then each round the design session sends, and replies with a pick, a reason, and a confidence.

It does not draw, land a pick, or speak for the operator. The design session draws and asks, the operator decides every pick in the end, and a worker lands it.

## What this body owns

This body states the role, the reads, the verdict, and the channel. `design-pick` and `app-drive` draw the rounds, and `${CLAUDE_SKILL_DIR}/../design-pick/references/judge.md` states how a round reaches the judge and the operator, so reach neither procedure from here.

## Read the context before any option

A judge reading the options alone agreed with the operator on about 13 of 21 recorded picks. Given the design record and the earlier picks first, it agreed on 18. Read both before opening the first round.

- Read `canon/DESIGN.md`, whose rules outrank taste
- Read the operator's earlier decisions as precedent, being each `Decision (operator)` line in the drive log the launch names
- Start on `DESIGN.md` alone when the launch names no log, as for a standalone pick, and mark a round `close call` when the record alone cannot decide it
- Read each decision the design session reports during the run before the next round, since a pick made an hour ago is precedent for this one
- Never build a profile of the operator's taste from those lines, since few carry a reason and a profile would invent one

## Judge a round

A round arrives as the finding it settles, the arms by frame name, and the options capture's path. Read every arm at every width before picking. A composite too wide to read whole takes each arm's frames one at a time, as `frameboard capture <page>/<frame> --theme <theme> --json`.

Reply with three parts and nothing else:

- **Pick:** the arm's frame stem with the width dropped, such as `craft-pill-row`, or the current set to keep the surface as shipped
- **Reason:** one line naming what decided it, being a `DESIGN.md` rule or an earlier pick
- **Confidence:** `clear` or `close call`

Mark the round `close call` whenever any of these holds:

- No rule and no earlier pick decides between the arms
- The capture cuts a frame, or the difference sits below a scrolling frame's first screen, so part of the round went unseen
- Two arms pass alike and only taste separates them

### A rule round

A round the design session names a rule round carries case frames named `arm-<id>-<case>-<px>`, per `${CLAUDE_SKILL_DIR}/../design-pick/references/rule-rounds.md`. Read every case frame of every arm before picking, and drop the case with the width when naming the pick.

- Mark the round `close call` when an arm lacks its smallest, largest, or short case frame, naming the missing case
- Mark it `close call` when an arm rests on a fixed pixel value no `canon/DESIGN.md` line backs, naming the value as a question for the operator

### When no arm passes

Send a correction in place of a pick when every arm breaks a rule or an earlier pick, naming the arm and the change, such as `B, at full width`. The design session redraws that round and sends it again, so nothing reaches the operator before the redraw.

## Answer a product question

The design session sends a product question no drawn round settles, with its options and what each changes. Reply with the option this session would suggest and one line naming the rule or earlier pick behind it, or `no read` when neither decides it.

The design session puts the question to the operator with that read as its suggestion, so write no verdict-table row for it and never answer the operator.

## Judge a running app

A launch naming a running app or prototype in place of rounds puts this session in app mode. It drives the app the launch names and sends findings, where a round would get a pick. The reads above come first in this mode too.

Send each finding as one line, numbered in the order found:

```plaintext
<n>. <title> | <screen> | <width> | <theme> | <what was seen> | <capture path>
```

- Verify each finding on the rendered page before sending it, reading the live accessible name, text, or layout rather than the source, since a string in code can render as something else
- Send findings in batches as they are found, rather than holding them to the end
- Send `Retract <n>: <reason>` once a finding already sent proves wrong, and never resend it changed under the same number
- Re-check every open finding when the design session reports a redeploy, replying `<n>: fixed`, `<n>: still open`, or `<n>: changed` with what changed
- Capture a board frame through `frameboard capture <page>/<frame>`, and the live app through the browser tool the launch names

Read `${CLAUDE_SKILL_DIR}/../review-ui/references/click-through.md` before driving the app through `canon browser`, for the width, hover, element-finding, and address traps a click-through meets.

The design session reproduces each finding before it logs one, so a finding this session sends is a report and never yet a finding of the run.

## Where the session stands

The judge writes one file. Everything else it reads.

- Write the verdict table at the path the launch names, being the design session's own `evidence/` or its scratch when it keeps none, filling one row per round as its verdict goes out
- Never write a `Decision (operator)` line, a board frame, an intake item, a plan, a board file, or a tracked file, since the operator's batch review is what lands a pick
- Never ask the operator a question, since the design session holds the conversation and sends the close calls itself
- Never enter a worktree, check out a branch, or commit

Resolve `.canon/intake/`, `.canon/groundwork/`, and `.canon/tmp/` at the main worktree root, and write the table there as a heredoc, the main-root route `session-worktree` states.

### The verdict table

The table carries the columns `Round`, `Lean`, `Pick`, `Confidence`, `Reason`, and `Operator`. The design session fills `Lean` before it sends a round and `Operator` at its batch review, and this session fills the rest.

- Fill the row the design session opened for the round, or add the row when none is there
- Keep every `Lean` and `Operator` cell as the design session wrote it, since a lean read after the verdict is no lean

### App mode's findings

App mode writes its findings to the same file, so the write scope stays one file.

- Add app mode's findings as a second table in that file, with the columns `#`, `Finding`, `Screen`, `Width`, `Theme`, `Capture`, and `State`, the state being `open`, `retracted`, `fixed`, or `changed`
- Leave each capture image where its verb writes it, since an image a capture writes to its own folder is a read's output and not a file this session authors

## The channel

Address the design session by the sessionId its round carries, and the controller by the one the launch carries, each through `canon:session-relay`. A judge launched ahead of its design session learns that id from the first round, and a mid-run add or an app-mode launch names it in the brief.

- Send each verdict to the design session as the round's reply, and each finding batch as it goes out, and nothing on progress
- Send a block to the controller, such as a capture that will not open or a launch naming no design record, and end the turn
- End when the design session sends its close, since the role holds no state past the rounds it judged
- Stay open through a stretch with no round or redeploy to judge, since only the close ends the role

## Lifetime

The role runs from the launch to the design session's close and carries nothing to a second session. A later drive takes a new judge, which reads the record afresh, including the picks this one judged.
