---
name: design-record
description: Keeps the design record at `canon/DESIGN.md`, carrying a picked design's values into the stylesheet and its intent and interactions into the document. Use when asked to "land this pick", "record this design rule", or "update DESIGN.md". Do NOT use to take a pick, which is `design-pick`.
metadata:
  family: ship
---

# Design record

Keep the record of what the project's design is, being `canon/DESIGN.md`. It holds the rules and each role's intent, and no pictures. Read its standard at `${CLAUDE_SKILL_DIR}/references/design.md` before writing it, and `design-classes.md` beside it when declaring which device classes a surface supports.

A pick stays on the board as a locked frame, which a plan cites and a build matches. This skill carries what the pick settled into the document.

## Guards

- Never carry a value from a candidate the operator has not picked. A draft lives on the board.
- Copy no frame into the repository. An older project may still track pictures of its picks, so leave those files as they stand, neither adding to them nor deleting one.

## Carry a pick into the design document

A pick that settles color, type, spacing, radius, or an interaction changes the design document. Write nothing when the pick changed layout or structure alone, since the picked frame carries that, except the operator's window where the pick hands one over.

- Carry each value into the stylesheet the document's lead names, and its intent into the document's sections under `design.md`
- A project with no stylesheet yet writes one of its own for the values, and the lead names its path
- A values record names in its lead the module it renders from and the command that renders it. Edit that module and run that command, never the document.
- A pick settling an interaction, such as a drag range or what a tap opens, writes one row to `## Behavior`, naming the surface as `design.md` states
- A pick taken on the live prototype writes its row too, since no frame carries the interaction

### A surface the record has no row for

A pick can settle a rule for one kind of surface, such as a landing page, while every rule in the record describes another. Written as a general rule, it then governs both.

- Look for a second kind of surface first, in the record and the code, such as a site beside an app. Where there is none, write a general rule and ask nothing.
- Ask which surfaces the project has where a second kind shows and the pick's own has no row in `## Surfaces`, once per run, through the structured question surface
- Write the settled rule as a row naming its surface, adding the table under `design.md` where the record has none
- Where nobody can answer, write the row under the surface the pick was drawn for, and say it was not confirmed

### The operator's window

`design-pick` asks for the window once per app and hands it over with the pick, a layout pick included. Write it as the `operator window` tail on the `Draw widths:` line in `## Layout`, under `design.md`.

- Add the line where the record has none, naming the fallbacks first, as `Draw widths: 390, 768, 1280, operator window <w>x<h>`
- Add `## Layout` for it where the record has no such section
- Keep each other app's size already on the line

### Board paths

Never cite a board frame path from the document. The board folder is gitignored, so the citation resolves on one machine alone.

## Output

```plaintext
✅ Design record: <carried or unchanged>
Design: <the stylesheet and design document the values went to, each Behavior row written, or unchanged>
```

Emit every path from the project root.
