---
title: Sessions said
description: Finding the operator's own words in another session's log, the record each turn carries, the unread and refusal reasons, and what a match does not prove
kind: reference
---

# Sessions said

`canon sessions said` finds the turns where the operator typed the words you quote, in the log of any session of this project. An orchestrator or a worker runs it to check a go relayed from another session, instead of asking the operator to repeat it.

```bash
canon sessions said <id> "ship the parser row"
canon sessions said <id> - --json <<'WORDS'
ship the parser row
WORDS
```

The id is a full sessionId, live or ended, and the whole log is read whatever its length. The words match as an exact quote, ignoring case and spacing, and never inside a longer word, so `go` does not find `good`.

Pass `-` to read the words on stdin. Use it with a quoted heredoc for words that came from another session, since a shell runs a backtick or a `$(...)` inside double quotes.

## Output

Branch on `state` in the record.

| State     | Meaning                                                                      | Exit |
| --------- | ---------------------------------------------------------------------------- | ---- |
| `matched` | `turns` holds each operator turn with the words, and `later` every one since | 0    |
| `none`    | The log was read, and no operator turn holds them                            | 0    |
| `unread`  | The log settles nothing, so it is never a `none`                             | 1    |
| `refused` | Nothing was read, with the cause in `reason`                                 | 1    |

`turns` and `later` run newest first. Read `later` before acting, since the operator can take a go back in other words. Each turn carries four fields:

- `at`: when the operator typed it, or null where the log cannot date it
- `route`: how it arrived, one of the four below
- `text`: the whole turn, so you read the sentence around the quote
- `answered`: what the operator was replying to, or null where the log cannot say

**Routes**

| Route      | The operator                                                                        | `answered` holds                         |
| ---------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| `typed`    | Sent a message as its own turn                                                      | The last reply written before they typed |
| `mid-turn` | Sent a message while the session was working                                        | The last reply written before they typed |
| `picked`   | Chose in a question dialog, where several options read as one turn joined by commas | The question                             |
| `unknown`  | May have sent it, since the log names no sender                                     | The last reply written before it         |

`later` alone carries `unknown`, so a withdrawal survives a format change and an interrupt after the go stays visible. Treat one as the operator's until its text says otherwise.

A message can wait in the queue while the session writes more. `answered` goes by when the operator typed, so it never shows a reply they had not seen.

**What never matches**

- The first message of a session, since a launch writes that one and the log marks it as typed. A person who opens a session by hand and gives the go in its first message reads as `none`.
- A message from another session, a task notification, a scheduled prompt, or a turn inside a subagent
- A prompt a script sent through `claude -p`
- Text inside a block the operator pasted, or a shell command they ran with `!` and its output
- The question a picked answer replied to

**Unread**

The log format belongs to Claude Code, which calls it internal and [changes it between versions](https://code.claude.com/docs/en/sessions.md). A log this verb cannot vouch for reads `unread`, so a format change never passes for the operator staying silent.

The record's `message` ends on the next step. On `broken-entry` run the check again, and ask the operator once if it reads the same. On every other reason ask the operator once.

| Reason          | Meaning                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------- |
| `read-failed`   | The log could not be opened                                                              |
| `no-mark`       | No entry says a person sent it                                                           |
| `unmarked`      | The newest entry holding the words does not say who sent it                              |
| `slash-command` | The newest entry holding the words is a slash command, whose arguments are often a brief |
| `broken-entry`  | An entry since the last match did not parse, often a live session caught mid-write       |

## Refusals

| Reason             | Meaning                                                                       |
| ------------------ | ----------------------------------------------------------------------------- |
| `not-found`        | No log on this machine carries the id                                         |
| `bad-input`        | The words are blank                                                           |
| `no-repository`    | This directory, or the one the session launched in, resolves to no repository |
| `other-repository` | The session launched in another project, whose go never approves work here    |

**What a match does not prove**

A match says the operator sent those words. It leaves the points below to the reader.

- What they approved. A bare `go` means whatever `answered` proposed, and nothing when that proposes no act.
- That they agreed. A quote can sit inside a refusal, such as `don't ship it`, so read the whole `text`.
- That it still holds. The operator may have taken it back in `later`, in another session, or by rewinding the turn, and the thing approved may have changed since `at`.
- That the operator composed them. Claude Code marks a pasted block, but a paste it left unmarked reads as typed.
- That nobody faked it. A local process can edit a log, and `claude --resume <id> "<text>"` sends a session its next turn. The check catches a mistaken relay and not a deliberate one.

That is why a merge or a paid run still waits for the operator's own word in the session that performs it.

## See also

- `canon sessions list --help`: the roster that resolves a session name to its id
- [Sessions transfer](sessions-transfer.md): moving a log to another machine, where this verb can then read it
