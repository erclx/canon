---
title: Design authoring
description: How a project drafts the design a UI plan cites, from a pick round on a Frameboard board at each device width to a graphical tool that owns the design
category: Workflow
---

# Design authoring

Most projects author design in the [visual design workflow](visual-design-workflow.md) loop and need nothing more. Start with `canon:design-pick`, which drafts candidates as frames on a [Frameboard](https://www.npmjs.com/package/frameboard) board and takes your pick, then record the pick with `canon:design-record`. `canon:design-identity` drafts a logo mark and social card the same way.

## What a round draws

A round draws every arm at a phone, a tablet, and a desktop width, read from the `Draw widths:` line in the `## Layout` section of `canon/DESIGN.md` and falling back to 390, 768, and 1280, the widths the screenshot harness commits. A drive with `canon:app-drive` draws on the board by the same convention.

A project declaring fewer classes under `[device-classes]` in `canon/config/app.toml`, such as desktop alone for a canvas tool, draws only those. Named scopes, matched by surface name or changed path, let a desktop canvas and a responsive landing page share one record.

- A record still carrying the earlier `Device classes:` line fails the gate's Device classes stage until those classes move into `default` with a `why` and the line goes.
- A pick that scrolls sideways at any of those widths, or at 320, is held until it reflows.

Some rounds draw more than the normal look at each width.

- A round deciding a rule many surfaces follow, such as where every dialog rests, also draws each arm at its smallest case, its largest case, and a short window at the widest width.
- A round that adds or changes a control, such as a switch, draws its states side by side, being off, just turned off, busy, cancelled, failed, on, and unavailable where each applies.
- A screen that holds content, such as a list or a form, is drawn empty, overfull, loading, or failed where that can happen. Arms show only what could change your pick, and the winner shows the rest.
- A layout round on an app you use yourself also draws each arm at your own window. You are asked for its size once per app, and it stays on the `Draw widths:` line as `operator window <w>x<h>`.

References come from real sites and are gathered before the first arm.

- Before drafting, a round reuses the board's `references` page or runs `canon:design-gather` to fill one, with the sites you name or bare.
- That page holds section shots at each width, a filmed scroll, and a few hovers, each frame naming its source. Each arm names the frame it draws on and takes structure alone.

### One page per question

Every question keeps one page. Each round is a row on it, every arm sits in a named section, and older rounds are dimmed so the newest is the bright one. The board shows this, and a captured image does not.

### What a round tells you

On a page that already ships, a round also lists what else changed besides the thing it asked about. New wording is shown as old beside new, with the changed words marked, and a rewrite of a README section waits on your yes the same way.

- The first handover carries two links. One opens the frames to look at, and the other opens a board you can select on, works once, and ends within the hour. Ask for a new one when you need it.
- A round that decides a page's look shows each option from header to footer

### Taste, the close, and prototypes

The round also asks for your taste at its start and keeps its work at its close, and an app surface or a page can get a prototype early.

- Before the first look round, `canon:design-pick` asks once for taste words and images. Pasted images join the references page.
- Before drawing a page a stranger reads, such as a landing page, it agrees with you in chat what the page says and which sections it holds.
- That page arrives with a list of its claims, each beside what proves it.
- Before drawing a logo, it asks whether to match your other logos or stand apart, only where you name a repository holding one or the board keeps an earlier logo pick.
- The close keeps every round, the losing ones included, and the references page on the board and copies nothing out of it, so deleting a project deletes the rounds it held.

After the first layout pick, an app surface or a page is offered a clickable prototype. You choose between a few flows and the whole product, then confirm the list it is built to. The offer comes once, and later rounds can still change the layout.

- The prototype owns behavior and copy, and each handover lists static frames it no longer matches.
- A bar across its top lists every version and what changed, opens any of them, and starts the page over. See [Prototype](../agents/prototype.md).
- A new look is drawn as options below it and enters it only once you pick one, and a large page gets a prototype per section.
- It saves for real only where saving is what you are judging, in a throwaway place it names on screen.
- You are asked for the pick again once you have used it, since using a layout can change your mind.

The prototype lives in the product's own project, in the `Prototypes` home folder, so every session finds the same one. An app and its landing page have one each.

It outlives the first release. A session trying a new feature first brings the parts it touches up to date with the app, and tells you which parts it did not check.

- An older prototype is copied to its product's project, versions included, the first time it needs a change. The old one stays, so links to it still open.
- Past about 20 pages, a session offers to split the project by area.

## Where a round drafts

A pick drafts on `.canon/board/` at the main root, in a project its origin decides.

| The pick started from               | Project                                                   |
| ----------------------------------- | --------------------------------------------------------- |
| A drive finding or an intake item   | That drive's project, with the decision written back      |
| A question in a groundwork track    | The track's `groundwork-<nn>` project                     |
| A surface that has a prototype      | That prototype's project, in the `Prototypes` home folder |
| A surface a groundwork already drew | That track's project, with the decision written back      |
| Any other ask of yours              | `pick-<nn>-<topic>`, in the `Picks` home folder           |

A standalone pick draws what won on `00-next`, and a second question on the same topic adds a page to the same project. A lesson or a diagram drawn to explain something is filed under `Teach`. A drive keeps `00-picks`, one page holding only what you picked, updated as each pick lands.

- Name a project in the ask to place a round elsewhere, or correct the groundwork a round says it joined, and name sites in a `canon:design-gather` ask to replace the default list it captures
- Use `canon:app-drive` when there is a built app to try and `canon:design-pick` when there is something to sketch
- Answer an intake item `sketch` to leave it for a pick, which fills the slot once you make it

## When a graphical tool fits

A graphical tool earns its place when design is the product, a designer owns it, and it changes more often than code. Then the tool is the source of truth, and `canon/DESIGN.md` carries a top note naming the upstream project.

- Figma with the official [Figma Dev Mode MCP](https://www.figma.com/blog/introducing-claude-code-to-figma/), for a team already on Figma. It syncs both ways and captures a running UI into editable frames.
- [Claude Design](../../wiki/claude/design.md) with its Claude Code handoff bundle, for a team without Figma. The handoff is one-way.

The visual design loop runs unchanged on either, with the tool's export standing in for the pick.

For the skills by moment, see the [skill map](skill-map.md).
