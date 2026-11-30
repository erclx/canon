---
title: Systems
description: The scales and relationships set once for a project rather than judged per draft, being space, type and palette
---

# Systems

Read this when establishing or revising the scales a surface draws from. Every other reference here is read against a draft. This one is read before there is a draft, which is why it sits apart from them.

Nothing below states a value. A value belongs to the project's own design document, and these are the relationships that decide whether the values work.

## Space

An unguided model reaches for whatever number looks right at each point, which produces a surface with thirty spacing values and no rhythm.

- **Every gap comes from one scale.** Count the distinct spacing values on a finished surface. More than about eight means there is no scale, only arithmetic.
- **The steps grow, they do not add.** A scale stepping 4, 8, 12, 16, 24, 32, 48, 64 gives usable distinctions at both ends. One stepping 10, 20, 30, 40 reads alike at large sizes and fails at small.
- **Space between groups exceeds space within them.** The one spacing rule carrying meaning, since proximity tells a reader which things belong together.
- **One gap everywhere** tells the reader nothing, and it is the most common spacing failure in generated output.
- **Section rhythm is two or three tiers, not a value per section.** Pick the tiers, then assign each section to one.
- **Space responds to viewport, type mostly does not.** A layout that scales every value together arrives at a phone reading like a shrunken desktop.

## Type

- **One scale, with fewer steps than feels sufficient.** Five to seven covers a surface. A scale with twelve steps has several nobody can tell apart.
- **Adjacent steps are visibly different.** Two steps two pixels apart read as a mistake rather than as a level. If two steps are hard to distinguish side by side, one of them is not a step.
- **Body size anchors the scale and everything derives from it.** Picking a display size first and working down produces body text sized by whatever was left.
- **Line height moves opposite to size.** Large type wants it tighter, small type wants it looser, so one value across the scale is wrong at both ends.
- **The scale carries weights beside sizes.** A scale of sizes alone forces every hierarchy decision to be a size decision, which is the failure `craft.md` names.

## Palette

The layer a model is worst at, and the layer where rules are hardest to make falsifiable. Everything below is a relationship, since a rule naming a value is a value ban and values belong to the project.

- **An accent is defined by rarity, not by hue.** A color on a third of the surface is a ground, whatever it was chosen as. An accent seen more than a handful of times per screen is none.
- **Neutrals are one family at one temperature.** Warm grays beside cool grays read as a mistake rather than as a decision, and it is a mistake a model makes by pulling neutrals from different sources.
- **Adjacent surfaces separate by a little, content separates from ground by a lot.** Generated output routinely inverts this: cards that shout against the page, and text that does not.
- **A semantic color is not the accent.** Error, success and warning carry meaning. Borrowing the accent for one makes the accent mean something, and it stops being available for anything else.
- **Dark mode is re-derived, not inverted.** The relationships above carry across and the values are settled again. A palette flipped by algorithm gets the relationships wrong in both directions.
- **Saturation has a budget across the surface, not per color.** Several colors each reasonable alone produce a surface that reads loud, so the rule is about the total rather than any one value.

## Shared parts

An app's screens share parts, and a part drawn inside each screen comes out different on every one of them.

- **Shared parts settle before any screen.** Draw the page header, empty state, toast, navigation, and error state once as one system, then build every screen from them.

## Considered and declined

The items considered for this reference and declined sit in `adopted.md` beside this file, recorded so they are not argued again.
