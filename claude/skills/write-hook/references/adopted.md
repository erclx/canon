---
title: Adopted and declined
description: Which external sources on Claude Code hooks and shell practice this skill adopted, which it declined, and why, so a later session extends the position instead of re-deriving it
---

# Adopted and declined

External sources were read and filtered rather than imported. This file is the record, and a later session extending the skill adds to it rather than re-arguing an item settled here.

## Adopted for the harness contract

### The exit and stdout contract

The [Claude Code hooks reference](https://code.claude.com/docs/en/hooks.md) states the contract every rule under the exit, stdout, and injected-text groups rests on.

- Exit 0 passes and applies any JSON printed, exit 2 blocks with stderr as the message, and any other code is a non-blocking error. Adopted as the opening of the exit group.
- Stdout counts as JSON only when it is one object with nothing around it but whitespace. Adopted as the stdout group.
- Plain stdout and `additionalContext` cap at 10,000 characters, and past it the harness saves the text to a file. Adopted as the cap bullet.
- Its own example reads the payload with `jq -er ... || { ... }`, so an unread payload makes a decision. Adopted as the parse check.

### Timeouts, filters, and injected text

The same reference bounds what a hook can enforce and how its text is read.

- A timed-out `PreToolUse` hook does not block unless it sets `onFailure: "block"`, so a stalled hook is no gate. Adopted as the permission-system bullet.
- Text framed as out-of-band system commands can trigger prompt-injection defenses, so it asks for factual statements. Adopted as the injected-text group.
- A `command` hook runs for 600 seconds by default, and 30 on `UserPromptSubmit`. Adopted as the timeout bullet.
- The `if` field takes permission rule syntax and is best-effort, deferring an allow or deny to the permission system. Adopted as the spawn-skipping group.

## Adopted for shell practice

### BashFAQ/105

[BashFAQ/105](https://mywiki.wooledge.org/BashFAQ/105) says of `set -e` that it "does not work well in practice" and to "add your own error checking instead". Adopted as the rule to pick each exit by hand, which the exit-code contract makes stricter for a hook than for a plain script.

### Google's shell guide

The [Google Shell Style Guide](https://google.github.io/styleguide/shellguide.html) supplies three rules.

- Quote strings containing variables and command substitutions. Adopted as the quoting bullet.
- ShellCheck "is recommended for all scripts, large or small". Adopted as the ShellCheck bullet.
- A script "more than 100 lines long, or that uses non-straightforward control flow logic" should move to a structured language. Adopted as the size bullet.
- All error messages go to stderr. Adopted beside the exit-2 contract, which makes stderr the block message.

### ShellCheck

[ShellCheck](https://www.shellcheck.net/) is the linter the style guide names. Adopted as the tool the size group runs, with no rule of its own restated, since its warnings carry their own explanations.

## House choices

No source states the rules below, so each is the toolkit's own call.

| Rule                       | Source                                                          |
| -------------------------- | --------------------------------------------------------------- |
| A two-second stdin bound   | House choice: no source names a bound for a hook's payload read |
| The three tests for a hook | House choice: a measured audit of a seeded hook set             |
| One job per hook           | House choice: a log outlives the reminder it rides beside       |

The reasons behind each choice follow.

- Two seconds outlasts a payload the harness has already written, and ends a run that received none. It beat `cat`, which waits until the timeout.
- The audit found a hook set's cost in forced turns, injected text, and upkeep rather than runtime, so each hook answers for all three.
- A hook that injects and logs keeps the log alive past its reader. It beat combining jobs to save a process.

## Declined

Each item below was read and left out, with the reason it changes nothing a session does.

### Strict mode

**Strict mode as a whole.** `set -euo pipefail` as a default. Declined because the exit-code contract reads every exit, and `-e` picks codes the hook did not choose. `-u` and `pipefail` alone change no harness decision, so they are left to the author.

### General style

**General shell style.** Naming, indentation, function layout, and file headers from the style guide. Declined because a model already holds them and none changes what the harness decides.
