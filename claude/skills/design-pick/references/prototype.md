---
title: Clickable prototype
description: The prototype an app surface or a page gets after its first layout pick, covering when it is offered, its two sizes, where it lives, the confirmed flows, its data and what it may save, how it behaves, the pick asked again after use, and the scripted check
---

# Clickable prototype

Read before offering a prototype off a picked surface, and again before building it. An operator understands a design fastest by using it, and a prototype built by hand grows by request, while the static frames go on showing flows the prototype has dropped.

The prototype answers behavior and copy, and the static frames answer the states it cannot show, such as an error page or an empty account. Once both exist, a change request lands on the prototype first, and the frames it contradicts are listed before handover, per `prototype/drift.md` beside this file.

## Contents

- [The offer](#the-offer)
- [Pages read later](#pages-read-later)
- [Place](#place)
- [Scope](#scope)
- [Data](#data)
- [Behavior](#behavior)
- [Asking the pick again](#asking-the-pick-again)
- [Check](#check)

## The offer

A still shows none of what goes wrong while a person types, speaks, or drags. Offer the prototype as soon as the first layout pick lands, so the later rounds draw on what using it shows.

- Offer it on an app surface a person types, speaks, drags, or uses shortcuts on, and on a page a person scrolls through or opens menus on. Never count its screens.
- Offer none for a logo, a palette, or a lone static section, since using one shows nothing its frame does not
- Ask once per surface. A declined offer stays declined through every later round, so note it in the run's output and any handoff note, and reopen it only when the operator asks.
- Say in the offer that a later round can still change the layout, so some of the build may be redone

### Two sizes

Ask which size in the offer itself, before any question about flows, since the answer decides what the next question lists.

| Size                         | What it holds                           | What is asked next                         |
| ---------------------------- | --------------------------------------- | ------------------------------------------ |
| A few flows, suggested first | What a person does most on the surface  | The flow list, per `## Scope` below        |
| The whole product            | Every feature, built a screen at a time | The feature list, per `prototype/whole.md` |

## Pages read later

Each page sits in `prototype/` beside this file, and each is read at its own moment.

- `prototype/home.md`: before drawing a new prototype, before the first change to one that exists, and when a feature is tried after the app ships
- `prototype/versions.md`: before the first publish, and before any later change to a prototype, a new look above all
- `prototype/sections.md`: when the surface is a page with more than one section
- `prototype/whole.md`: when the operator takes the whole product, or the page is already live
- `prototype/drift.md`: before every handover

## Place

The main prototype is one board page named `prototype` in the product's own project, filed under `Prototypes`, never in the project of the run that drew it. Read `prototype/home.md` for the project's name and how to find one that exists.

Record the page on the run's list. A `name-taken` refusal on the page means the surface has a prototype already, so pick it up per `prototype/versions.md` rather than adding a suffix.

- Write one responsive HTML document at `<project>/assets/<page>/page.html`, the folder taking the board page's name, never one per width
- Add one frame per device class as `frameboard frame add <page>/prototype-<px> --width <px> --device on --scroll`, at the widths `widths.md` resolves, laid out as `drawing.md` lays a group
- Fill the frames with `canon prototype publish`, per `prototype/versions.md`, and never by hand. Never use a `--widths` linked width, which draws no device body.
- Inline every style and script, and link a picture or a font as `../assets/<file>`, which resolves from the frame

A frame holds its device's screen height under the one rule in `drawing.md` beside this file, so the prototype scrolls inside its frame the way the app scrolls inside a screen. Fit nothing.

## Scope

Confirm the flow list with the operator before writing the document, as one choice whose first option is the suggested set, per `### Answers that go together` in `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`. A prototype with no agreed list grows one request at a time and gets rebuilt each time.

- Suggest navigation between the main screens, create, edit, delete with undo, and the primary feature. On a page, suggest its menu, its section links, and each control.
- Drop each flow the surface has no place for, such as navigation on one screen, and add the behavior that earned the offer, such as dragging. Mark each flow that saves for real.
- Name the primary feature from the pick's own screens, such as compose for a mail client, and say which screen it starts on
- Build only the confirmed flows. A control outside them renders, does nothing, and says so on screen in a short line such as `Not in this prototype`.
- Show on a fixed corner note which flows the prototype covers, so the operator never mistakes a dead control for a bug

A request arriving after the build that adds a flow goes back through the same question, so the list on screen stays the list built.

## Data

Every record is invented, and none comes from a real product, account, or person, per `design-gather`. Write enough rows to fill each screen at desktop, plus one long value per list to show truncation.

- Fix the prototype's now to one date and time, and show it on screen beside the flow note, so a relative date such as `2 days ago` reads the same on every open
- Hold state in memory alone, so a reload resets every flow to its starting rows. Write nothing to `localStorage` outside `### Saving for real`, since it hides a broken reset.
- Make the starting rows reproduce the screens the pick drew, so the operator meets the picked design on first open

### Saving for real

A flow may save for real when saving is what the operator is judging, such as reopening a draft or undoing across a reload. Every other flow keeps the memory rule above.

- Write to a throwaway place made for this prototype, and never to the operator's own files, accounts, or app data
- Use a `localStorage` key named `<project>/<page>/<frame>` where the browser is enough, since every project's frames share one origin. Say that a board restart loses it, since the port changes.
- Use a new folder from `mktemp -d`, outside the repository, where the flow needs files on disk
- Make the copy as `${CLAUDE_SKILL_DIR}/../app-drive/references/isolate.md` states where the flow needs the real app running
- Name the place on screen beside the flow note, with a control that clears it back to the starting rows

### Removing the place

Nothing else removes a folder or an app copy, so this run does at its close, after the pick is asked again and before Step 6 of `SKILL.md` ends.

- Stop any server started for a saving flow, then delete the `mktemp -d` folder, or remove the copy as `## Close` in `isolate.md` states
- Write the prototype so a saving flow that cannot reach its place falls back to memory and says so on screen, since the page stays on the board without it
- Reload the kept page once the place is gone, and check that it opens on its starting rows with that line showing
- Name the folder or copy in any handoff note while it still exists, so a later session can remove it

## Behavior

The prototype carries the picked shell's breakpoints, so each device frame shows the layout that class ships with, and the phone frame's navigation is the phone pattern the pick drew.

- Gate every transition on `prefers-reduced-motion`, per `ui-craft`, and keep the change of state when the motion is off
- Make every toast dismissible by a visible control and by `Escape`, and keep an undo toast up until it is dismissed or acted on
- Give delete its undo through the toast, restoring the row at its old position
- Theme off the `data-theme` attribute the board sets, as `SKILL.md` states for every frame, and store no theme

## Asking the pick again

A pick made from stills is provisional while a prototype is on offer or running, since use can reverse it. Put the picked arm on the prototype, hand it over, and ask again once the operator says they have used it.

- Ask through the structured question surface, naming the picked arm and offering to keep it, change it, or take an earlier arm of the same round
- Count the pick as settled on that answer, and start Step 6 of `SKILL.md` only then
- Let the pick from stills stand where the operator declined the prototype
- Say the pick was never used where nobody can try the prototype, such as an auto-run round, and never report it as confirmed

## Check

Script a click-through of every confirmed flow in each device frame before handing the prototype over, and hand over nothing that has not passed. While working, run less, per `## Checks while working` in `prototype/versions.md`.

Open each frame at the board's served address, as `## Holding a pick that scrolls sideways` in `widths.md` states, and check the address names the frame before trusting a read.

- Run every `canon browser` call from `.canon/tmp/<run>/` at the main worktree root, since its snapshots land in the folder it runs in
- Drive each flow with `canon browser -s=<run> click`, then assert its end state with `--raw eval`, such as the row count after a delete and again after its undo
- Read `canon browser -s=<run> console` after the last flow in each frame, and count any error as a failed check
- Run `canon browser -s=<run> reload` and assert the starting rows are back in every flow that holds state in memory, which proves the reset `## Data` requires
- Measure sideways scroll in each frame as `widths.md` states, the phone frame again at 320

### A flow that saves

A flow under `### Saving for real` is meant to survive the reload, so it takes its own reset check.

- Assert after the reload that it kept its records, then use its clear control, reload, and assert the starting rows are back
- List what it wrote, and fail the check on any write outside the place named on screen

### A shared bar

A top bar or button row that several features share can pass the scroll check while small edits crowd it, and no single edit looks like the one that broke it. After any edit to such a bar, look at the whole of it.

- Capture the bar in every device frame, with each switch turned on in turn, and look at each capture
- Judge the whole bar rather than the new control, for a row that broke in two, a control away from its group, or a control with no room around it
- Draw a round of its own once the bar outgrows a width, on what stays there and what moves into a menu, and never shrink it to fit

### Native controls

List every native `select` and picker `input` in each frame, such as a date, time, or color field. The browser draws its open state, so the prototype's styling stops at the closed field.

- Hold the handover until each listed control has a frame drawing its open state or a styled replacement
- Accept a native control the design keeps on purpose with its open-state frame, and never demand a replacement
- Say `no native pickers` when the list is empty, which passes the step

### The report

Report each flow, each frame, and pass or fail in the run's output. Fix a failed flow and run it alone until it passes, then run the whole check once more, since a fix to one flow can break another sharing its state.
