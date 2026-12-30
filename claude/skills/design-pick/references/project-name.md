---
title: Project name
description: How a design-pick or design-gather run names the Frameboard project its pages go in, from the five homes a pick has, the check for a prototype of its surface, the match on a groundwork that drew it, and the rule for reusing a project
---

# Project name

Read before the first `frameboard` verb a `design-pick` run sends. A round draws on `.canon/board/` at the main worktree root, and where its project comes from depends on what started it.

| The pick started from                         | Project                                                  |
| --------------------------------------------- | -------------------------------------------------------- |
| A drive finding or an intake item             | The drive's or the pass's project, per `from-finding.md` |
| A question in a live groundwork track         | The project the track's README names, `groundwork-<nn>`  |
| An ask on a surface that has a prototype      | That prototype's project, filed under `Prototypes`       |
| An ask on a surface a groundwork already drew | That track's project, the track open or closed           |
| Any other ask                                 | `pick-<nn>-<topic>`, filed under `Picks`                 |

Take the first row that fits. A project the ask names comes ahead of the last three rows, since a round asked to sit beside another is the operator's to place.

A pick in any row but the last never takes a `pick-<nn>` project, so its frames sit beside the finding, the question, the prototype, or the drawing they answer.

## A surface that has a prototype

Look for a prototype before a groundwork or a new pick, as `## Find it first` in `prototype/home.md` states. A new look then starts from the last version rather than from a second drawing.

- Draw the options below the prototype, per `prototype/sections.md`, moving an older prototype home first
- Draw no `00-next`, since the prototype shows what won
- Keep the options of a drive finding, an intake item, or a live track's question in that run's own project, and publish only the picked one to the prototype

## A surface a groundwork already drew

With no prototype found, look for a match before naming a `pick-<nn>` project, since a second project on one surface scatters its drawings.

1. List the projects whose `group` is `Groundwork` in `frameboard list --root <board> --json`.
2. For each likely one, read the README under `.canon/groundwork/` at the main root that names it. A project no README names is no match, since it has no track to write back to.
3. Match on the surface the track drew, never on a word the two share. With two matches, take the newest track.

### Joining the track's board

The match is a judgment, so the operator has to be able to see it and correct it.

- Draw the question on a page of its own, `<nn>-<topic>` or `q<n>-<topic>`, whichever form the project's pages take, at the next free number
- Use the page a live track already keeps for the same question, and add rows to it rather than a second page
- Name the track and why its surface matched in the turn that hands the page over
- Draw no `00-next`, and write the pick back per `## A pick on a track's surface` in `from-finding.md`

## A standalone pick

- `<topic>` is the kebab-case slug of the surface or concept the ask names, such as `landing` or `empty-inbox`
- `<nn>` is the highest `pick-<nn>` on the board plus one, two digits, read off `frameboard list`, and `01` when it lists none
- Reuse a `pick-<nn>-<topic>` project with the same topic, and add this pick's pages to it, since a second pick on one topic belongs beside its first

## A project an earlier round named

An older round named its project for the surface alone, such as `landing` or `picks`. `frameboard frame move <frame> --to <project>/<page>` can carry a frame to another project, but a finished round's refs are handed out, so leave that project where it is.

- Finish a round still open there in that project
- Name a new pick's project from the table above, unless the ask names the older one
- Move a frame only to correct a round drawn in the wrong project, and hand over its new ref

A standalone `design-gather` run names its project by the same rule, from the surface the operator's ask names, and asks when the ask names none.
