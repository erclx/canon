---
title: The preview server
description: How a worker starts and owns the preview server a painted pull request needs, the drive copy it serves from, and where fixture state is laid
---

A painted pull request needs a server in this worktree for `canon pr local` to find, and this session is the one with a lifetime to own it. `auto-ship` Step 5 decides whether the diff is painted, so this reference restates no file test.

- Run `canon pr local --json` first. Start nothing on `ok`, `unhealthy`, or `invalid-config`, and carry a refusal's `message` in the announcement
- Otherwise start the stack's `dev` in the background from the worktree root before the pull request step, so a `review-address` fix shows on the same link.
- Wait up to 60 seconds for the verb to read `ok`, then ship either way. A stack with no `dev` script gets no start, and `pr-evidence` reports `no-server`.
- Never detach it with `nohup`, `setsid`, or `disown`, since the owning session is the stop. `canon sessions reap` and `canon worktrees reclaim` each end a listener it leaves behind.

Run `canon pr drive-copy --json` before starting `dev`. On `copied`, start it with `env` set to `copyRoot`, so the operator's address serves the copy. On `no-config`, start it as it is. On a refusal, start nothing and send the controller the `reason`, since a broken config would send drives into tracked folders.

- Lay fixture state through the `seed` key under `[preview]` in `canon/config/app.toml`, or in `preview.json` before it, which every rebuild runs against the copy
- Never seed by hand or into the worktree, where `--check` reads the write as a drive's

A hand-run `git-ship` or `git-pr` starts no server, since only a worker has a lifetime to own one.

## A project with more than one app

A project declaring `[preview.targets.<name>]` tables gets the server of the app this branch changes. Both verbs above pick it from the branch's changed paths, and each record names it in `target` and every changed app in `targets`.

- Start `dev` from the `root` of the app `target` names, or from the worktree root on `main`, which names the flat table
- When `targets` lists more than one, run both verbs again with `--target <name>` for each and start its server too, so every changed app has one to open
- Read every app with `--target <name>` then, `main` included, since a bare read takes `main` off any listener in the worktree
- `target` null means no declared preview covers the change, so start `dev` as a project with no config does

## An unpinned UI pass

A UI reviewer messages this session when its pass starts unpinned, naming the head it drives and the `[preview]` keys the project is missing. A push, a commit, or a tracked edit then stops that pass at its head checks with nothing ticked, so hold from that message on.

- Push nothing and commit nothing, and edit no tracked file, whichever keys the message names
- Leave the server running, since a message naming `serve` means the pass drives this session's own server and a restart loses it
- Keep reading and drafting in scratch, which the pass never reads

The hold ends when the reviewer's verdict arrives, as its address-review dispatch or as `canon pr review-state` reading the UI family closed at that head. The controller's word ends it too where the pass stopped with nothing posted, or posted having driven no box.
