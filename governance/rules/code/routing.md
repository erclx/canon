---
description: Names the skill to load before each kind of edit, asks for a read before the first change, and bans deferred-work words in comments
---

# Code standards

## Before changing files

- Open a file of the same kind with Read before your first change to it in a session. A shell edit loads no rule for that kind of file, and a read does.
- When a skill a rule names does not resolve, report it rather than proceeding silently.

## Code

- Load the `canon:codebase-layout` skill before placing a new file.
- Load the `canon:code-craft` skill before deciding the shape of a new function, class, or module.
- Load the `canon:code-craft` skill before writing a comment in code or config, and run `canon comments scan` after.
- Load `canon:api-design` before shaping a public function, flag or output, record format, endpoint, or caller-handled error.

## Other files

- Load `canon:ui-craft` for how a page or component behaves and `canon:design-taste` for how it looks.
- Before a board frame, load `canon:design-taste`, plus `canon:ui-craft` for a screen. Group related frames in named sections.
- Load `canon:markdown-craft` before a substantial markdown edit, `canon:write-human` before prose, and `canon:draw-figure` before a figure. Run `canon markdown audit <path>` after.
- Load `canon:ci-workflow` before editing a workflow.
- Load `canon:write-skill`, `canon:write-hook`, or `canon:write-rule` before a hand edit to a skill, a hook script, or a rule. A new project convention is a rule, not a `CLAUDE.md` section.
- Load `canon:context-sync` before a hand edit under `canon/context/`.

## Outside facts

- Load `canon:search-craft` to read the docs for the version in use, before calling a library API new to the codebase or writing down how a third-party service, console, or platform feature behaves.
- Name what those docs leave open rather than guessing it, and load `canon:plan-groundwork` to settle it only before a plan commits to it.

## Degradation vocabulary

- Never write `TODO`, `FIXME`, `HACK`, or `XXX` in a comment.
