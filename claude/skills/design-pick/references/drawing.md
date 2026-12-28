---
title: Board drawing
description: The one convention app-drive and design-pick draw on a Frameboard board by, covering widths, pages and their order, frame layout, names, heights, how a pick is asked, and when a live prototype stands in for the board
---

# Board drawing

Read before the first frame a `design-pick` round or an `app-drive` drive adds. Both skills draw on one board, so the operator reads every page the same way and never restates a rule mid-pick. `board.md` beside this file carries how the board is reached and started, and `page-note.md` a page note, updated with its pick.

## Widths

Draw every frame at the widths `widths.md` beside this file resolves, one per device class the surface supports, from the record's `Draw widths:` line or 390, 768, and 1280. A now frame, an arm, and a page set all take the same widths, and only the operator's word drops one.

- Measure every pick for sideways scroll at 320 as `widths.md` states, unless the surface leaves phone out, and draw no 320 frame
- Say in the run's output which widths the frames take and which source gave them

## Pages

A page is what the operator opens, so its name and its place in the order say what it holds. States or rules follow `reference-pages.md`.

| Run               | Pages                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| A standalone pick | `00-next` once a pick settles, then `<slug>` per question, and `<slug>-2` past the height limit                  |
| A drive           | `00-current`, `00-picks`, one `<nn>-<section>` page per topic and its `-2` past the height limit, then `00-next` |
| A track's pick    | The question's `q<n>-<topic>` page, and `q<n>-<topic>-2` past the height limit                                   |

Every round of a question is a row on its one page, and every page stays on the board after the run closes, so a losing round is still there to reopen. A pick on a drive finding joins that drive's topic page, and one on an intake item joins the item's `<cluster nn>-<item n>-<topic>` page, as `from-finding.md` beside this file states.

A drive numbers and orders its pages by the findings they serve.

- `<nn>` in a drive's page name is the number of the first finding the page serves, such as `01-craft`
- A second finding on a section adds a row to its page rather than a page of its own
- Run `frameboard page move <page> --index <n>` after each `page add`, so `00-current`, `00-picks`, and `00-next` lead and the topic pages follow by number

`00-current` and `00-picks` belong to a drive's project alone, since a standalone pick has no shipped page to hold and its `00-next` already shows each winner.

### Which page is current

A question on more than one page is current on its highest suffix, so say which page that is in the turn that hands the link over.

- Draw the next round of a question on that page, below its last row
- Leave a `-2` page an earlier release drew for one round as it stands, never renamed or merged, and read its arms as earlier rounds

### The empty page a project starts with

`frameboard project add` makes a project holding one empty page, and it lists first. A project that opens on an empty page reads to the operator as a drive drawing somewhere else.

- Delete that page once the run's first page holds a frame, while it still holds none
- Never delete a page holding a frame, whatever its name

## A drive's whole page

A drive draws its shipped surface whole on `00-current` and the page with every pick applied on `00-next`, one fitted frame per section at each width.

It keeps `00-picks` beside them for what was picked alone, and a later `design-pick` round on one of its findings updates that page too. `${CLAUDE_SKILL_DIR}/../app-drive/references/drive-board.md` states all three.

## A standalone pick's next page

A standalone pick draws `00-next` once its pick settles, so the operator opens one page and sees what won. The page gains a row per question and is never redrawn whole.

- Copy the winning arm's frames there at each width, named `<slug>-next-<px>` after the question's slug, with no arm label drawn inside
- Give each frame no device and fit it, as a drive's whole page does
- Put a question picked again in its old row, replacing the frames there
- Run `frameboard page move 00-next --index 0` after adding the page, so it leads the project

## Layout

Down is page order and across is what is compared. Each design on a page is one group, being a pick round's arm, a drive's current set or option, or a reference site, and the groups sit side by side, left to right. Wrap each in its named section as it is drawn, as `sections.md` beside this file states.

