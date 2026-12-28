---
reviewed: 2026-12-28
---

# Design

Authoring guidance: `claude/skills/design-record/references/design.md`. Rendered from `src/design/tokens.ts` by `canon design regen`, so edit the module and never this file. Why each value was chosen lives in `canon/context/features/design.md`.

## Overview

An open page: a plain neutral ground, near black in dark, with ink text in Geist and Geist Mono for code, a command, or shell output. Space parts the sections rather than lines. The vermilion pip of the mark is the one accent, and it fills one card.

## Colors

- One accent, the mark's pip, and no second color in a structural role. A theme-fixed surface reads the `--color-dark-*` or `--color-light-*` family.
- Every text role clears WCAG AA at 4.5:1 against each ground it is drawn on.
- `waiting`, `mascot`, `pick`, and `pull-request` belong to the agent list alone. `warning` and `error` exist only in the terminal, as ANSI codes.

| Role               | Intent                                                             | Value   |
| ------------------ | ------------------------------------------------------------------ | ------- |
| background         | page canvas                                                        | #0d0d0c |
| surface            | a check card or a command box                                      | #2a2a27 |
| raised             | a menu over the page                                               | #333330 |
| band               | the selected row in the agent list                                 | #373735 |
| border             | the edge around code, and a divider in a menu                      | #3a3a36 |
| edge               | the lines above and below a prompt                                 | #5c5c58 |
| text               | headings, code, a control, the current link                        | #f4f4f2 |
| text-body          | default body copy                                                  | #d2d0cb |
| muted              | leads, captions, and links not current                             | #b0aea7 |
| accent             | the pip, the refusal card, and a state that needs a look           | #ff6b42 |
| on-accent          | text on the refusal card                                           | #160803 |
| success            | done, and a string in code                                         | #87d787 |
| waiting            | the glyph of a session that needs an answer                        | #e5b567 |
| view-text          | names and headings in the agent list                               | #e6e6e4 |
| view-muted         | status lines and times in the agent list                           | #b4b4b0 |
| pick               | the selected name in the agent list and its menu                   | #b1b9f9 |
| pull-request       | a pull request number in the agent list                            | #b99bff |
| mascot             | the robot above the agent list                                     | #d97757 |
| warning            | terminal cautions                                                  | ANSI 33 |
| error              | terminal failures                                                  | ANSI 31 |
| light-background   | page canvas on a light ground                                      | #fdfdfc |
| light-surface      | a check card or a command box, on light                            | #f4f4f2 |
| light-raised       | a menu over the page, on light                                     | #ffffff |
| light-band         | the selected row in the agent list, on light                       | #ececea |
| light-border       | the edge around code, and a divider in a menu, on light            | #dcdcd8 |
| light-edge         | the lines above and below a prompt, on light                       | #b9b9b4 |
| light-text         | headings, code, a control, the current link, on light              | #121212 |
| light-text-body    | default body copy on a light ground                                | #3b3b38 |
| light-muted        | leads, captions, and links not current, on light                   | #63625e |
| light-accent       | the pip, the refusal card, and a state that needs a look, on light | #c2380e |
| light-on-accent    | text on the refusal card, on light                                 | #ffffff |
| light-success      | done, and a string in code, on light                               | #37733a |
| light-waiting      | the glyph of a session that needs an answer, on light              | #94670f |
| light-view-text    | names and headings in the agent list, on light                     | #1c1c1c |
| light-view-muted   | status lines and times in the agent list, on light                 | #5c5c58 |
| light-pick         | the selected name in the agent list and its menu, on light         | #121212 |
| light-pull-request | a pull request number in the agent list, on light                  | #5c5c58 |
| light-mascot       | the robot above the agent list, on light                           | #c8623f |

## Typography

- Geist for every role except `code`, `sample`, and `view`, which take Geist Mono.
- Tracking tightens with size, from `-0.025em` at `note` to `-0.05em` at `verdict`, and stays at none from `intro` down.
- Fifteen steps. Drawn sizes within 1px share one unless that moves a line break, and a new size joins the nearest step.

