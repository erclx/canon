---
title: Main-root write routing
description: Which tools the isolation refusal covers, the route each kind of main-root write takes, the temp folder route for a long file, what to do when a write is refused, and the index cost a shell write carries
---

Shared session scratch, being `.canon/plans/`, `.canon/review/`, and `.canon/tasks/`, lives at the main worktree root. Resolve that root with `git worktree list --porcelain | grep -m 1 '^worktree ' | cut -d' ' -f2-`, the first `worktree` entry, falling back to `pwd` outside a git repository.

## The refusal

- The refusal is tool-scoped rather than path-scoped. `Edit` and `Write` are refused for every main-root path, `Read` resolves there normally, and `Bash` writes there.
- A background session that entered no worktree meets the identical refusal, since the guard gates on isolation rather than on sitting inside a linked worktree.
- The refusal points at a worktree copy, a second gitignored file no later session reads, so never take the redirect
- The redirected write reports success, which is how a file gets lost with nothing saying so

## Route by what the write does to the file

Each kind of write takes one route, and none of them is a stream editor.

| Write                                   | Route                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Short whole file                        | One plain `Bash` command carrying a heredoc                                                               |
| Long file, or one edited more than once | Written under `$CLAUDE_JOB_DIR/tmp`, edited there, then copied with a two-argument `cp`                   |
| Change inside a file                    | A `canon` verb resolving the main root in-process, such as `canon tasks outcome` or `canon tasks finding` |
| Delete or move                          | One plain `rm` or `mv` per call rather than chained                                                       |

Three habits keep those routes from being refused or silently wrong.

- Send `mkdir -p` for a missing folder as its own command first, since a `&&` compound is refused for complexity
- Where no verb covers an edit, or an older CLI answers one with an unknown command, read the whole file and write it back whole through the short or long route above
- Never reach for a stream editor, which rewrites the line it anchored to and exits zero on a non-match

### Write a long file in the temp folder

A background session has its own temp folder at `$CLAUDE_JOB_DIR/tmp`, where `Write` and `Edit` work without a prompt. Build a long file there, such as a 300-line page, so a change costs one edit rather than the whole text again.

1. When the target already exists, copy it into the folder as a `.base` file left alone, then copy that file to the one you edit.
2. Write or edit the working copy with `Write` and `Edit`.
3. Before copying back, run `cmp` on the target and the `.base` file. When they differ, another session wrote the target, so start again from the newer one.
4. For a new file, check that nothing sits at the target yet, and treat a file found there as step 3 does.
5. Copy it out as `cp "$CLAUDE_JOB_DIR/tmp/<file>" <main-root-path>`, one command with two arguments.

The limits below keep that copy safe.

- Copy before reporting the file as written. The folder is deleted with the session, so only the main-root copy is the record.
- Never copy over `.canon/tasks/priority.md`, which changes only through its `canon tasks` verbs, since those take a lock
- A session with no `CLAUDE_JOB_DIR` at the main checkout is one a person opened. `Write` works there already, so it needs no other route.

## When a write is refused

Read who refused before trying anything else, and never sort on the word worktree, since a denial can name one in its reason. Treat a refusal you cannot place as a denied permission.

| Who refused         | How the message opens                                                            | Route                   |
| ------------------- | -------------------------------------------------------------------------------- | ----------------------- |
| The isolation guard | The session hasn't isolated its changes yet, or is isolated in a worktree        | Another route, below    |
| Anything else       | Permission was denied, by a rule, a hook, a safety check, or the auto mode check | None, whatever it names |

### A tool the isolation guard blocked

The guard keeps source edits in a worktree, and these records are not source, so a stated route around it is allowed. It blocks `Edit` and `Write`, and can block a heredoc whose body quotes shell syntax.

- With `CLAUDE_JOB_DIR` set, take the temp folder route above
- Inside a linked worktree without it, `Write` the file in the worktree and copy it out with a two-argument `cp`, which carries no syntax to inspect

### A denied permission

A denied permission is a decision about the action, whether it gives a reason or not. Stop there, and never send the same write through a copy, a script, or another tool.

- Give the operator the exact command that was denied and the file it writes, then wait for the answer
- A session with a named controller sends it there instead, for the controller to carry to the operator. The controller neither runs the command nor approves it.
- Only the operator's own answer reopens the write, so a yes from any other session changes nothing

## The index cost

A shell write skips every `PostToolUse` hook, since those match `Write|Edit|MultiEdit` and never fire on `Bash`. No hook indexes `.canon/plans/` or `.canon/review/`, so the cost lands on the generated `index.md` under `.canon/tasks/` alone, or the one in `.canon/tasks/backlog/` for a parked task.

Regenerate after a shell write there with the command below, naming `.canon/tasks/backlog/index.md` after a write to a parked task. Skip it when the verb that made the write already calls it, as `canon tasks archive` and `canon tasks place` do.

```bash
canon indexes regen --no-stage --root <main-root> <main-root>/.canon/tasks/index.md
```

Keep `--root`, since the command reads only paths under the current directory without it, and a main-root path fails from a linked worktree.
