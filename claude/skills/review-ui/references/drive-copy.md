---
title: Drive a throwaway copy
description: Steps 4 and 7 of review-ui, which rebuild the copy a preview saves into and start the pass's own server on it before the browser opens, then stop that server and check the worker's worktree for a tracked change before the post
---

# Drive a throwaway copy

Steps 4 and 7 of `review-ui`. A preview that saves what the pass drives would otherwise write the worker's tracked files, and a drag would land in a committed fixture.

A project names the folders its preview writes under `[preview]` in `canon/config/app.toml`, or in `canon/config/preview.json` before it. The worker starts its server reading a copy of them, and the pass rebuilds that copy at every head so the last pass's drags never reach this one.

- The rebuild resets each declared `writes` path from the worktree, or from the pinned checkout below, and leaves the rest of the copy root alone
- A `keep` path inside a declared path is state a server owns, the worker's included, so the rebuild neither clears it nor copies the worktree's own
- The rebuild then runs the project's `seed`, when the config declares one, so state the project lays into the copy is back on every rebuild with no hand step
- A page added only to the copy and laid by no seed is gone after the rebuild, so a box can open only a page the worker committed under a declared path or the seed lays
- The seed is the worktree's own script, run from that tree or the pinned checkout against the copy. The operator accepted that trade over a snapshot the worker would refresh by hand.

### The pass's own server

A server keeps the files it already opened, so a database or a dependency cache rebuilt under the worker's running server answers 500 or stalls. A project that declares `serve` in the config gets a fresh server per pass instead.

- The verb builds and serves `<slug>/pass` beside the worker's `board`, so the rebuild never deletes a state folder the worker's server holds open
- The verb starts it on that copy at the worktree's port band plus 25, so it never meets the worker's port
- The worker's server is never stopped or restarted, since it belongs to another session
- It stands in for the local rung alone, and stops before the post, whatever the verdict
- A project with no `serve` key drives the worker's server exactly as before, rebuilding `board` under it, so it declares a state folder that server owns as a `keep` path

### A pass pinned to the head

A project that also declares `install` gets a pass pinned to the pull request's head. The verb adds a detached checkout of the head outside the repository, installs it, and builds, seeds, and serves the copy from that checkout, so a commit the worker lands mid-pass changes nothing the pass drives.

- The record names the checkout in `checkout`, and the stop below removes it
- The worker's worktree feeds the pass nothing, so the worker keeps fixing code findings while the pass runs
- A project with `serve` and no `install` serves from the worktree, so a worker commit mid-pass still stops it at the head checks below

### Which rung it serves

Pass `--serve` only when Step 3 took the local rung. A hosted rung passed its head check, and a launch-named address is the dispatcher's choice, so the pass drives either as Step 3 picked and runs the command below without `--serve`.

A pass reaching no rung goes to Step 7 as Step 3 states, since the worker's server answering is what shows the head is served at all. The post names the started `url` as the local rung, so it reads as a local preview, unverified, per `post.md`.

## Before the browser opens

Rebuild the copy, record the worktree's state, and start the pass's server on the local rung:

```bash
canon pr drive-copy <number> --baseline --serve --json
```

Branch on `reason` rather than on the exit code.

- `copied` means the address serves a throwaway copy rebuilt from the worker's worktree, or from the pinned checkout when the record carries `checkout`. Keep `copied` for the comment.
- `copied` carrying `url` means the pass's own server answers on the copy. Drive that `url` for every box, in place of the local rung's address.
- `no-config` means the project declares no preview writes, so drive as usual. The check below still runs.
- `no-worktree` means no local worktree holds the branch. Drive, and say in the comment that the worktree check did not run.

### Pinned or unpinned

Read the same record for what a worker's push costs this pass, and say it in the turn before the browser opens.

| The `--serve` record carries | The pass                         | Keys missing from the app's table |
| ---------------------------- | -------------------------------- | --------------------------------- |
| `checkout`                   | Pinned to the head               | None                              |
| `url` and no `checkout`      | Unpinned, on its own server      | `install`                         |
| Neither, on the local rung   | Unpinned, on the worker's server | `serve`, `port`, and `install`    |

An unpinned pass stops at the head checks below on a worker's push, and one on the worker's server is lost to a restart of that server too.

- Say the row as one line, `pinned to <head>` or `unpinned, missing <keys>`, and add it to the comment under the copy line, or under the address line where there is none
- Send the worker the start message `role-reviewer` states on an unpinned pass, before the browser opens
- Send nothing on a pinned pass, which a push cannot reach
- Send nothing and add no line on a hosted rung or a launch-named address, since neither reads the worktree or the worker's server

### A worktree off the head

On the local rung, read `atHead` before the browser opens. The local server serves whatever the worktree holds, so a worktree ahead of or behind the pushed head would post readings no head carries.

- `atHead: false` stops a local-rung pass with nothing posted. Run the stop below, then name `worktreeHead` and `pullHead` to the dispatcher.
- A hosted rung or a launch-named address drives on `atHead: false`, since neither reads the worktree
- A record with no `atHead`, from a binary predating it or a run with no number, drives as before
- A record carrying `checkout` drives on `atHead: false`, since the pass serves the pull request's head and never the worktree

### Refusals that stop the pass

Any other refusal stops the pass with nothing posted, naming the `reason` and `message` for the dispatcher, since a broken `[preview]` table would send the drives into the real folders.

