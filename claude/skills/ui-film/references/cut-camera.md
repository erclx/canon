---
title: Cut camera
description: Camera rules a session composing ui-film takes follows around a cut, being one added move per scene, a still page on a beat with no hand, the settle before a dissolve, where a cut replaces a dissolve, and the reversal count a review measures
---

# Cut camera

Read at Step 5 of `ui-film` beside `compose-craft.md`, by the session that composes the takes. HyperFrames owns transitions and the review of a cut, so this file carries only what canon's camera changes about either and restates none of the rest.

Each rule states the principle. Where a number appears, it is the case measured on one app's film, not a law for the next app.

## Contents

- [Moves in a scene](#moves-in-a-scene)
- [Transitions](#transitions)
- [The reversal count](#the-reversal-count)
- [Sources](#sources)

## Moves in a scene

A zoom that goes in and comes straight back out reads as a pump. One film's zoom read 1, then 1.36, then 1.04 inside about a second, where a push added onto an agent's result met the settle ahead of a dissolve.

- Add one camera move to a scene at most, on top of what the take's track already holds, so an added push and a settle never share a scene
- Hold the whole page still through a beat whose log sets `hand: false`. Its track already holds such a beat at scale 1, so a move there is one the composition added.
- Keep an added push for a hand beat whose action is too small to read wide, and never stack one on a settle

## Transitions

HyperFrames owns transitions in general. App footage changes one thing, since only canon's camera zooms the footage under a dissolve.

- Settle a zoomed scene back to the whole page before a dissolve into another shot of the same app, so the dissolve blends two matching wide shots rather than ghosting one app at two scales
- Ease the camera wrapper out over the scene's last stretch rather than cutting its scale, as Frameboard's film did over about 0.8 s ahead of a 0.45 s dissolve
- Never settle out right after a push in, or anywhere in a scene the composition pushed. Where a scene ends zoomed on an added push, cut to the next shot and leave the dissolve out.

### Cut or dissolve

A dissolve shows both shots at once for its whole length, so it reads clean only where their framings match. One film dissolved a small board view into a scene opening on one frame that filled the window, which the settle alone did not guard.

- Dissolve only where the next shot continues the same framing, such as the same board while an agent works, or where the change reads as time passing
- Cut wherever the place or the framing changes, such as board to terminal, board to phone, or into an end card

## The reversal count

Frame strips around each action passed both pumps on one film, and the operator caught them in preview. A count of direction changes finds a pump without a look. No `canon` verb takes it, since the composed zoom lives in the HyperFrames project and not in a take's track, so measure it by hand before showing a cut.

1. Read each scene's camera scale and view center off the values the composition gives its camera wrapper, at an even step well under a second, since one pump ran its whole course in about one.
2. Read on through each transition into the next scene's first second. One pump finished there, reading 1, 1.6, 1.0, then 1.35 as the next scene's own track zoomed back in.
3. Count a reversal wherever the scale turns from rising to falling or back, and wherever the view center turns around on either axis.
4. Flag a reversal that follows the move before it with no hold between them, and any scene holding both an added push and a settle, however long the hold.
5. Flag any move at all on a beat whose log sets `hand: false`.
6. Fix each flagged scene by the rules above, then count again, and give the operator the count per scene beside the cut.

A track's own zoom onto a control and back out is one reversal with the action held between its two halves, so it passes. The count runs beside the frame strips `compose-craft.md` names under its review section and replaces neither.

## Sources

Each rule carries the case it came from.

| Rule                      | Source                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| Settling wide             | Frameboard's launch film, whose dissolves ghosted two boards at different scales until each settled |
| One added move per scene  | A later launch film, whose push onto an agent's result met the settle and pumped twice              |
| A still page with no hand | The same film's two agent beats, and the track, which holds a `hand: false` beat at scale 1         |
| Cut or dissolve           | The same film, where a dissolve blended a small board view into a frame filling the window          |
| The reversal count        | The same film, whose strips passed both pumps and whose measured zoom found both at once            |
