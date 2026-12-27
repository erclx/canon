---
title: App findings
description: How a design session takes findings from a judge driving its running app or prototype, covering the note and address it sends, reproducing and logging each finding, retractions and redeploys, and the throwaway copy the judge drives
---

# App findings

A judge in app mode sends findings on the running app or prototype, beside the pick when the round also has frames. Each finding is the judge's report, never yet a finding of this run. Read them from `findings.md` beside the verdict file, and cite each by its `F` number, since a bare number is a round's or a change's.

- Name the page's live address in the round when it has one, with the operator's note on it word for word, since the judge checks the page against that note before clearing it
- Reproduce each finding the way an operator ask is, on the copy when one was made and on the served app only when it writes and shares nothing, then log it with source `judge`
- Reply to the judge with what this session saw when a finding does not reproduce, and log nothing
- Drop an unlogged finding the judge retracts, and reply to a retract of a logged one with the reproduction, since the log holds what this session saw
- Send the judge each redeploy as it goes out, so it re-checks every open finding against the new build

## Before the judge drives

Before it drives, the judge asks what the page writes and who else is connected. Answer both, and make it a throwaway copy where the page writes or shares state.

- Make the copy per `${CLAUDE_SKILL_DIR}/../app-drive/references/isolate.md`, with its own data and a stand-in for each write that lands outside it, and send the judge its address
- Copy the page's folder outside the repository instead when git does not track it, such as a board prototype, since a worktree leaves it out
- Remake the copy from the build being judged before sending a redeploy or a numbered change, and send its new address, since an old copy reads a shipped fix as still open
- Stop the copy's server and remove the copy once the judge has its close, making a new one if a later change opens the judge again