| Role    | Family                                           | Weight | Size      | Tablet    | Phone     | Line height |
| ------- | ------------------------------------------------ | ------ | --------- | --------- | --------- | ----------- |
| verdict | Geist Variable, DejaVu Sans, sans-serif          | 600    | 8rem      | 5.25rem   | 4.75rem   | 1           |
| hero    | Geist Variable, DejaVu Sans, sans-serif          | 600    | 4.5rem    | 3.375rem  | 2.5rem    | 1           |
| card    | Geist Variable, DejaVu Sans, sans-serif          | 600    | 3.75rem   | 2.75rem   | 2.75rem   | 1           |
| quote   | Geist Variable, DejaVu Sans, sans-serif          | 600    | 3.5rem    | 2.625rem  | 1.9375rem | 1.07        |
| display | Geist Variable, DejaVu Sans, sans-serif          | 600    | 3.125rem  | 2.5rem    | 2rem      | 1.05        |
| step    | Geist Variable, DejaVu Sans, sans-serif          | 600    | 3.125rem  | 2.625rem  | 1.875rem  | 1.05        |
| heading | Geist Variable, DejaVu Sans, sans-serif          | 600    | 1.875rem  | 1.875rem  | 1.375rem  | 1.5         |
| note    | Geist Variable, DejaVu Sans, sans-serif          | 600    | 1.75rem   | 2rem      | 1.75rem   | 1.18        |
| intro   | Geist Variable, DejaVu Sans, sans-serif          | 400    | 1.375rem  | 1.1875rem | 1.0625rem | 1.45        |
| lede    | Geist Variable, DejaVu Sans, sans-serif          | 400    | 1.25rem   | 1.125rem  | 1.0625rem | 1.45        |
| detail  | Geist Variable, DejaVu Sans, sans-serif          | 400    | 1.125rem  | 1.125rem  | 1rem      | 1.5         |
| body    | Geist Variable, DejaVu Sans, sans-serif          | 400    | 1.0625rem | 1.0625rem | 1rem      | 1.5         |
| label   | Geist Variable, DejaVu Sans, sans-serif          | 500    | 0.875rem  | 0.875rem  | 0.875rem  | 1.5         |
| small   | Geist Variable, DejaVu Sans, sans-serif          | 500    | 0.8125rem | 0.8125rem | 0.8125rem | 1.5         |
| view    | Geist Mono Variable, DejaVu Sans Mono, monospace | 400    | 0.9375rem | 0.875rem  | 0.8125rem | 1.47        |
| sample  | Geist Mono Variable, DejaVu Sans Mono, monospace | 400    | 1.125rem  | 1.125rem  | 1rem      | 1.9         |
| code    | Geist Mono Variable, DejaVu Sans Mono, monospace | 400    | 0.9375rem | 0.875rem  | 0.8125rem | 1.5         |

## Spacing

- Seven steps. `md` sits at 3.5 because a control needs 14 pixels.

| Step | Multiplier | Value    |
| ---- | ---------- | -------- |
| xs   | 1          | 0.25rem  |
| sm   | 2          | 0.5rem   |
| md   | 3.5        | 0.875rem |
| lg   | 6          | 1.5rem   |
| xl   | 10         | 2.5rem   |
| 2xl  | 16         | 4rem     |
| 3xl  | 24         | 6rem     |

## Layout

- Capture widths: 390, 768, 1280 as evidence, and 1536 swept alone. 320 is the reflow floor, checked for sideways scroll and never captured.
- Every width query in the generated stylesheets opens a range one of these widths reaches.
- Draw widths: 390, 768, 1280, the capture set. Every pick is also checked for sideways scroll at 320.

## Shapes

- A fill marks a card or a command box, and a 1px `border` marks code. Nothing takes both.
- No line parts two sections, two steps, the header, or the footer. The agent list draws two, above and below its prompt.
- One shadow drops behind the refusal card on light. A menu takes `popover`.

| Role   | Radius | Width | When used                                    |
| ------ | ------ | ----- | -------------------------------------------- |
| card   | 14px   | none  | a check card                                 |
| panel  | 12px   | 1px   | code, a menu, and the install button         |
| field  | 10px   | none  | a command box                                |
| action | 8px    | none  | a small control and a menu entry             |
| chip   | 5px    | none  | the focus ring of a link or a prompt         |
| marker | 2px    | none  | a scrollbar and the status dot, sized at 6px |

| Token                    | Value                                                                    | When used                                  |
| ------------------------ | ------------------------------------------------------------------------ | ------------------------------------------ |
| `--shadow-refusal`       | 0 0 #0000                                                                | the refusal card, which casts none on dark |
| `--shadow-popover`       | 0 0 0 1px rgba(255, 255, 255, 0.1), 0 16px 36px -16px rgba(0, 0, 0, 0.7) | a menu over content                        |
| `--shadow-light-refusal` | 8px 8px 0 #121212                                                        | the refusal card, on light                 |
| `--shadow-light-popover` | 0 0 0 1px rgba(0, 0, 0, 0.08), 0 16px 36px -16px rgba(0, 0, 0, 0.3)      | a menu over content, on light              |

## Motion

- Three durations and one curve. Nothing fades in on arrival, so every section shows whole before it is reached.
- The agent list alone moves by itself, on Claude Code's 1.2s spinner and 1.4s pulse. It rests off screen, under a pointer, and on Pause.
- Under reduced motion every end state renders at once, so a duration is never the only way to reach one.

| Token                 | Value                          | When used                      |
| --------------------- | ------------------------------ | ------------------------------ |
| `--duration-feedback` | 120ms                          | hover, press, and toggle       |
| `--duration-fade`     | 240ms                          | a fade in or out               |
| `--duration-move`     | 400ms                          | a row moving in the agent list |
| `--ease-standard`     | cubic-bezier(0.3, 0.7, 0.3, 1) | fades and moves                |

## Iconography

- No icon library. `assets/brand/mark.svg` is the one authored icon.
- The mark takes its colors from `src/design/favicon.ts`: the c in the text ink and the pip in the accent pair.
- The terminal draws glyphs: `│ ├ ✓ ! ✗ + - ◆ ◇ ❯`.
