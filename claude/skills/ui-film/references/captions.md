---
title: Captions
description: The caption rules a session composing ui-film takes follows over app footage, being the spot each beat's caption takes, the scorer that picks it, the scrim, caption text, the key overlay a shortcut beat shows, and the approval every on-screen line gets before the first cut
---

# Captions

Read at Step 5 of `ui-film` beside `compose-craft.md`, by the session that composes the takes. HyperFrames owns captioning, so this file carries only what app footage changes about its advice and the approval the words take, and restates none of the rest.

## Placing a caption

HyperFrames' caption guide places a landscape caption 80 to 120 px from the bottom and keeps it off a speaker's face. App footage has no speaker. Each beat acts in its own region instead, a toolbar along the bottom edge on one beat and a header on the next, so any one spot held for the whole film covers some beat's action.

- Center every caption, at top center or bottom center alone, since a caption pushed toward a side reads as misplaced
- Pick the spot per beat, and keep every line of one beat in that spot, so the viewer looks for a caption again only at a beat change
- Back a caption over bright UI with the scrim HyperFrames' caption guide sizes to the text

### Scoring the two spots

The pick is measured rather than judged. Write the scorer as a script in the composition project, since the method is a few ffmpeg filters that a verb would only wrap.

1. List the screen regions where the app raises toasts, banners, or popovers, and count each as busy whatever a sampled frame shows, since a toast can rise between two samples.
2. Build the cut with captions off.
3. Take six frames spread across the window each beat's caption and key overlay show in, the count that caught a caption over UI changing under it.
4. Size each spot's box from the beat's caption text and key overlay chip together, and score it as the mean luma of ffmpeg `edgedetect` output inside the box, taking its busiest frame.
5. Take the lower-scoring spot for each beat, letting top center win a near tie, and write the spots to a file the build reads.
6. Rebuild with captions on, and snapshot each caption mid-window to look at it before the cut goes out.

## Caption text

Write caption text by the interface copy rules in `ui-craft`'s `copy.md`, so a caption ends with no period.

### A film with no voice

A film with music and no narration carries its whole story in its captions, so four more rules hold for it. A narrated film takes none of them and keeps HyperFrames' own caption advice.

- Caption every beat, since a beat with no words is a stretch where the story stops
- Write every caption in one narrator voice. Words a character says on screen, as in a message bubble, stay hers, and no caption restates them.
- Land on screen the one line the story wants a viewer to keep, usually over the end card, and on the last beat's caption in a film with none
- Say what the beat means in the story, never the feature on screen, as `Her answer in one click` over `Export menu`, since a list of features reads as a tour

The `hyperframes` skill's story guide calls that line the one thing to remember, where the skill is installed.

## Key overlays

A viewer sees a click land and cannot see a key press, so a beat about a shortcut shows the keys it presses. The take's `log.json` records each press as a `kind: 'key'` entry, holding `keys` as the plan wrote it, `t` in clip milliseconds, and `ms`. HyperFrames draws the overlay, and this section fixes only when and where.

- Give an overlay only to a beat whose action is the shortcut, never to typing into a field or to a press reached through a menu item or button the viewer sees
- Draw it as a key-cap chip in the beat's caption spot, and size that spot's box from the caption and the chip together, so the scorer keeps both off the action
- Show the chip as the press lands, at the entry's `t` less the scene's window start, divided by the scene's playback rate, so a sped-up scene shows it on the clock a viewer sees
- Hold the chip through the result the press brings, ending it when that result settles

### Spelling the keys

Spell the keys a viewer on the film's platform presses for the command, which differ from the entry's `keys` when the take was filmed on another platform. The two style guides below fix each platform's spelling.

- macOS: Apple's Human Interface Guidelines draw each modifier as its symbol and list several in the order Control, Option, Shift, Command, so the chip reads `⌃⇧K`
- Windows: the Microsoft Style Guide joins key names with a plus sign and no spaces, as `Ctrl+Shift+K`, writes `Esc` for Escape, and spells out a key such as Plus sign or Comma

## Approving the on-screen copy

Step 2 approves what each beat shows, and filming starts before anyone knows the words. A viewer reads the words first, so they take their own approval, as the beats do.

- Draft every caption, hook title, key overlay, and other on-screen line in one list, beat by beat, and show it to the operator in plain words before the first cut
- Build no cut until the operator approves the list, and read silence as no approval
- Send a changed line back to the operator before the next cut, whoever proposed the change, never into the build alone

### Counting coverage

An approval read line by line checks wording and misses a beat with no line at all. So the list for a film with no voice opens on its coverage, where the operator reads it first.

- Report the count as beats captioned of beats total, as `7 of 12 beats captioned`
- Take the total from the beats `take.json` lists plus each folder under `takes/` holding a `clip.mp4` it does not list, since a harness beat never reaches that file
- Name each uncaptioned beat under the count, so a beat left silent on purpose is a choice the operator sees
- Build no cut on a list with an uncaptioned beat the operator has not accepted. Approving a list that shows the count and names the beat accepts it.

## Sources

| Rule                          | Source                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Caption placement and scrim   | HyperFrames' `captions.md`, adjusted for footage with chrome along its bottom edge                                                                     |
| Centered spots, picked a beat | A launch film whose one spot covered some beats' action, and whose side spots read as misplaced on its cuts                                            |
| Six frames and busy toasts    | The same film's third cut, where a caption sat over the app's own toast until toast regions counted busy                                               |
| Approving the copy            | A launch film whose composing session rewrote the hook's captions unapproved, which the operator rejected                                              |
| Key overlays on shortcuts     | Frameboard's launch film, whose shortcut beats showed no keys                                                                                          |
| macOS key spelling            | [Apple's Human Interface Guidelines on keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards)                             |
| Windows key spelling          | [Microsoft Style Guide on keys](https://learn.microsoft.com/en-us/style-guide/a-z-word-list-term-collections/term-collections/keys-keyboard-shortcuts) |

### Sources for a film with no voice

The four caption rules and the count come from one film, a launch film with music and captions and no voice.

| Rule                     | Source                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Every beat, in one voice | Its approved list captioned 7 of 12 beats and mixed a character's words with a narrator's |
| The line a viewer keeps  | Its story page named one line to remember, and no cut showed it                           |
| Meaning over feature     | Its first cut, which the operator read as a list of features                              |
| The coverage count       | Its list passed an approval that checked wording alone, with 43 s left bare               |
