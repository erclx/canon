---
title: Building against design references
description: How a worker opens a plan's design references and reference images before editing a surface, and where it takes sizes, spacing, and colors from
---

# Building against design references and images

Part of `role-worker`'s `## Where the session stands`. The session reads this file before the first edit to a surface a plan's `## Design references` or `## Reference images` names.

A plan's `## Design references` names the accepted design per surface, as a board frame, and `## Reference images` names other images it was shaped against by main-root path. Either can appear alone. Open both before building, since a worker reading the dark image alone ships a light theme nobody saw.

- Open each cited design in light and dark, with its frame HTML, before the first edit to that surface
- Take sizes, spacing, and colors from the frame HTML rather than from the image
- Report a missing reference by its path rather than building without it
- Leave `None identified.` as it stands and build without a reference

## A cited board frame

An entry naming `.canon/board/<project>/<page>/<frame>.html` cites the picked frame itself. The path starts at the main worktree root, since the board is gitignored and this worktree holds no copy.

- Capture it with `frameboard capture <project>/<page>/<frame> --root <main root>/.canon/board --json`, which writes a light and a dark image, and open both
- Open every frame an entry names, since each width of a pick is its own frame
- Never edit, rename, or delete the frame, since the reviewers compare the build against it. Its lock stops a drag on the board alone, and Frameboard's own verbs still write to it.
- Report a frame that `frameboard list --json` shows with `locked` false as open to change, and build from it as it stands

Once the pull request is open, its description shows the frame beside the built surface, and names each departure with its reason.

- Push each captured theme with `canon pr frames <number> --add <png> --reference <page>/<frame> --pass <stamp> --json`, under a stamp of its own, since one pass holds one image per frame
- Embed the `link` each push returns