- `seed-failed` and `seed-wrote-worktree` mean the copy lacks its seeded pages, or the seed wrote the tracked files `paths` names
- `serve-failed` means the server never came up, so nothing fresh is left to drive. Name `serve.cause` and the `serve.output` tail.
- `checkout-failed` means no checkout of the head could be added, so name its `commit`
- `install-failed` means the install failed in that checkout, so name the `install.output` tail. The verb removed the checkout.
- `gh-failed` on a project declaring targets means the changed files could not be read, so no app was picked

A binary that rejects `--serve` as an unknown option predates the pass's server. Re-run the command without it, drive the Step 3 address, and say in the comment that the pass drove the worker's server.

### Load one page before box 1

When the record carries `url`, open it in the browser before the first box and read whether the page loads. A 5xx, an error overlay, or a page still blank after the browser's load wait reads as stale.

- Stop the pass with nothing posted on a stale page, run the stop below, and tell the dispatcher `preview-stale` with what the page showed
- Name a restart as the remedy, since the next pass's `--serve` starts the server fresh on a fresh copy
- Treat a `preview-stale` refusal from the verb the same way, naming its `path` and `status`. The verb already stopped the server, and `stopped` reads whether it ended.

## Drive each app the change touches

A project declaring `[preview.targets.<name>]` tables gets a record carrying `target`, the app this copy serves, and `targets`, every app the pull request changed. `main` names the flat table. A record with neither key is one app, driven as above.

Drive the boxes that belong to the app `target` names, then serve the next name in `targets` and drive its boxes, until every name has had a turn:

```bash
canon pr drive-copy <number> --serve --target <name> --json
```

- Read `tip` off `canon pr head <number> --json` before each further run. Stop the pass with nothing posted when it left `<head>`, since a pinned run would then serve a head the first app never showed.
- Leave `--baseline` off, since the check below compares against the state before the first app was driven
- The run ends the last app's server before it starts the next, so finish every box and sweep on one app before moving on
- A record with no `url` means that app declares no `serve`. Drive the `url` that `canon pr local --root <worktree> --target <name> --json` returns, off the record's `worktree`.

### Every app on the local rung

A hosted or launch-named address shows one app, and nothing on the record says which. When `targets` names more than one, take the local rung for all of them, and run the first command again with `--serve` when Step 3 took another.

On `no-worktree` the apps go unread. Stop with nothing posted when the boxes carry more than one `(app: <name>)` marker, since the one address cannot show them all.

### The pin of each app

One app's `install` never reaches another's, so read `### Pinned or unpinned` off every `--serve` record and give each app its own line in the comment. Before opening an unpinned app after the first:

1. Send the worker the start message, unless an earlier app already sent it.
2. Stop with nothing posted when the first record read `atHead: false`, since the worktree this app serves was off the head then.
3. Run the `--check` command below, and stop with nothing posted on `head-moved` or `changed`, since this app then serves a tree the head does not hold.

### Which boxes belong to an app

Place a box by its `(app: <name>)` marker. Where a box carries none, place it by the page its line names, never by the diff, which this pass does not read. One that fits several apps is driven on each, and the verdict names the guess.

- Serve an app with no box of its own too. Load the page it opens on, run the Step 6 sweep there, and say in the comment that no box covered it, so a changed app never closes unopened.
- A refusal on one app stops the whole pass as it does above, since a verdict over one app would cover the head for both
- Post one verdict over every app once the last is driven, naming under the address line the apps it drove

### No declared preview

`no-config` with `target` null means the project declares targets and none covers the change, with no flat table to fall to. Drive as usual off the Step 3 address, and never pass `--target` to force an app the change left alone.

## Stop the pass's server

Run the stop on every path out of a pass that started a server, being the post, a stale page, and any stop after `--serve` returned `url`:

```bash
canon pr drive-copy <number> --stop --json
```

- `stopped` and `not-running` continue. One stop ends every app's server, a crashed pass's included, and `servers` lists each.
- A `checkout` reading `removed: false`, there or in a `servers` row, is still on disk. Name its `path` and `detail` in the comment, and leave it for the next `--serve`, which prunes it.
- `stop-failed` means the group survived, so name its `pid` and `port` in the comment, or in the stop message when nothing is posted, and leave it for the dispatcher
- Any other refusal, such as `gh-failed`, left the server up. Name the `reason` with the `pid` and `port` the `--serve` record carried, the same way.

## Before the post

At the start of Step 7, with the browser closed since Step 6, run the stop above first, so the server writes nothing after the read. Then read whether the drives changed anything git tracks in the worker's worktree:

```bash
canon pr drive-copy <number> --check --json
```

- `clean` continues with the post
- `changed` stops the pass. Step 7 posts it open with every path in `paths` named, and Step 8 ticks nothing, since the boxes ran against a tree the drives rewrote.
- Leave each changed path as it stands. The worktree is the worker's, so the pass reports a change and never reverts it.
- A refusal, `no-worktree` and `no-baseline` among them, means the check did not run. Say so in the comment rather than reading it as clean.

### A moved head

`head-moved` means the worktree's commit moved since the baseline, by a commit or an amend, even when its status reads clean.

- On the local rung it stops the pass with nothing posted, since the boxes ran across two commits. Name `from`, `to`, and any `paths` to the dispatcher, leaving each path as it stands.
- On a hosted rung or a launch-named address it continues, since neither read the worktree. Read its `paths` as `clean` when empty and as `changed` otherwise.
- On a pass where every app's `--serve` record carried `checkout`, `head-moved` and `changed` both continue, since nothing the pass ran touches the worktree
- Read the moved head and any `paths` there as the worker's own fixes, named in the comment, and tick boxes as usual
