# Project

[One or two line description]

## Context

- Before non-trivial work in a domain, read its entry under `canon/context/`. Find it from the index anchor below.

@canon/REQUIREMENTS.md
@canon/context/index.md

## Commands

[Keep the check command below, and add a command only when most sessions run it. One that a single kind of task needs goes in that task's entry under `canon/context/`.]

- Run `bun run check:changed` to verify before a push, the gate the pre-push hook runs, and `bun run check` for the full run by hand. Neither writes, so run `bun run format` to fix before committing.

## Key paths

[List a folder only when its name misleads or hides something, and leave out one whose name explains it.]

- `[folder]/`: [what its name does not say]
- `canon/DESIGN.md`: visual intent, pointing at the stylesheet that holds the values
