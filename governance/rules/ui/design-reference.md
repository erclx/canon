---
description: Build UI against the design the plan cites, and keep canon/design through the design-record skill
paths:
  - 'canon/design/**'
  - '**/*.tsx'
  - '**/*.jsx'
  - '**/*.vue'
  - '**/*.svelte'
  - '**/*.astro'
  - '**/*.html'
  - '**/*.css'
  - '**/*.scss'
---

# Design reference standards

## Where the design lives

- Build UI against the picked board frame or `canon/design/` folder the plan cites, and never edit that frame.
- Load the `canon:design-record` skill before adding, redrawing, or removing a reference under `canon/design/`.
- Never copy, edit, or delete a reference file under `canon/design/` by hand, since the next design sync overwrites it.

## Showing the comparison

- Put the reference the plan cites for each changed surface beside its built capture, light and dark, in the pull request description, naming each departure with its reason.