Place every frame with `--width <px>`, `--x`, `--y`, and `--device on` on its add, the width being its column's and the device being the phone, tablet, or laptop that width names. A frame added without them hugs its content and lands past the rest. Add `--scroll` beside `--device on`, and skip both without a device, per `## Heights`.

### Inside a group

A group runs its widths as columns and its sections as rows, so one row reads as one section at every width. A surface that holds content, such as a list, a dialog, or a form, also draws its states, per `content-states.md` beside this file.

- Put desktop at the group's x, tablet one desktop to tablet gap past the desktop's right edge, and phone 80px past the tablet's, so at the fallback widths at the group's x plus 0, 1440, and 2288
- Stack the sections down in page order, one row per section, each row starting 80px below the lowest bottom edge in the row above
- Put a shot in its own section's row whatever its width, so a section split into more phone shots than desktop ones holds the extra shots in that row
- Stack a row's extra shots at one width 80px apart, so the row ends at the bottom of its last stacked shot
- Start the next group 400px past the right edge of the group's last column

The desktop to tablet gap is the laptop body's reach, `20 + round((width + 40) * 0.06)` past the desktop frame, plus 44px for the tablet body, and never under 160px. That is 143px at 1280, which the floor raises to 160, and 182px at 1920. The phone gap stays 80px, since tablet to phone needs 64px.

A drive's page set on `00-current` or `00-next` is one group at x 0. A standalone pick's `00-next` holds one group per question, each at x 0 below the last.

### A row that outgrows the page

A composite capture accepts 16,384px on both axes, so a row of groups wraps before it can pass that across, and a page continues before it can pass it down.

- Wrap the row once the next group's right edge would pass 16,000px, measured from the page's draw widths, so a project drawing wider than the fallbacks wraps sooner than a fixed count would
- Start the wrapped row 400px below the lowest bottom edge of the row above, at the x the row above started, so on a topic page at the first arm's x and not the current set's, in the round's arm order
- Continue a lone round that wraps past 16,000px tall on `<page>-2` at a row boundary, per `### A drive's topic page`
- Stop at 16,000px rather than 16,384px, since a device body draws past its frame and the margin absorbs it without a per-device sum

### A pick round

A round draws each arm as one group, in arm order from the left, so the operator reads across for the comparison and down for the page.

- Start every arm's group at the same y, so a section reads across all the arms on one line
- Put a later round in a row of its own below the last, at the x the first round starts from, spaced per `## Spacing from section boxes` in `sections.md`
- Count arm ids on from the last round's highest, so a second round after arms `0` to `4` opens at `5`, and draw arm `0` once per page
- Start the next round on `<page>-2` when it would push the page past 16,000px tall, opening it on arm `0` again so its capture stands alone

A composite shoots every visible frame, so on any page holding earlier rounds hide them before the capture and bring them back after it.

- Run `frameboard frame hide <page>/<frame>` on each frame of the earlier rounds, and leave the shipped state visible
- Run the same command with `--off` on each once the capture lands, and before the link goes out

### A drive's topic page

A topic page opens with the section as shipped and puts each round of options to its right. An intake item's page takes the same layout, whether the pass or a later pick draws on it.

- Put the section's current set as the first group, 400px past the caption's right edge
- Put each arm of a round in a group of its own to the right of the current set, in arm order
- Start each later round at the first round's first arm x, its section top 80px below the lowest section box of the round before, per `## Spacing from section boxes` in `sections.md`
- Keep the current group where it is while the rounds stack down beside it
- Start the next round on `<page>-2` when it would push the page past 16,000px tall, opening that page on its caption and the current set, so its capture stands alone

Every round's row opens on a caption, so the operator reads what the round asks before looking at a frame.

- Put the caption frame at x 0 on the round's row, 640px wide with no device and fitted
- State in it the topic, how it is today, what the fix changes for the persona, and the question the round asks
- Count the caption and the current set in the row's width for the wrap above, since the row is measured from x 0 and not from its first arm

