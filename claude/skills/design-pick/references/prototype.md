---
title: Clickable prototype
description: The one prototype an app surface gets after its first layout pick, covering when it is offered, where it lives, the confirmed flows, its data and what it may save, how it behaves, the pick asked again after use, the scripted check, and the drift scan against the static frames
---

# Clickable prototype

Read before offering a prototype off a picked app or product surface, and again before building it. An operator understands an app design fastest by using it, and a prototype built by hand grows by request, while the static frames go on showing flows the prototype has dropped.

The prototype answers behavior and copy, and the static frames answer the states it cannot show, such as an error page or an empty account. Once both exist, a change request lands on the prototype first, and the frames it contradicts are listed before handover, per `## Drift` below.

## Contents

- [The offer](#the-offer)
- [Place](#place)
- [Scope](#scope)
- [Data](#data)
- [Behavior](#behavior)
- [Asking the pick again](#asking-the-pick-again)
- [Check](#check)
- [Drift](#drift)

## The offer

A still shows none of what goes wrong while a person types, speaks, or drags. Offer the prototype as soon as the first layout pick lands, so the later rounds draw on what using it shows.

- Offer it on an app or product surface a person types, speaks, drags, or uses shortcuts on, and never count its screens
- Offer none for a logo, a palette, or a static section, since using one shows nothing its frame does not
- Ask once per surface. A declined offer stays declined through every later round, so note it in the run's output and any handoff note, and reopen it only when the operator asks.
- Say in the offer that a later round can still change the layout, so some of the build may be redone

### What the board still settles

An early prototype invites settling composition on it by accident. Anything the operator chooses between is still drawn as arms on the board and picked there, and the prototype settles behavior.

- Take a behavior fix, such as a shortcut clash or a lost undo, straight to the prototype with no round of its own
- Move the prototype to each later pick before handing it over again, so it never runs a layout the operator has left

## Place

The prototype is one board page named `prototype` in the run's project, recorded on the run's list. A `name-taken` refusal takes the next free suffix, as Step 2 of `SKILL.md` states for a round page.

- Write one responsive HTML document, never one per width, so a fix lands once and every class shows it
- Add one frame per device class as `frameboard frame add <page>/prototype-<px> --width <px> --device on --scroll`, at the widths `widths.md` resolves, laid out as `drawing.md` lays a group
- Write the same document to each frame's `path`. Never use a `--widths` linked width, which draws no device body.
- Inline every style, script, and asset, as the default path in `SKILL.md` states for any frame

A frame holds its device's screen height under the one rule in `drawing.md` beside this file, so the prototype scrolls inside its frame the way the app scrolls inside a screen. Fit nothing.

## Scope

Confirm the flow list with the operator before writing the document, through the structured question surface as one multi-select. A prototype with no agreed list grows one request at a time and gets rebuilt each time.

- Default to five flows: navigation between the main screens, create, edit, delete with undo, and the surface's primary feature
- Drop each default the surface has no place for, such as navigation on one screen, and add the behavior that earned the offer, such as dragging. Mark each flow that saves for real.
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

Script a click-through of every confirmed flow in each device frame before handing the prototype over, and hand over nothing that has not passed. Open each frame at the board's served address, as `## Holding a pick that scrolls sideways` in `widths.md` states, and check the address names the frame before trusting a read.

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

Report each flow, each frame, and pass or fail in the run's output. A failed flow is fixed and the whole check runs again, since a fix to one flow can break another sharing its state.

## Drift

The prototype is the reference for behavior and copy from the moment it exists, so every later change lands on it first. A static frame left behind then shows a flow nobody builds, and a session planning against the frames inherits it.

Before every handover, the first and each one after an edit, list each static frame of the picked design that carries copy or a control label the prototype no longer renders.

1. Collect the visible text of every screen in the prototype at each width the round drew, walking each confirmed flow.
2. Collect the visible text of each static frame of the pick from its HTML file on the board.
3. Compare each frame with the prototype at that frame's own width, never across all widths at once, since a line hidden at the phone width alone would pass.
4. In a state frame, per `content-states.md` beside this file, skip the copy that belongs to a state the prototype never shows, such as an empty or a failed screen, and compare the rest.
5. Report each remaining string a static frame carries and the prototype does not, grouped by frame, such as a removed button or a renamed screen.

The close keeps the picked page, so its static frames stay readable at every later handover. A `canon/design/` folder holds images, which a text scan cannot read. Report each frame no board page holds any more as unread by name, never as clean.

Draw a new frame beside each listed one before handover, matching the prototype, or name the listed one to the operator as stale. Never rewrite a picked frame, since a plan may cite it. At the close, lock the new frame and hand its ref on in place of the stale one's, so a plan never cites the stale frame.

### What a clean scan proves

A list that comes back empty with no frame unread says only that no text drifted. The scan cannot see a moved control or a changed layout, so a clean scan is a floor and never proof the frames agree.

### The caption as a claim

The operator approves a picture and a sentence, so a caption the prototype breaks goes unseen until someone uses it. Read the caption of each picked frame, and of the round it was picked in, as a claim about behavior.

- Test each claim by doing it on the prototype at every width the round drew, such as whether recording starts only once the caption says it does
- Fix the prototype where it breaks a claim, before handover, unless the operator asked for that change after the pick
- Treat the caption as stale where they did, and list its frame with the drifted ones above. Never undo the change to match it.
- Ask the operator about any behavior kept from older code that a caption contradicts, giving both versions, and never keep it silently
- Skip a caption that states no behavior, such as one naming a color, since it has nothing to test
