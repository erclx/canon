---
title: Prototype home
description: The one project a product's prototype lives in, covering its name, how a session finds it, the copy that moves an older one there, working beside another session, when to offer a split, and how it stays useful after the app ships
---

# Prototype home

Read before drawing a new prototype, and before the first change to one that exists. A prototype left wherever it was first drawn gets missed by the next session, which then draws a second one.

## Contents

- [One project per surface](#one-project-per-surface)
- [Find it first](#find-it-first)
- [Move an older one](#move-an-older-one)
- [Two sessions on one prototype](#two-sessions-on-one-prototype)
- [Offer a split](#offer-a-split)
- [After the app ships](#after-the-app-ships)

## One project per surface

Each surface of a product has one project in the `Prototypes` home folder, filed as `## Home folders` in `../board.md` states. The whole surface is on its `prototype` page, and each part worked on alone has a page beside it, per `sections.md`.

| Surface                | Project             |
| ---------------------- | ------------------- |
| The product's app      | `<product>`         |
| Its landing page       | `<product>-landing` |
| Any other surface      | `<product>-<name>`  |
| One area after a split | `<product>-<area>`  |

Two products in one repository have a project each. Where another project already holds the name, add `-prototype` to it and say so.

## Find it first

Read `frameboard list --root <board> --json` with no `--project`, and take the first of these that fits the surface.

1. A project whose `group` is `Prototypes` is the home, so pick up its last version per `versions.md`.
2. An older prototype sits in another project, on a page named `prototype` or on any page of clickable `prototype-<px>` frames. Read it where it is, and move it once it needs a change.
3. With neither, the surface has no prototype, so a new one starts in a project named from the table above.

- Match on what the page shows, never on a word two names share
- Read each older project's last line in `versions.md`, since a moved prototype names its new home there
- With two older prototypes of one surface, take the one with the newest version, and name the other to the operator

## Move an older one

A move is a copy. Plans and records cite the old frames, so the old project stays where it is and every link to it still opens. Move a prototype the first time a session needs to change it, and never ahead of that.

1. Run `frameboard project add <new>` and file it under `Prototypes`. Add its main page and each part page, then delete the empty page the first command left.
2. Copy each prototype's whole folder to `<new>/assets/<page>/`, with `source/`, `versions.md`, and any `scenarios.js`.
3. Copy the files its pages load from the old `assets/`, such as pictures and fonts, to the same place under the new one. Copy `prototype-shared.css` too when it exists.
4. Add each page's `prototype-<px>` frames as `## Place` in `../prototype.md` states, at the widths the old page has.
5. Run `canon prototype build <new>/assets/<page>`, which puts the newest version on the frames and raises no number.
6. Run `frameboard check --project <new>`, and copy each file a `missing-file` finding names.
7. Leave the two notes below, then make the change on the new one.

A page keeps its own name unless the main one is called something else. That one becomes `prototype`, its folder with it.

### One with no saved versions

The build refuses with `no-version` when the command never published the prototype. Publish it once unchanged, as `--what "Copied from <old project>/<page>" --look same`.

- One with no version at all starts at version 1, from the page as it is now. Where the page exists only as a frame, copy that frame's file to `page.html` first.
- One with versions numbered by hand takes the next number. Its older pages still open from the folder, and the bar lists only what the command published.
- Drop the old scripts that built or published it by hand, since the command replaces them

### The two notes

Each copy says where the other is, so nobody carries on in the old one or loses an earlier pick.

- End the old `versions.md` with a line naming the new project and page, and make the file when there is none
- Say under the heading of the new `versions.md` which project it came from, since a `Look:` on an earlier line names a frame there
- Name both places to the operator in the handover

Leave the rounds and the picked still frames in the old project. The comparison in `drift.md` reads them there.

## Two sessions on one prototype

A shared home means two sessions can edit one `page.html`, and the later save drops the other's work.

- Run `frameboard editing --project <project>` before the first edit, which lists live claims, then claim the page's `prototype-<px>` frames with `frameboard editing <refs>`
- Claim again right before each save of `page.html`, and every few minutes while working, since a claim lapses at its `expiresAt`, five minutes on
- Where another session holds a claim, wait or work on a part page, and never edit under it
- Release the claim with `--release` after the publish

## Offer a split

A project past about 20 pages is slow to find anything in. Offer once to split it by area, such as settings or billing, and leave it whole when the operator declines.

- Give the area a project of its own in `Prototypes`, and copy its pages there as a move does
- Never count scenarios toward a split, since the bar groups them by part however many there are
- Count only the pages still worked on, since a page that moved out stays behind as a copy
- Keep the whole surface on the first project's `prototype` page
- Give each project its own `prototype-shared.css`, and make a change to a shared part in each

## After the app ships

The prototype stays useful after the app ships, since trying a new feature on it costs less than building it. It falls behind the app wherever nobody is working, and that is accepted.

1. Name the parts the new feature touches.
2. Compare each with the running app, and bring it up to date first. Publish that as its own version, with `--look same` and a `--what` naming the app, since that look was already picked.
3. Try the feature on it, drawing any new look as options per `versions.md`.
4. Say in the handover which parts were not checked against the app, so nobody reads them as what ships.

Never bring the whole prototype up to date for one feature, and never read an unchecked part of it as evidence of how the app works.
