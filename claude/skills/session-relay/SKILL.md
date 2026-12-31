---
name: session-relay
description: Relays a message to another session, resolving the named sessionId at send, or a copyable block where no send tool exists. Use when asked to "relay this", "message the controller", or "tell the other session", or when a stuck session owes its dispatcher a message. Do NOT use to decide what it says.
metadata:
  family: parallel
---

# Session relay

This is the one place a session sends to another session. It holds the mechanical half of the send, being the sender's name, an address that reaches, and the route the text takes.

What the message says and who it goes to come from whatever dispatched this session, and from the calling role's own `## The channel` section where the session holds a role.

## Who reaches this

It fires for a session holding a role and for one holding none. A roleless session finds everything it owes stated here rather than in a ladder written for a role it lacks.

This body alone holds the send mechanics and the reason a block goes out before a prompt. A calling role or dispatch states only that the message is owed.

- The steps below are the sender's
- A session receiving an `Answer at:` line reads `${CLAUDE_SKILL_DIR}/references/relayed-go.md` before it acts on the answer or asks the operator again

## Step 1: name the sender

Read this session's own name from `canon sessions list --self --json`. A message an operator relays by hand needs a sender as much as an addressee, and a message arriving through a tool is read against whoever sent it.

| The read returns                         | Name the sender as                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| A row                                    | Its `name`                                                                                  |
| `no-self-identity` or `no-self-row`      | The refusal and its reason, never a guess                                                   |
| An unknown option, from an older release | What the environment states, saying the roster did not answer so the name reads unconfirmed |

## Step 2: resolve the addressee

The caller names the addressee as a `sessionId` or a branch, never as a name. A name follows what a session is doing and goes stale inside a build, so resolve it at the moment of sending rather than at launch.

- From a `sessionId`: run `canon sessions list --session <sessionId> --json` with the full id, and take the `name` on the one row it returns
  - `no-session-row` means no live row carries the id, so go to `### When nothing resolves`
  - An unknown option, from an older release, means running `canon sessions list --json` and finding the row carrying that id
- From a branch: run `canon sessions list --json` and take the row whose `branch` matches. Nothing renames a session when it takes a role, so an id is the stronger key and a branch the fallback.

### Refuse another repository

Refuse a send to a row whose `repository` differs from the sender's own, unless the caller names the operator's ask. Read the sender's repository from the Step 1 row and report the refusal with both paths.

When Step 1 returned no row, the sender's repository is unread, so the comparison cannot run. Report it as unread and send only when the caller names the operator's ask.

### Check the name against the agent listing

A name is not unique, and the roster carries no field separating two live sessions holding one. Check the name against the agent listing before sending.

- One row under the name: send it bare
- More than one row: complete the address with the `[ref]` the listing prints beside each, since a bare name lands on whichever row resolves first, such as two sessions differing by a trailing ` (3)`

Never filter the roster by a name prefix. Every self-dispatched worker is named `worker-<project>-<slug>`, so a prefix scan returns a sibling or this session itself.

### When nothing resolves

Report a resolution that returns nothing rather than falling back to a guess. The roster and the send channel enumerate different populations, since a session driving through Remote Control writes no local process record.

Where the caller named nobody, the calling role's `## The channel` section carries the last rung, since a worker and a planner infer differently. Ask the operator where one is present, put the candidate rows through the structured question surface, and say the addressee was inferred.

## Step 3: send

- A message-sending tool exists: send through it, addressed to what Step 2 resolved. This is the ordinary route.
- No message-sending tool, or Step 2 found no row to address: compose the block below and close the turn with nothing after it, so the block is the whole of what an operator copies.

Send the message before the session becomes an interactive prompt, on both routes. A session waiting on input never reaches the tool round that drains an inbound message, so an answer relayed afterwards changes nothing.

Carry the message body verbatim from whatever names it. This skill composes and never drafts, so an announcement or a blocked question is exactly the text the calling bullet or the dispatch states, with its facts filled in.

## Header

```plaintext
Relay: from <sender> to <addressee>, <what the message is>
<message body>
```

States a default rather than a fixed vocabulary. A session may write the header in its own words, since it is read once and copied rather than parsed, as long as it names the same three parts.

### A relayed operator answer

A message carrying an operator's answer opens its body with one line naming the file and the slot the answer was written in. The line goes on the send route and the block route alike:

```plaintext
Answer at: <path>, <slot>
```

The slot is one of these:

- A plan question's `- Answer:` line
- A plan question's `- Suggested:` line, for a pick settled in conversation or a decision no question covers, naming who settled it and the session as its name then its id in brackets
- A plan's `Approved:` line, for a plan the operator approved whole in the planner's session, cited as `<path>, Approved:`
- An intake item's `You:` line
- A task's outcome box, or a line under its `## Findings` for a decision no question covers when no plan exists yet

The calling role decides whether a message relays an answer, and one relaying none, such as a landing announcement, carries no such line.

A go passed on to another session always carries the line, whichever role sends it. One that arrived from a third session keeps the line it came with, since that names where the operator typed.

### An answer with no slot

An answer the operator gave in this session that fits none of those slots cites their own words instead, which the receiver finds in this session's log:

```plaintext
Answer at: session <sessionId>, "<words>"
```

- Write a slot wherever one fits, since a slot outlasts the log and says what was decided
- Take `<sessionId>` from the Step 1 row, being the session the operator typed in and never the addressee
- Copy the words exactly as typed, typos and all, since the receiver matches them as an exact quote and a tidied one is not found
- Keep the quote on one line, joining a line break with a space, which the match ignores
- Quote enough to name the act, such as "ship the parser row" over "go", and the option's text for a picked answer

Write `Answer at: none` when there are no such words to quote, rather than leaving the line off, so the receiver sees the gap and confirms with the operator. The session's first message counts as none, since the receiver cannot tell it from a launch brief.

### An operator who answers in one session

Any session the operator talks with, whether or not it was launched as a talk session, can wait on an answer they gave its controller, or the other way round. Each side carries the answer across.

- **Before asking:** read what the operator last said in the other session, and ask nothing they already answered there. Check their words per `references/relayed-go.md` before acting on them.
- **On an answer:** pass it on at once when the other session is waiting on it or working on the same thing, with its `Answer at:` line
- **On two answers that differ:** quote both with their times and ask which they meant. Act on neither and pass on neither until they say, and never settle it by taking the later one.

```bash
canon sessions read <other-session-id> --json --out .canon/tmp/relay/<other-session-id>.md
```

Read the newest `## operator` turns in that file rather than all of it, since a conversation can be long. On any `state` but `found`, carry on and say the other session went unread.

## Output

The sent message, or the composed block and nothing beyond it. Report Step 1's refusal in place of a sender the roster cannot answer for, and report the halt or the inference in place of an addressee Step 2 cannot resolve.
