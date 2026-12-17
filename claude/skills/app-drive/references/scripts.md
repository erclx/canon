---
title: Running a drive script
description: How app-drive runs a script past a failed step, the unrun list a driven script entry states, the passed-script log heading, the script entry in drive.json, and what a good script repeats
---

# Running a drive script

Read before the first script of `app-drive` runs. `config.md` holds the script file format and the `scripts` key, and this file holds the run and its record.

## The run

Each script runs once per persona, its scenarios in file order. A step that fails ends its scenario, not the script, so one early bug cannot hide the rest of the script behind it.

- Log the failed step as a finding with source `script`, its `Did` naming the scenario and the step number
- Go on to the next scenario the persona can reach, reloading or starting a fresh page inside the copy when the failure left the page stuck
- Keep any workaround inside the copy or the drive's own page, and never edit the app, its data, or the checkout to get past a failure
- Record a scenario the persona cannot reach in `unrun` with the reason, such as the failure that left the app unable to start it
- Cite the first finding when a later scenario fails from a cause already logged, rather than opening a second finding for the same bug. The citation goes on the script heading's `Did`, below.

One early bug can surface in several scenarios. The log folds each repeat onto the first finding through its citation, so the count of findings stays a count of causes.

## The log heading

A script run and passed takes a heading per persona, as a passed goal does. Its meta line reads `pass` · script · persona, its `Did` names the script path and each scenario that passed, and it carries `Evidence`.

A script that met a failure still takes that heading for the scenarios that passed, beside the finding for the one that failed. Its `Did` names each unrun scenario too, and each scenario that failed from a cause already logged as `see <nn>`, so a reader of the log alone sees every scenario the run met.

## The record entry

Two fields of `drive.json` tie the record to the config, so the check reads the scripts the drive was meant to run. `drive-record.md` holds the whole shape.

```json
"scripts": [
  {
    "script": "canon/drive/basics.md",
    "persona": "a designer laying out a board",
    "status": "driven",
    "unrun": [
      {
        "scenario": "4. Export the board",
        "reason": "finding 03 left the board empty, so there was nothing to export"
      }
    ]
  }
]
```

- `target` names the config target the drive ran, or `null` for the flat default, and the check reads that target's scripts and personas
- `scripts` holds one entry per configured script and persona, with the path and the persona copied from the config verbatim, since the check matches both exactly
- A script entry takes the `status` and `reason` a goal entry takes, and the list is empty or absent when the config names no scripts
- A `driven` entry states `unrun`, written as `[]` when every scenario ran, and a `not-driven` entry leaves it out

### What the check does with it

`canon intake drive-check` refuses the record as `bad-record` when a `driven` entry carries no `unrun` list, or an unrun scenario carries no reason, which catches a session that stops at a failure and forgets the field.

An unrun scenario with a reason never fails the check. The check lists each one under `unrun`, outside `findings`, with its script, persona, and reason, and a clean check reports nothing else. Name each one in the drive's closing report, or the operator never sees what the drive missed.

## What a good script repeats

A script holds the basics a drive should run the same way every time, so it earns its place by catching what a freshly worded goal misses.

- Repeat a core action after each state that could upset it, such as adding a frame again after an undo, a reload, or a rename
- Check the screen as well as the saved file, since a save that writes correctly can still leave the page showing stale content
- Write the `Check:` line so a persona can read a pass or a fail off it without opening the code
