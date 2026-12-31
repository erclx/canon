---
title: Run the branch's code
description: Part of Step 3 of review-pr, which says when a finding is worth running the branch's code to settle, makes the throwaway copy it runs in, keeps an installed copy of the project from answering for the branch, and removes the copy at the close
---

# Run the branch's code

Part of Step 3 of `review-pr`, read when a finding stays uncertain after reading the code. The copy lets this session run the reviewed head without checking the branch out.

## When a finding is worth running

- Run it when the answer depends on behavior the diff does not show, such as how another tool calls the code, and a wrong finding would cost the worker a round
- Leave a finding the code already settles as read, since the copy installs and runs the author's code with this account's access
- Never run a second full suite. CI answers for the suite at the head.

## Make the copy

```bash
canon pr review-copy <number> --json
```

Read the record before running anything, since each row changes what a run can prove.

| Record                       | What to do                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------ |
| `head` is the `<headRefOid>` | Run in the copy                                                                |
| `head` is another commit     | A push landed, so nothing here answers for the head under review               |
| `missing` names a command    | A call to that name reaches an installed copy, so call its file or build it    |
| `install` is `null`          | Nothing was installed, so a failing import says nothing about the branch       |
| `reason` is `unread-author`  | Tell whoever launched this session, since only a person can clear it           |
| Any other refusal            | Grade the finding on what was read, and say in the comment that it was not run |

Two limits hold whatever the record says:

- Never pass `--head` for an outside author unless a person said they read that commit, and leave the prompt it raises to a person
- On `unknown command`, the installed canon is older than this page. Take the last row, and never build a copy by hand.

## Run in it

Both folders sit under one holding the branch's commands, so a tool that searches upward for a command finds the branch's.

- Run only the project's own tests in `checkout`. It is a linked worktree of the real repository, so another command there can write to that repository's git settings or task board.
- Run everything else, `git` writes included, in a repository made with `git init` in `scratch`

### Reach the branch's command

A copy that runs the wrong code still looks like it works, so set up each run to show which code answered.

- Put `bin` first on `PATH` in every shell call, as `PATH="<bin>:$PATH" <command>`, since a plain call reads `PATH` alone
- Never run the case from another folder. A tool that looks beside Node can find an installed copy of the project there before it reads `PATH`.
- Run one case that must fail when the branch's code is the code running, such as the input the finding says breaks. A set where every case passes can come from the installed copy.
- Edit nothing in `checkout` to make a case pass, since the finding is about the commit

## Report and remove

- Name what ran in the finding, being the command, the head, and what it printed, so the worker can repeat it
- Remove the copy once the pass has posted:

```bash
canon pr review-copy <number> --remove --json
```

On `remove-failed`, name the folder under `left` in the Step 5 output. A later pass makes its own copy, which replaces one left behind.
