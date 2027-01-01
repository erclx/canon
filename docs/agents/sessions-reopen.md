---
title: Sessions reopen
description: Bringing a closed session back in the background under the id it had, the two ways a session was closed, what each way keeps, the copy the command closes, and the refusal reasons
kind: reference
---

# Sessions reopen

`canon sessions reopen` finds a closed session of this project by name and starts it again in the background, with its conversation and the instructions you give it. It reports success only when the same session came back under the same id.

```bash
canon sessions reopen planner-parser "Plan the next row"
canon sessions reopen planner-parser "Plan the next row" --dry-run --json
canon sessions reopen reviewer-parser - --json < .canon/tmp/parser/brief.md
```

The name matches whole, ignoring case, the way `canon sessions read` matches it, and a sessionId works in its place. Instructions are required, since a session opened without them sits idle. Pass `-` to read them from stdin, which also carries text opening on a dash.

**How it was closed**

The command reads `claude agents --json --all` to tell the two cases apart, and picks the way back that fits.

| `closed`  | Session                                                     | Comes back with                                      |
| --------- | ----------------------------------------------------------- | ---------------------------------------------------- |
| `stopped` | Ended or stopped, and still on Claude Code's list           | The settings Claude Code saved, its name among them  |
| `removed` | Taken off that list, as `canon sessions reap --remove` does | The model and effort of its last reply, and its name |

A stopped session takes no `--model`, `--effort`, or `--talk`, since Claude Code answers any option with a copy under a new id. A removed one takes all three.

- `--model` and `--effort` win over what the log says
- `--talk` leaves the question tool on. A removed session otherwise comes back without it, unless its name ends in `-talk`.
- `--dry-run` reports how the session was closed and what would run, and starts nothing

## Output

Branch on `state` in the record.

| State          | Meaning                                                       | Exit |
| -------------- | ------------------------------------------------------------- | ---- |
| `reopened`     | The same session runs again                                   | 0    |
| `would-reopen` | A dry run that found a way back                               | 0    |
| `refused`      | Nothing started, with the `reason`                            | 1    |
| `failed`       | `claude` ran and the session did not come back, with `reason` | 1    |

Once a way back is found, the record carries `sessionId`, `name`, `closed`, `folder`, and `args`. `folder` is where the session was launched and is launched again, and `args` is what `claude` takes there.

**Failures**

Claude Code answers a resume it will not continue with a copy, and exits 0. The command compares the id the launch printed with the one it asked for, so that copy never reads as success.

| Reason          | Meaning                                                                              |
| --------------- | ------------------------------------------------------------------------------------ |
| `copy-started`  | Another id came back. The command stopped and removed it, and `copy` holds its `id`. |
| `launch-failed` | `claude` printed no id it could read, with what it printed in `message`              |

Read `copy.closed` after a `copy-started`. False means the copy is still listed or the list could not be read, and `message` gives the two commands that close it. After a `launch-failed`, look for the session in `canon sessions list` before trying again, since it may have started.

## Refusals

| Reason             | Meaning                                                                          |
| ------------------ | -------------------------------------------------------------------------------- |
| `bad-input`        | A blank name or blank instructions, or a model or effort that is not one word    |
| `no-logs`          | This machine holds no session logs                                               |
| `no-repository`    | This directory resolves to no repository                                         |
| `other-repository` | The id belongs to a session launched in another project                          |
| `not-found`        | Nothing has the name, and `sessions` lists the newest five                       |
| `several`          | More than one session has the name, and `sessions` lists them                    |
| `live`             | It still runs, a session waiting on a usage limit included, so send it a message |
| `maybe-live`       | The roster cannot say whether it runs                                            |
| `desktop`          | It was started in the desktop app                                                |
| `folder-gone`      | The folder it was launched in no longer exists                                   |
| `no-list`          | `claude agents` could not be read, so the two cases cannot be told apart         |
| `keeps-settings`   | `--model`, `--effort`, or `--talk` on a stopped session                          |
| `no-settings`      | A removed session whose log names no model or effort, so pass both               |

## See also

- [Sessions read](sessions-read.md): reading what was said in a session without starting it
- [Sessions reap](sessions-reap.md): closing the sessions this brings back
- [Manage multiple agents with agent view](https://code.claude.com/docs/en/agent-view.md): when Claude Code continues a session and when it starts a copy
