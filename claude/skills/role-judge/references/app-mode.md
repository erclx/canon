---
title: Judging a running app
description: How a judge in app mode drives a running app or prototype, alone or beside a drawn round, what it asks before the first click, the copy it drives where the page writes, the build each verdict names, both themes, the line each finding takes, the checks before a page is cleared, and the findings file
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

## One build per verdict

The page can change under a drive, so every reply opens on the build it is about, as `Build <n>`. The build number is the one the page shows. A page that shows none takes the first seven characters of its file's hash instead.

- Read the build number and the file's hash before and after each run, with `sha256sum` on the file the message named, or on the served page through `curl -sL <address>`
- Give no verdict when the page shows a number no message named, or its hash moved under one number. Ask the design session which build to judge.
- Repeat on the new build whatever a swap touched, once a message has named that build, and never report a run that spans two
- Go by the number alone on an app whose served page hashes differently on two reads in a row, since it writes something new into each load
- Stop a run when the design session says an operator's change is coming, and start it again on the build that follows

## Drive both themes

Run every check in light and in dark, since a fault often shows in one alone.

- Set the color scheme with `canon browser -s=<session> set-color-scheme <light|dark>`, and set `data-theme` on the page's root element to match, since a page may read either
- Set `data-theme` again after each load, which drops it
- Read the page's background to confirm the theme changed, and say so when a page paints the same in both

## Send findings

Send each finding as one line under the build it was seen on, numbered `F1`, `F2`, and on in the order found:

```plaintext
F<n>. <title> | <screen> | <width> | <theme> | <what was seen> | <capture path>
```

- Verify each finding on the rendered page before sending it, reading the live accessible name, text, or layout rather than the source, since a string in code can render as something else
- Send findings in batches as they are found, rather than holding them to the end
- Send `Retract F<n>: <reason>` once a finding already sent proves wrong, and never resend it changed under the same number
- Re-check every open finding when the design session reports a redeploy, replying `F<n>: fixed`, `F<n>: still open`, or `F<n>: changed` with what changed

Capture the live app through the browser tool the launch names, and the board or a long page through a command that already writes readable pictures.

- A board frame takes `frameboard capture <page>/<frame> --root <main-root>/.canon/board --project <project> --json`
- A long page takes `canon capture <address> --sections --selector body --width <px> --color-scheme <theme> --out <folder> --json`, once per width and theme
- A sticky or fixed part takes the browser tool or the frame's own capture, since a sections capture hides it

Read `${CLAUDE_SKILL_DIR}/../review-ui/references/click-through.md` before driving the app through `canon browser`, for the width, hover, element-finding, and address traps a click-through meets.

The design session reproduces each finding before it logs one, so a finding this session sends is a report and never yet a finding of the run.

## Before clearing a page

A page can work and carry every pick, and still go against what the operator asked for. Take these steps before a reply that clears a whole page.

1. Go through the operator's note line by line against what is on screen, asking for the note when none came. Clear a page with no note behind it on the design record alone, and say so.
2. Hover each kind of control on the full page, and open each menu again after a scroll.
3. List beside the verdict what the operator may still object to in the page's look, in light and in dark, or say that nothing was found.

## App mode's findings

Findings go to `findings.md` beside the verdict file, so a finding's number never passes for a round's.

- Keep one table with the columns `#`, `Finding`, `Screen`, `Width`, `Theme`, `Capture`, and `State`, the state one of `open`, `retracted`, `fixed`, or `changed`
- Leave each capture image where its verb writes it, since an image a capture writes to its own folder is a read's output and not a file this session authors
