---
name: prompt-draw
description: Why asking for one board drawing is a saved prompt, and the prompt-only bound it keeps
---

# Prompt draw requirement

## Gap

Without this prompt, a user who wants to see one thing on the design board retypes the same ask, and a part they forget goes missing. The drawing comes back templated, unchecked in dark mode, or behind a link that does not open on their computer.

## Must

- The sent prompt asks for one version of the thing in the argument, drawn on the project's board with the design skills loaded
- It asks for related frames in named sections, and for the project's own board to be found, or started when none exists
- It asks for a drawing that explains something to be filed under `Teach`, where the user looks for it later
- It asks for a look in light and dark before the user sees it, and a link checked to open on their computer
- An ask that is really a choice between looks comes back pointing at `design-pick`

## Must not

- Carry steps, guards, or command lines in the body, since the skills the session loads hold them
- Ask for a set of options or take a pick

## Out of scope

- Drawing options and taking the pick, which `design-pick` owns
- A figure inside a document, which `draw-figure` owns
