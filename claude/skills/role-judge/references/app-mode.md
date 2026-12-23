---
title: Judging a running app
description: How a judge in app mode drives a running app or prototype, alone or beside a drawn round, what it asks before the first click, the copy it drives where the page writes, the line each finding takes, and the findings table
---

# Judging a running app

Read when a launch names a running app or prototype, or when a round names a live address beside its frames. Either puts the session in app mode, where it drives the page and sends findings. The design reads in `${CLAUDE_SKILL_DIR}/references/design-rounds.md` come first in this mode too.

## Beside a round

A round naming both frames and a live address takes a pick and a drive, since a still cannot show lost text or a doubled undo.

- Take the pick from the frames alone, per `design-rounds.md`, and send it without waiting on the drive
- Take the findings from the page, and send them as `## Send findings` states
- Say in the pick's **Notes** that the drive is still owed, and send `Undriven: <reason>` as a follow-up when it never happens, so the live behavior never reads as judged

## Before the first click

A served page can save to the operator's own files or change every window connected to it. Ask the sending session both questions below before driving, and drive nothing until it answers.

1. What does the page write, and where?
2. Who else is connected to it, the operator's open windows included?

Drive the served page as it stands when it writes nothing and shares nothing. Otherwise the drive needs a throwaway copy, which the sending session makes, since this one holds no checkout.

- Ask for the copy's address, made per `${CLAUDE_SKILL_DIR}/../app-drive/references/isolate.md`, with its own data and a stand-in for each write that lands outside it
- Drive that address alone, and ask again when a redeploy changes what the page writes
- Name each thing the copy could not cover, such as a real save or a microphone, beside the findings, so an untried path never reads as passed
- Leave the page undriven and report it that way when no answer or no copy comes

## Send findings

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

## App mode's findings

App mode writes its findings to the same file, so the write scope stays one file.

- Add app mode's findings as a second table in that file, with the columns `#`, `Finding`, `Screen`, `Width`, `Theme`, `Capture`, and `State`, the state being `open`, `retracted`, `fixed`, or `changed`
- Leave each capture image where its verb writes it, since an image a capture writes to its own folder is a read's output and not a file this session authors
