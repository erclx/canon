---
title: Judge a proof command
description: The review of an app no browser opens, which runs the project's own command through canon pr prove, judges each box from the pictures and clip it left, and says what the post and the skipped steps read as
---

# Judge a proof command

Stands in for Steps 3 to 6 of `review-ui` when `canon/config/app.toml` at the pull request's head declares `[prove]`. The project's own command starts the real app and leaves pictures and a clip, so this pass opens no address and no browser. Steps 1, 2, and 7 to 10 run as they stand, with the changes below.

A head declaring both `[prove]` and `[preview]` is judged through the command.

## Before the command runs

The command is the pull request's own code, and it runs on this machine with the operator's access. The verb refuses an author who is no owner, member, or collaborator until `--head` names the full commit a person read.

- Pass `--head <sha>` when the launch names the commit a person read, and never off a commit no person named
- On `unread-author` or `head-moved`, stop and post nothing, asking whoever launched the pass to have a person read the record's `head`

## Run the command

Start it in the background, since an install and a first run can take 20 minutes, and act on the wake:

```bash
canon pr prove <number> --json
```

The verb runs a clean checkout of the head, never the builder's worktree. Never judge the builder's own pictures in its place, since nothing says which commit they show.

| `reason`                                              | Route                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `ok`                                                  | Judge the boxes                                                                                     |
| `no-config`                                           | The head declares no command, so go back to Step 3                                                  |
| `run-failed`, `no-proof`, `bad-config`, `unsafe-path` | Post open as a pass that drove no box, and message the worker, since a commit cures it              |
| `unread-author`, `head-moved`                         | Stop as `## Before the command runs` states                                                         |
| `run-timed-out`                                       | Run it once more, then stop on a second, posting nothing and telling the dispatcher it timed out    |
| Any other                                             | Stop and post nothing, naming the `reason` and the last `run.output` or `output` for the dispatcher |

### The head it ran

Take `<head>` off the record's `head` from here on, in every frame, the marker, and the ticks. When it differs from the head Step 1 resolved, a push landed before the run started, so run Step 2 again for the checklist that goes with it.

## Judge each box

The command exiting 0 passes no box. A run can pass with one picture of an empty screen, so each verdict rests on a picture or a still that shows the state.

Open every file in `pictures` with the file-reading tool, then make the pass folder per `## The pass folder` in `${CLAUDE_SKILL_DIR}/references/driving.md`, pull stills from the clip into it, and open the sheet:

```bash
canon take stills <reel.path> --out clip --count 12 --sheet clip.png --json
```

- **pass or fail.** A picture or a still shows the state the box names. Quote its `name` and what it shows, such as the row, its label, and the color.
- **needs eyes.** The box is marked `(taste)`. Use the dark and light pictures the command left, and write `not shown, the command leaves one theme` in an empty cell.
- **not driven.** Nothing shows the state. Name the case the project's suite is missing.

### What counts as shown

A file name is the builder's claim, so read the state off the picture itself. A box no picture shows is a cause on the branch, since the building session can add the case, and it opens the heading and is never waived.

- A record with `reelSkip` in place of `reel` leaves the clip unread, so judge from the pictures and name the `reason` in the post
- Judge the reel on the pull request per `${CLAUDE_SKILL_DIR}/references/reel.md` too, since that is the footage the merge check reads

### Push a picture

Push the picture a verdict rests on through `canon pr frames --add`, as Step 5 states, with the record's `path` as the file and its `head` as `--head`. The verb takes a PNG alone, so describe any other in words.

Read each picture for a home folder, a user name, or a private path before pushing it, since the branch is as public as the repository and nothing scans an `--add`. Describe one that shows any in words.

## What does not run

- The drive copy, its server, and its worktree check, since the verb ran a checkout it has already removed. Name the `checkout` when the record carries one, since that folder is still on disk.
- The sweep, since there is no page to read console errors, overflow, or axe findings from
- The hosted preview check, since no address was opened

## In the post

Follow `${CLAUDE_SKILL_DIR}/references/post.md`, with the first line of the How it was run fold reading:

```plaintext
Driven at `<short-sha>` by the project's proof command, `<run.command>`, which left <n> pictures and <n> clips. No sweep, since the app has no page.
```

- Add `A preview is declared too and was passed over.` when the record carries `passedOver`
- Give the failing step and its message as the cause line of a run that failed, with every local path cut from it
