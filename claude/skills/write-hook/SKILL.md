---
name: write-hook
description: Carries the practice for a Claude Code hook script, being exit codes, stdout as protocol, a bounded stdin read, facts in injected text, and when a hook earns its place. Use before writing or editing a script under `.claude/hooks/`. Do NOT use to wire a hook in settings, which is `update-config`.
metadata:
  family: generate
---

# Write hook

A hook is a shell script with a protocol around it. The harness reads its exit code, its stdout, and its clock, so a plain-script habit such as `set -e` or a stray `echo` changes what the hook decides. A hook also runs on every matching event in every session, so one that blocks on a misread costs more than the miss it was written to catch.

Load it before writing a new hook script or editing one, and before adding a hook to back a rule. Skip it for wiring an existing script into settings.

## Earn the hook first

A hook costs each session it fires in in forced turns, injected text, and the upkeep of a script. Hold a new or changed hook to three tests before writing it.

- Write it only as the one check behind a rule nothing else holds. A hook repeating a rule bullet, a gate stage, or another hook is a second copy that drifts.
- Measure what it blocks or says against real misses. A hook whose firings are mostly its own misreads teaches the model to route around it.
- Give its output a reader. A log nothing reads, or a reminder already in loaded context, is cost with no return.
- Hold a hard deny in the permission system, never a hook alone. A `PreToolUse` hook that times out does not block unless it sets `onFailure: "block"`, so a hook backs a rule up.

## Pick each exit by hand

The harness reads exit 0 as a pass, exit 2 as a block whose message is stderr, and any other code as a non-blocking error.

- Choose every exit code yourself, and leave out `set -e`, which exits with whatever code the failing command returned, so a `grep` or `jq` error exiting 2 blocks by accident.
- Check that the payload parsed, with `jq -er ... || { ... }`, so an unread payload is an exit you chose rather than an empty string read as a pass.
- Fail open on a read the hook cannot finish with exit 1 and the reason on stderr, which the harness shows as a non-blocking error, or blocks on under `onFailure: "block"`.
- Send every error and block message to stderr, since stderr is what the model reads on exit 2 and is ignored on exit 0.

## Keep stdout for the protocol

On exit 0 the harness parses stdout as JSON when it is one object, and as plain context otherwise.

- Print the one JSON object the event takes, or nothing, and send every other line to stderr.
- Keep text the model must see under 10,000 characters, the cap on plain stdout and on `additionalContext`. Past it the harness saves the text to a file and shows a preview.
- Run `claude --debug` on a hook whose output the harness ignores, since its log names the hook run and the parse.

## Never wait on stdin

- Read the payload with a bounded read, such as `IFS= read -r -d '' -t 2 input`, never `cat`, which hangs the hook when no payload arrives.
- Judge the read by an empty `$input`, never by its status, since the read returns 1 on a whole payload that ends without a NUL.
- Keep a `SessionStart` hook fast, since the session waits on every synchronous one before it starts.
- Set a `timeout` on a hook that can stall, since a command hook otherwise runs for 600 seconds, or 30 on `UserPromptSubmit`.

## State facts in injected text

- Phrase injected context as facts about the project, such as "This repository writes scratch under `.canon/tmp/`", never as an order to the model.
- Text framed as an out-of-band command can trigger prompt-injection defenses, so the model shows it to the user rather than using it.
- Name the file and the reason in a block message, so the model can fix the call rather than guess at it.

## Skip the process when the event cannot match

- Narrow a tool hook with the `if` field, which takes one permission rule and skips the spawn when it fails, over a script that starts only to exit 0.
- Treat `if` as a filter and not a gate. It still runs the hook when it cannot split a `Bash` command.
- Give each hook one job. A hook that both injects and logs couples two lifetimes, and the log outlives its reader.

## Keep the script small

The shell practice for any script holds, and two items bind tighter here.

- Quote every expansion, and run ShellCheck on every hook, large or small.
- Move logic past about 100 lines, or any parser such as an `awk` command splitter, into a tested command the hook calls, keeping the stdin bound and the exit codes in the shell.

Read `${CLAUDE_SKILL_DIR}/references/adopted.md` only when extending this guidance or arguing against a rule in it. It records which external sources were adopted, which declined, and why.

## Excuses and rebuttals

| Excuse                                             | Rebuttal                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `set -e` is safer than checking each command       | It exits with the failing command's code, so a stray 2 blocks the call and any other code lets it through.   |
| The payload always arrives, so `cat` is fine       | A run with no payload hangs the hook to its timeout, and a timed-out hook decides nothing.                   |
| An empty field means there is nothing to check     | An unparsed payload also reads as empty. Check the parse, or the hook passes what it never read.             |
| Telling the model what to do is clearer than facts | An order arriving out of band reads as injection, so the model shows it to the user instead of acting on it. |
| A reminder costs nothing, so add one               | Every firing is injected text in every session. A reminder the loaded rules already carry pays for nothing.  |

## Red flags

- The script opens with `set -e` or `set -euo pipefail`.
- The payload is read with `cat`, or with `read` and no `-t`.
- A `read ... ||` branch exits on the read's status rather than on an empty `$input`.
- A `jq -r` result is used with no check that `jq` parsed.
- An `echo` in the script writes to stdout on a path that is not the protocol's output.

### Scope and wording

Scope and wording carry their own signs.

- The injected or block text opens with an imperative such as "Load" or "Always".
- The hook blocks on a value it could not read, reporting it as wrong rather than unread.
- The script passes 100 lines, or grows a parser of its own.
- The hook repeats a rule bullet, a gate stage, or another hook's check.

## Before handing over

Check each line against the hook the change produced. A line answering no is fixed or reported, never left with a note.

- The hook is the one check behind its rule, and its output has a reader.
- Every exit is chosen by hand, and no `set -e` sits in the script.
- A failed stdin read and a failed parse each exit on a code the hook chose, saying what went unchecked.
- Stdout carries the protocol's output alone, under the character cap.

### Text and size

Check the text and the size the same way.

- Injected and block text states facts and names the file and the reason.
- ShellCheck passes, and logic past about 100 lines sits in a tested command the hook calls.
- A hard deny the rule needs lives in the permission system, with the hook backing it.

## What this delegates

- Wiring a hook into settings, or a permission rule: `update-config`
- The shape of the command a long hook hands its logic to: `code-craft`
- Which layer the hook's test belongs at: `test-craft`
