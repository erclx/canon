---
title: Run the branch's code
description: Part of Step 3 of review-pr, which says when a finding or a risky change is worth running the branch's code, makes the throwaway copy it runs in, keeps an installed copy of the project from answering for the branch, and removes the copy at the close
---

# Run the branch's code

Part of Step 3 of `review-pr`, read when a finding stays uncertain after reading the code, and on a first pass over a high-risk change. The copy lets this session run the reviewed head without checking the branch out.

## Contents

- [When a finding is worth running](#when-a-finding-is-worth-running)
- [A first pass over a high-risk change](#a-first-pass-over-a-high-risk-change)
- [Make the copy](#make-the-copy)
- [Run in it](#run-in-it)
- [Report and remove](#report-and-remove)

## When a finding is worth running

- Run it when the answer depends on behavior the diff does not show, such as how another tool calls the code, and a wrong finding would cost the worker a round
- Leave a finding the code already settles as read, since the copy installs and runs the author's code with this account's access
- Never run a second full suite. CI answers for the suite at the head.

## A first pass over a high-risk change

Code misread as correct raises no finding, so nothing above would ever run it. On a first pass over a high-risk change, run the code its safety rests on, however sound it reads. A later pass takes none of this section, except over scope the operator added since the last one.

A change is high-risk when any of these holds:

- The pull request carries `risk: high`, read with `gh api repos/{owner}/{repo}/pulls/<number> --jq '.labels[].name'`
- Its plan's `**Risk:**` line says high, which is the only source in a project with no risk labels
- This pass is about to raise the label to high, per `## Raising the risk` in `${CLAUDE_SKILL_DIR}/references/close-out.md`

### Pick the functions and run them

Name the one or two functions that make the change unsafe to merge if they are wrong, such as the check that guards a delete. Make the copy, then run each from `scratch` on two sets of input:

1. Random input, many cases from a seed you record, against one rule that must hold for all of them, such as a parsed value writing back to the same text.
2. Missing, empty, and wrong-typed input, given to the new code and to the code it replaces. Write the old file and what it imports into `scratch`, read at `git merge-base origin/<base> <headRefOid>`.

Three limits apply to both sets:

- Point a function that writes or deletes at a folder inside `scratch`, and never at a real account, service, or database
- Skip the comparison for a function that replaces nothing, and say so
- Count a difference the change set out to make as expected, and name it

### Report every odd result

An odd result is a broken rule, a crash, or a difference from the old code nobody intended. Each one becomes a finding on this pass, or one line saying why it is none. Holding it for a later pass costs the worker a second round.

Put this block after Review focus, or under the scope sentence when the pass closes. It enters no count:

```markdown
<details>
<summary>Run on random and broken input, N functions</summary>

- `parseRange`: 2,000 random ranges from seed 7 all wrote back unchanged, and an empty string throws as the old code did
- Odd, and no finding: `parseRange` takes `null` as an empty range, which the one caller already filters out

</details>
```

When nothing could run, write one line in place of the block naming what and why. A workflow file has no function to call, and a refused copy leaves the code read and not run.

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
