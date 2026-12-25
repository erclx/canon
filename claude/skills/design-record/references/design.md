---
title: Design reference
description: Shape and content rules for canon/DESIGN.md
---

# Design reference

Applies to `canon/DESIGN.md`. Captures visual intent and the decisions behind how things look, not a style guide, component spec, or framework reference. Update when a visual decision is made or a rule changes.

## Contents

- [Scope](#scope)
- [Two shapes](#two-shapes)
- [What goes in](#what-goes-in)
- [What does not go in](#what-does-not-go-in)
- [Format](#format)
- [Frontmatter](#frontmatter)
- [Prose budget](#prose-budget)
- [Sections](#sections)
- [The uncertainty tag](#the-uncertainty-tag)
- [Template](#template)

## Scope

Governs the visual-intent document at `canon/DESIGN.md`, being the rules and omissions that keep visual scope closed, the intent behind each role, and the pointer to where the values live.

Does not govern:

- Per-domain implementation narrative: `context.md`
- The token values themselves, which live in the project's stylesheet

## Two shapes

- **An intent record** is the shape a project writes by hand, carrying rules, omissions, and each role's intent, with a lead naming the stylesheet. It carries no value, since a hand-typed copy drifts.
- **A values record** is generated from a token source and carries value tables beside the rules. Never hand-edited, its lead names the module it renders from. The toolkit's own record is one.

Everything below applies to both shapes unless it names one.

## What goes in

- In the lead, the stylesheet a reader takes values from, such as `src/styles/tokens.css` or a Tailwind `@theme` block
- What each color role and each shape role is for, with the custom property that carries it
- Layout constraints and sizing rules not obvious from the stylesheet and the code
- Visual rules a developer could get wrong without guidance
- Non-obvious omissions ("no motion", "no custom icons") that prevent scope creep

## What does not go in

- A token's value in an intent record, whether a hex, a font stack, a size, a step, or a radius. The stylesheet the lead names carries it.
- CSS classes and prop names. Those live in code.
- Anything that needs updating every time the code is refactored
- The history of how a value or a mark was chosen, being the candidates, the rounds, and the date of a pick. State the rule and cut the trail, since version control keeps it.

## Format

- Write every rule as a short bullet, one decision per line, within `## Prose budget`.
- Plain English over technical notation. If a section could be removed and the developer would still build correctly from the stylesheet and code alone, remove it.
- Keep table headers and role names intact so the parser can read the tables.

## Frontmatter

Both fields are optional, and a record without them audits as it always did. Frontmatter never counts toward the prose budget.

- `themes:` lists each theme as the stylesheet prelude that opens it, such as `:root` or `@media (prefers-color-scheme: dark)`.
- `canon design audit` checks every color property `## Colors` names against each theme, and reports a theme that omits one or opens no block.
- `reviewed:` is the day the record was last read whole, as `YYYY-MM-DD`. `canon records stale canonical` returns it with the releases tagged since.
- No skill step sets `reviewed:`, so whoever reads the record whole updates it.

Quote style and spacing may differ between the record and the stylesheet. A declaration inside a declared media query counts for the query alone, and `:root` never matches `:root[data-theme='dark']` by containment. A values record renders `reviewed:` from its token module and declares no `themes:`.

## Prose budget

The record is a lookup, so its prose stays short enough to scan. Why a rule was chosen belongs in the project's context entry for design, never here.

- Overview: one paragraph of at most 60 words
- Any other section: at most 3 rules beside its table, each at most 25 words. A bullet is one rule, and so is a paragraph.
- The lead before the first section: at most 40 words

Headings and table rows are never counted, and a section holding a table and no rules is within budget. A bullet wrapping over several lines counts as one rule, and a nested bullet counts as its own.

## Sections

Use `## Overview`, `## Colors`, `## Typography`, `## Spacing`, `## Shapes`, `## Motion`, and `## Iconography`, in that order, which follows Google's DESIGN.md for the sections the two share.

- An optional `## Layout` sits between Spacing and Shapes
- The parser still reads the earlier names `## Personality`, `## Color`, and `## Borders` as the sections they became

In an intent record, `## Colors` carries a `Role | Property | Intent` table and `## Shapes` a `Role | Property | When used` table. Each row names the custom property the stylesheet declares for that role, such as `--color-accent`. Typography and Spacing carry rules alone.

Add either optional section, and the one line Layout may carry, when the project has content for it:

- `## Layout`: page width, breakpoints, and grid rules as current constraints. `ui-craft` captures at these, and at 390, 768, and 1280 for a project declaring none.
- `Draw widths:`, a line inside `## Layout` naming the phone, tablet, and desktop widths a board draws at, then an optional `operator window <w>x<h>` tail, which `design-pick` reads
- `## Mark`: the logo's construction rules and the files that carry it

### Behavior

An optional `## Behavior` sits last, after `## Iconography`, so the order shared with Google's DESIGN.md stays untouched. It holds the interactions a design session settled that no frame can show, such as a drag range or what a tap opens.

- It is a `Surface | Behavior` table, one row per interaction, since the prose budget skips table rows and a check reads it by row
- The Surface cell names the app part a user meets the surface in, as `` `board` ``. A plan citing a design for that part writes the same name, which is how the check finds the row.
- The Behavior cell states one interaction with its range or persistence, such as `A frame resizes from its corner grips, 120px to 1600px`
- `canon intake drive-check` fails a row with no drive entry, one not driven with no reason, and an entry naming no row, matching by both cells with a bold label and trailing period dropped

The section belongs to an intent record. A values record adds it through the module it renders from, never by hand.

## Device classes

The classes a project supports live under `[device-classes]` in `canon/config/app.toml`, or in `canon/config/device-classes.toml` before it, not in the record. A project with no table supports all three of phone, tablet, and desktop.

A `[device-classes]` table holds a `default` list and a `why`, and each `[device-classes.scopes.<name>]` table names a surface that differs. `canon docs app-config` lists every key in both.

```toml
[device-classes]
default = ["desktop"]
why = "The board is a two-dimensional canvas, exempt from Reflow"

[device-classes.scopes.landing]
groups = ["landing"]
paths = ["web/"]
classes = ["phone", "tablet", "desktop"]
why = "The landing page is responsive and meets phones first"
```

- A changed path matches a scope by a prefix in `paths`, and one matching no scope takes the default. A name in `groups` matches `canon design classes --group` alone, never a path.
- A change touching several surfaces takes the union of their classes
- `canon design classes` prints the classes for a group, a path, or the changed paths. A screenshot case has none, so it names its scope as `deviceScope` or captures at the default.
- A reader places a width under 600 in phone, 600 to 839 in tablet, and 840 and up in desktop
- The gate's Device classes stage fails a bad class name, an unknown key, or a missing `why`, rather than letting a reader drop a class

Declare fewer only for content that needs a two-dimensional layout, such as a canvas or a drawing tool. Leaving phone out also drops the 320 reflow check, since WCAG Reflow exempts that content.

A record still carrying a `Device classes:` line under `## Layout` fails the same stage. Move its classes into `default` with a `why`, and delete the line.

## The uncertainty tag

Applies to a values record alone. An intent record carries no value to tag, and a guessed value is marked where it is written, in the stylesheet.

### Writing the tag

A cell no source anchors ends in ` ? verify`, written inside the cell rather than as a trailing column, since a trailing marker breaks the table parse. A cell wrapping itself in a code span carries the tag inside the span, as in `` `#ffffff ? verify` ``, and both spellings parse.

- The renderer splits the tag off the value, so a swatch and a font sample are built from the value alone and the marker shows beside it
- The preview reports anchored cells against tagged ones, which is where a reviewer reads the record's overall confidence

### Which columns count

The table fixes which columns the ratio reads, not the record. The first column names its row, and `Multiplier` and `When used` restate what the row carries, so no source could anchor them and none is counted.

| Section    | Counted columns                           |
| ---------- | ----------------------------------------- |
| Colors     | `Intent`, `Value`                         |
| Typography | `Family`, `Weight`, `Size`, `Line height` |
| Spacing    | `Value`                                   |
| Shapes     | `Radius`, `Width`                         |

A cell tagged outside that set counts anyway, so a marker the preview draws is never missing from the ratio beside it.

### Prose sections

A prose section takes its uncertainty inline instead, in a sentence saying what is proposed and what has yet to confirm it. A tag appended to a paragraph renders verbatim.

## Template

The template is the intent record. The column headers are read by exact key, so they stay verbatim. Row names are not, which leaves a project free to rename a role, add one, or drop one it has no use for.

```markdown
---
themes:
  - ':root'
  - ":root[data-theme='dark']"
reviewed: YYYY-MM-DD
---

# Design

Values live in `<path to the stylesheet>`. This record holds the intent behind them.

## Overview

<one paragraph on voice, tone, and the feeling a user should have>

## Colors

- <a rule a developer could get wrong>

| Role   | Property         | Intent           |
| ------ | ---------------- | ---------------- |
| <role> | `--color-<role>` | <what it is for> |

## Typography

- <how the roles divide between families, and any role that breaks the pattern>

## Spacing

- <the base unit and how the scale steps>

## Shapes

- <a rule about radius or border a developer could get wrong>

| Role   | Property          | When used   |
| ------ | ----------------- | ----------- |
| <role> | `--radius-<role>` | <when used> |

## Motion

- <whether motion is used at all, and if so the default duration and easing>

## Iconography

- <style, source library, and whether custom icons are allowed>

## Behavior

| Surface   | Behavior                                         |
| --------- | ------------------------------------------------ |
| `<group>` | <one interaction, with its range or persistence> |
```
