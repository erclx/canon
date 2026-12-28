---
title: Ready-made parts reference ledger
description: Sources for claude/skills/ui-craft/references/ready-made-parts.md, one row per bullet
---

# Ready-made parts reference ledger

The authority is the shadcn/ui documentation at ui.shadcn.com. Starting from it by default is the operator's choice, made after a version list, a compare frame, and a header marker were each redrawn to match it. Which parts it covers and what stays the project's own were settled with it.

## What starts from shadcn

| Bullet                       | Source                                                                                                                                                                                                          | Read       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| The parts it covers          | House choice: the operator asked for shadcn's look on three parts of one page after each was drawn from nothing, and settled on every ready-made part over tabs and menus alone                                 | 2026-12-28 |
| What stays the project's own | House choice: a component default carried up to the whole page makes every project look alike. [Introduction](https://ui.shadcn.com/docs) frames it the same way: "It is how you build your component library". | 2026-12-28 |
| The project's own part wins  | House choice: a design record or component set is a decision already taken, and a second source for one part splits the surface                                                                                 | 2026-12-28 |

## Reading the component

| Bullet            | Source                                                                                                                                                                                                                                             | Read       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Print the source  | [CLI](https://ui.shadcn.com/docs/cli): "Use the `view` command to view items from the registry before installing them". Run in an empty folder, it printed the component and wrote nothing.                                                        | 2026-12-28 |
| Open the guide    | [CLI](https://ui.shadcn.com/docs/cli): "Use the `docs` command to fetch documentation and API references for components". It prints addresses, and [Tabs](https://ui.shadcn.com/docs/components/base/tabs) links the Base UI page behind the part. | 2026-12-28 |
| Names that differ | House choice: these component names do not match the word a person uses for the part. Each one was printed by `view`.                                                                                                                              | 2026-12-28 |

## Taking from it

| Bullet                     | Source                                                                                                                                                                                                                | Read       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| States, spacing, and keys  | House choice for what is taken. [Theming](https://ui.shadcn.com/docs/theming) backs setting colors by role: "We use semantic background and foreground pairs".                                                        | 2026-12-28 |
| Install where it is set up | [components.json](https://ui.shadcn.com/docs/components-json) holds what the CLI reads to place a file. Leaving a project without one alone is a house choice, since setting shadcn up is a decision for the project. | 2026-12-28 |
| Copy everywhere else       | House choice: a project with no React has nothing to install a React component into, and a frame is markup alone                                                                                                      | 2026-12-28 |
| The floor stays over it    | House choice: the skill's references are a floor no look trades against, and a component default is a look like any other                                                                                             | 2026-12-28 |

## Naming what was taken

| Bullet                 | Source                                                                                                                      | Read       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Name the component     | House choice: the operator checks a new part against the component they expect, which they can do only when it is named     | 2026-12-28 |
| Name the project's own | House choice: a part with no component named reads as one nobody looked up                                                  | 2026-12-28 |
| When it cannot be read | House choice: a part drawn from memory of shadcn carries whatever the model recalls, so the handover says what was not read | 2026-12-28 |

## Declined

- Declined shadcn's colors, type, and page blocks, since the look stays with the project and `design-taste` decides it.
- Declined setting shadcn up as part of drawing or building one part, which the project setup asks about on its own.
