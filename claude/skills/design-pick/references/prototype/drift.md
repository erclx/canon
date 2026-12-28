---
title: Prototype drift
description: The scan run before every prototype handover, listing each static frame whose copy or controls the prototype no longer renders, what a clean scan proves, and each caption read as a claim about behavior
---

# Prototype drift

Read before every handover of a prototype, once the static frames of its pick exist beside it.

## The scan

The prototype is the reference for behavior and copy from the moment it exists, so every later change lands on it first. A static frame left behind then shows a flow nobody builds, and a session planning against the frames inherits it.

Before every handover, the first and each one after an edit, list each static frame of the picked design that carries copy or a control label the prototype no longer renders.

1. Collect the visible text of every screen in the prototype at each width the round drew, walking each confirmed flow.
2. Collect the visible text of each static frame of the pick from its HTML file on the board.
3. Compare each frame with the prototype at that frame's own width, never across all widths at once, since a line hidden at the phone width alone would pass.
4. In a state frame, per `../content-states.md`, skip the copy that belongs to a state the prototype never shows, such as an empty or a failed screen, and compare the rest.
5. Report each remaining string a static frame carries and the prototype does not, grouped by frame, such as a removed button or a renamed screen.

The close keeps the picked page, so its static frames stay readable at every later handover. Report each frame no board page holds any more as unread by name, never as clean.

Draw a new frame beside each listed one before handover, matching the prototype, or name the listed one to the operator as stale. Never rewrite a picked frame, since a plan may cite it. At the close, lock the new frame and hand its ref on in place of the stale one's, so a plan never cites the stale frame.

## What a clean scan proves

A list that comes back empty with no frame unread says only that no text drifted. The scan cannot see a moved control or a changed layout, so a clean scan is a floor and never proof the frames agree.

## The caption as a claim

The operator approves a picture and a sentence, so a caption the prototype breaks goes unseen until someone uses it. Read the caption of each picked frame, and of the round it was picked in, as a claim about behavior.

- Test each claim by doing it on the prototype at every width the round drew, such as whether recording starts only once the caption says it does
- Fix the prototype where it breaks a claim, before handover, unless the operator asked for that change after the pick
- Treat the caption as stale where they did, and list its frame with the drifted ones above. Never undo the change to match it.
- Ask the operator about any behavior kept from older code that a caption contradicts, giving both versions, and never keep it silently
- Skip a caption that states no behavior, such as one naming a color, since it has nothing to test
