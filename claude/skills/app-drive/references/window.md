---
title: Driving a desktop window
description: Step 1 and the close of app-drive for a target naming window, covering the binary check, the isolated launch with a debug port and the occlusion flags, the DevToolsActivePort read, the canon browser attach, what the window takes and records not-driven, and the stop
---

# Driving a desktop window

Read at Step 1 of `app-drive` when the target the drive runs names `window`, and again at the close. A desktop app has no address for `canon pr local` to confirm, so the drive launches the binary with a debug port and attaches the same `canon browser` CLI a web drive uses.

The copy is still made, built, and closed per `isolate.md`. This file replaces only its serve and address steps, since `launch` here leaves a binary rather than a server.

## Find the binary

`window` is a path relative to the target's `root`, naming the executable `launch` leaves. Resolve it as `<worktree>/<root>/<window>` once `launch` exits.

- Stop on a path naming no file, quoting the resolved path to the operator, rather than attaching to nothing
- On macOS the executable sits inside the bundle, such as `out/App.app/Contents/MacOS/App`, and the drive runs it directly
- Never start it through `open` or a desktop shortcut, which can hand the launch to a running instance and drops the flags and folders below

## Launch it isolated

Make a state folder with `mktemp -d`, outside the repository, and start the binary in the background from the target's `root`. Never detach it with `nohup`, `setsid`, or `disown`, since this session is the stop.

```bash
HOME=<state>/home XDG_STATE_HOME=<state>/state XDG_CONFIG_HOME=<state>/config \
APPDATA=<state>/appdata LOCALAPPDATA=<state>/localappdata \
<binary> --remote-debugging-port=0 --user-data-dir=<state>/user-data \
  --disable-features=CalculateNativeWinOcclusion \
  --disable-backgrounding-occluded-windows \
  --disable-renderer-backgrounding
```

Pass every flag on every launch, whatever the platform.

- `--user-data-dir` gives the drive its own instance, so an app the operator already has open never receives the launch through its single-instance lock
- The five folders keep the operator's own app state, settings, and caches out of reach, so the drive leaves them untouched
- The three occlusion flags keep a covered or background window painting, without which `hover`, `drag`, and a window-opening click time out
- Port `0` lets the app pick a free port, and it binds to `127.0.0.1` alone

## Read the port and attach

The app writes its port as the first line of `<state>/user-data/DevToolsActivePort`. Wait for that file, and stop with the launch's own output if the process exits before it appears.

1. Read the port and write `http://127.0.0.1:<port>` as the drive log's `Address` row.
2. Attach with `canon browser -s=<project>-drive attach --cdp http://127.0.0.1:<port>` from the scratch folder Step 2 names.
3. Take a `snapshot` before the first step, as a web drive does.

Run the CLI on the same machine side as the app, since the loopback port is unreachable across a virtual machine boundary such as WSL and a Windows host.

## What the window takes

The attached window answers every command a web drive sends, so scripts, goals, and findings run as `SKILL.md` states. `access` is ignored, since the window opens on its own start state.

- A window the app opens lists in `tab-list`, and `tab-select <n>` moves the drive to it
- A ref from before a `reload` or a window change clicks nothing, so take a fresh `snapshot` first
- A step needing a native menu, a native dialog, the tray, or a global shortcut is `not-driven`, with the surface named in its reason, since the attach reaches web content alone
- A step needing the app's main process is `not-driven` the same way

## Stop it

Close per `isolate.md`, with the binary in place of the server.

1. Run `canon browser -s=<project>-drive detach`.
2. Stop the binary by the process id this session started, and confirm the port no longer answers.
3. Remove `<state>`, then remove the copy per `isolate.md`.

Stop the binary even after it crashed mid-drive, since a helper process can outlive the window. A session that crashed before its close leaves `<state>` to the system's temp sweep, as it leaves the copy.
