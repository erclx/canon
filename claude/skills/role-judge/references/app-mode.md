---
title: Judging a running app
description: How a judge in app mode drives a running app or prototype, the line each finding takes, retracts, re-checks after a redeploy, and the findings table it adds to the verdict file
---

# Judging a running app

Read when a launch names a running app or prototype in place of rounds, which puts the session in app mode. It drives the app the launch names and sends findings, where a round would get a pick. The design reads in `${CLAUDE_SKILL_DIR}/references/design-rounds.md` come first in this mode too.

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