## Names

A frame's name carries its width in pixels, so a reader finds the phone frame by name on the board and in a capture alike.

| Frame                   | Name                   |
| ----------------------- | ---------------------- |
| A pick round's arm      | `arm-<id>-<px>`        |
| A case or a state frame | `arm-<id>-<case>-<px>` |
| A pick's winner         | `<slug>-next-<px>`     |

### Drive and intake names

A drive and an intake pass name theirs after the page section or item each serves.

| Frame                     | Name                     |
| ------------------------- | ------------------------ |
| A drive's shipped section | `<section>-current-<px>` |
| A drive's section, picked | `<section>-next-<px>`    |
| A drive's option          | `<section>-<arm>-<px>`   |
| A drive's settled pick    | `<nn>-<state>-<px>`      |
| A drive's round caption   | `<section>-caption-<nn>` |
| An intake item's option   | `<topic>-<arm>-<px>`     |
| An intake item's caption  | `<topic>-caption-<nn>`   |

The parts of a drive's names come from the drive itself.

- `<section>` is the kebab name of the page section, the same one the drive's `evidence/<section>/` and `evidence/mocks/<section>/` take
- `<arm>` is a short kebab name for what the option does, such as `pill-row`, unique on its page across every round, and never `caption`, which a caption frame takes
- `<nn>` on a settled pick is its finding's number, and `<state>` is the state the frame shows, such as `default`, `open`, or `empty`
- `<nn>` on a caption is the number of the finding or item its round asks, with `-<k>` added from the second round on one finding, so every caption on a page keeps a name of its own
- Write the label drawn inside a frame from the frame's name when the frame is written, and rewrite it in the same step as any `frame rename`, since the label is content the rename leaves alone

`design-pick` reads its selection on the `arm-<id>` lead, `arm-<id>-<px>` and a case or state frame alike, so a pick round keeps that form on every page but a joined one, where it takes the option's name above.

## Heights

A frame's height follows whether the board draws a device around it.

- A frame drawn in a device holds that device's screen height and scrolls, taking `--scroll` on its add. Never fit it, since a fit stretches the device body to the content's full length.
- A frame with no device, such as a component, a drive's whole page, or a look round's per `look-rounds.md`, is fitted with `frameboard frame fit <frame>` after it is written
- Where a scroll-driven or pinned section defeats the fit, measure its `scrollHeight` at that width and set it with `frameboard frame resize`
- Look at the capture for a frame cut at the bottom before handing anything over, since a cut frame reads as a broken design

A composite capture draws a scrolling frame at its first screen. An arm whose difference sits below the fold reads identical in the stills, so capture it at a scrolled position or judge it on the live board.

## Asking

Ask one finding or one round per question, never several picks batched into one prompt. A question naming frames on three pages sends the operator hunting. A run with a judge sends each round to it first and closes on one batch review of the picks it held, as `judge.md` beside this file states.

1. Run `frameboard show <page>/<frame>...` on the frames under decision, every width and case frame of each, so the open board marks them.
2. Put the page address `show` returned, and on a first handover the edit link per `board.md`, in the turn's text and again in the question, with the frames it marks.
3. Name in each option the frame it stands for, such as `craft-pill-row-1280`.

`show` returns the page's address, and no Frameboard verb returns one opening on the marked frames alone. Name the page and the frames until Frameboard ships that address, then put it in the question instead.

## The live prototype

A board frame is one section fitted to its content, so it cannot show how an element behaves across the page. Decide a finding about behavior across sections on a served prototype of the whole page instead.

Behavior across sections covers scroll, a sticky or pinned element, a fixed header, and a theme switch. Composition stays on the board. A picked surface takes the prototype in `prototype.md`, above its options on one page per `prototype/sections.md`, and a drive serves its own copy, per `${CLAUDE_SKILL_DIR}/../app-drive/references/drive-board.md`.
