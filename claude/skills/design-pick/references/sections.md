---
title: Board sections
description: How every group on a Frameboard page gets a named section when it is drawn, covering the wrap, the names, the tones as rounds pass, the spacing from section boxes, and a Frameboard with no section verb
---

# Board sections

Read beside `drawing.md` before the first group of any page, whether the run has a judge or not. A group is what `drawing.md` calls one under Layout, such as an arm at every width. Its section names it on the board, so the operator reads which frames belong together and which round is the newest.

## Wrap each group when it is drawn

Run `frameboard section --help` once in the run. When it lists `add`, `rename`, and `tone`, wrap each group in the step that draws it, before the next group starts:

```bash
frameboard section add <page> --name <name> --around <frames...>
```

- Pass every frame of the group in `--around`, being each width, each stacked shot, and a rule round's case frames
- Wrap once the frames are written and any fit has run, since no verb moves or resizes a box once added
- Where a later frame lands outside its group's box, run `frameboard section delete`, which leaves the frames, and wrap the group again under the same name and tone
- Leave a round's caption frame and a page note out, since each belongs to its row and not to a group
- Pass a reference site's notes and films with its shots, and start the next site 400px past the last film, so no box reaches the site beside it

`canon design board <project>/<page>` lists the frames on a page that sit in no section, and a session runs it on each page it drew before the link goes out.

### Frames outside a pick or a drive

Any two or more related frames are a group too, such as concept notes on one topic or a before and after. Wrap them without waiting for the operator to ask. On a canon board this wins over Frameboard's own `draw` skill, which says never to write a section.

- Give a frame alone on its page no section when it belongs to no pick or drive
- Leave a section the operator drew or renamed as it is, its name, tone, and box included

## Names

A section's name is unique on its page, so it is built from the name the group's frames already share.

| Group                                      | `--name`               |
| ------------------------------------------ | ---------------------- |
| A pick round's arm                         | `arm-<id>`             |
| A drive's, a track's, or an item's option  | `<arm>`                |
| The section as shipped on a topic page     | `current`              |
| The whole page on a drive's `00-current`   | `current`              |
| The whole page on a drive's `00-next`      | `next`                 |
| A question's row on a standalone `00-next` | `<slug>`               |
| A decided finding on a drive's `00-picks`  | `<nn>-<section>-<arm>` |
| A site on the `references` page            | `<site>`               |
| Related frames outside a pick or a drive   | `<topic>`              |

Frameboard takes letters, digits, dots, dashes, and underscores, opening with a letter or digit, at most 64 characters, and refuses any other as `invalid-name`. Shorten a stem that would run past 64 once a `lean-` lead or a `-picked` ending joins it.

A `name-taken` refusal on a group an earlier pass wrapped means the section is there already, so leave it.

## Tones

The tone says where a round stands, and the newest round is the bright one. Set it with `frameboard section tone <page> <name> <tone>`.

| Moment                                     | Tone                                                               |
| ------------------------------------------ | ------------------------------------------------------------------ |
| A group is drawn                           | `current` on the shipped state, arm `0` included, none on the rest |
| A pick lands, the operator's or a judge's  | `picked` on the winner, in place of any tone it held               |
| The next round on the page is drawn        | `muted` on every section of the rounds before it                   |
| The operator goes back to an earlier round | `picked` on that arm, and `muted` on the round it left             |

A few cases bend those moments.

- Rename the section that won to end on `-picked` before muting it, since a section holds one tone and the mute drops the mark
- Never mute the shipped state, since each later round is still judged against it. Return it to the name `current` or `arm-0` and the `current` tone before the next round.
- Give a `00-picks` section the `picked` tone as it is drawn, since that page holds nothing undecided
- Leave a round held for a judge's batch review unmuted until the operator has answered it, since its pick is still open. Rename its winner and mute it on that answer when a later round sits below it.
- Name the earlier arm back to the operator before changing a tone or redrawing anything on a revert

A composite capture draws neither a section nor a tone, so only the live board shows them.

## Spacing from section boxes

A section reaches past its frames, by 238px above and 78px below for a device group on Frameboard 0.76.1. A round spaced from frames alone puts its own section inside the box above. Read the page's `sections` from `frameboard list --json`, each carrying a `box` and the `frames` it wraps.

The steps say round, and they hold for any groups stacked on a page, such as the kinds on a reference page.

- Take the lowest edge of the round before as the lowest of its section box bottoms and its frame bottoms, so an unwrapped group still counts
- Take the top padding as the lowest `y` among a section's wrapped frames minus its box `y`, and the largest one on the page where they differ
- Reserve 240px as the top padding on a page holding no section yet
- Start the next round's frames at that lowest edge plus 80px plus the top padding, so its own section top lands 80px below the box above

Read the box again after wrapping a round, and move on only when no box overlaps another.

## Without the verb

A Frameboard whose `section --help` refuses, or lists no `add`, `rename`, and `tone`, runs every round unwrapped, since an unknown subcommand can print the top-level help and exit zero.

- Add no section and draw no banner frame, since a drawn banner is a frame the record keeps
- Space each round 80px below the lowest frame above it, where the padding reads zero
- Say once, in the first round's turn, that the installed Frameboard has no `section` verb, so the board names no group and mutes no round until Frameboard is updated

A section that fails to add for another reason leaves that group unwrapped, named in the same turn.
