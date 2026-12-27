---
title: Findings as threads
description: How review-pr puts each code finding on its line, being what the post command moves into a thread, how a later pass reads and answers the open ones, and when the reviewer resolves one
---

# Findings as threads

Part of `review-pr`. A session reads this file at Step 2 on a later pass, for the threads still open, and at Step 4 on every pass, before it writes the body.

An open thread is work owed and a resolved one is a fix somebody checked, so the open threads on a pull request are the work left.

## What becomes a thread

`canon pr post --review` splits the body file. Write every new finding there in the shape `post.md` gives, under its file heading, and never post one by hand.

- A finding whose link names lines the diff holds at `<headRefOid>` opens as a thread on them, in the same call as the review
- Any other finding stays in the review comment, such as one on a line outside every hunk, on a deleted line, or under `**PR body**`
- The callout, the count line, waiver lines, the Testing and reviewer blocks, Review focus, and the marker stay there too

Link the line the finding is about, even when it sits outside the diff. A nearby changed line puts the finding on code it does not describe.

### Read the record

The record's `threads` lists each finding under `opened` or `kept`, and the two together hold every finding in the file.

- `threadFailure` means the whole text went up as one review, since GitHub refused a line or the diff went unread. The findings are posted, so do not post again.
- A `density` entry is fixed in the file and replaced with `--edit-review`, which updates the threads as well as the comment

## Read the open threads

A later pass starts from the threads, since the review comment no longer holds every finding and the response comment no longer holds every answer:

```bash
canon pr thread <number> --threads --json | jq '.threads[] | select(.state == "open" and .severity != null)'
```

- Each row carries the finding, its original lines, and the worker's reply, whose text stands where the response's line for that finding did
- A thread with a null `severity` was opened by a person or a bot. Read it for context, and never resolve it or count it.
- On `unknown option '--threads'`, the installed command opens no threads, so read the findings from the review comments alone

## Settle each one

Every open thread takes one of three outcomes on each pass.

| Outcome   | In the thread                                        | In the review body                        |
| --------- | ---------------------------------------------------- | ----------------------------------------- |
| Fixed     | Resolve it                                           | A line under a close, as a prior finding  |
| Not fixed | Reply with what still breaks, leave it open          | Counted again, and one Still open line    |
| Withdrawn | Reply with the fact that settled it, then resolve it | Out of the count, and named under a close |

Send a reply from a file of its own beside the body file:

```bash
canon pr post <number> --body-file <reply-file> --reply <comment-id> --json
```

### A finding still open

Never write an open finding as a finding bullet again, since its link would open a second thread. List it in this block after the file blocks:

```markdown
**Still open**

- [`path/to/file.ext` line 12](<thread url>): what still breaks, in one sentence
```

A finding that stayed in the comment has no thread, so it is restated as a bullet with its link, as `post.md` says.

## Resolve what this pass confirmed

Resolve before posting the review, and read each fix at `<headRefOid>` first. The worker's reply is a claim and never a reason to resolve.

```bash
canon pr resolve <number> <comment-id...> --json
```

- `## Review closed` posts only once none of this reviewer's threads is open. A thread nothing settled is a finding still owed, so the pass takes `## Review`.
- `not-a-finding` names a thread a person or another account opened. Drop those ids and run it again.
- `resolve-failed` names what is `left`, so run it once more. On a second failure post no close, and report the threads left to whoever dispatched this pass.
- `unknown command 'resolve'` means the installed command opens no threads, so there is nothing to resolve
