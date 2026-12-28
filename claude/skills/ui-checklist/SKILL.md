---
name: ui-checklist
description: Writes the visual checklist a reviewer reads beside the evidence screenshots, and names each changed behavior shipping with no test. Use after implementing UI changes, or when asked "what should I look at" or "give me a visual checklist". Do NOT use with no implementation context.
metadata:
  family: build
---

# UI checklist

## Guards

- If no implementation context exists in the session, stop: `❌ No implementation context. Describe what you built first.`
- This skill writes no test. When a behavior needs one, name it and let `canon:test-craft` place it.

## Analysis

Review the session to identify what was built or changed. Split each change two ways:

- **Visual-only:** spacing, alignment, color, typography, layout proportions, animation timing. These are what the checklist exists for, since nothing asserts them programmatically.
- **Automatable:** interactions, state transitions, forms, keyboard handling, conditional rendering, loading, empty, and error states, journeys across routes, and behavior only a real browser renders.

An automatable change already covered by a test written during implementation is done. What is left is the missing-test list below.

## The checklist

Group visual items under a bold label per feature area, at most five boxes a group, and split a larger area into two labels. Use `- [ ]` checkbox syntax, and write each item as the action and the result a person is looking for, so a reviewer who did not build the change can run it.

The evidence comment already heads the list with `## What to look at`, so the file opens on its first feature label with no heading line of its own.

```markdown
**<Feature area>**

- [ ] <route>[, <width>]: <verb> <target> → <expected visual result>
```

### The parts of a box

Write each box so a session driving the running app can run it without guessing, with one rule for each part:

- **Route.** A path or the control that reaches it. A box naming none is driven from the address the driver opens.
  - Write "from the page the app opens on" for a state reached by a sequence.
- **Width.** Only when the change can differ by width, such as layout, spacing, or anything responsive. Copy, color, or a state rendering the same everywhere leaves it off.
  - Name a width only from a device class `canon design classes --changed --json` reports for the change, since no capture or reel runs at another
- **Verb.** An action a driver performs, such as "scroll to", "click", "resize to", "tab to", "wheel", "press", or "tap". Never "read" or "look at", which name no action.
  - A changed surface that scrolls, snaps, or tracks the scroll takes "wheel" or "press" with the key, never "scroll to", which a scripted scroll passes on a page the wheel cannot move.
  - A touch or hover behavior takes "tap" or "hover" at a phone width, or the narrowest supported width where phone is left out. A change that moves nothing takes no wheel box.
- **Taste.** End the line with `(taste)` when the result is a judgment of look or feel. A driver reports such a box as needing a person's eyes rather than passing it.
- **Setup.** State inline the setup the page does not open in and the fixture state it needs. End with `(local only)` when a hosted preview cannot reach it, such as a stopped service.
- **Fixture.** End with `(needs fixture)` when the drive fixture lacks the state. The builder adds it, or with no `[drive]` table or `app-drive.toml` writes the setup inline and drops the marker.
  - Where `[preview]` in `canon/config/app.toml`, or `preview.json` before it, declares a `seed` command, the builder adds the state there rather than to the fixture
- **App.** End with `(app: <name>)` when `[preview]` declares `[preview.targets.<name>]` tables, since `/` opens in every app. `main` names the flat table's app.

When the plan's `## Design references` cites a board frame, name it as the comparison on each box for that surface, such as "→ matches `<project>/<page>/<frame>` in light and dark", with the frame drawn at the box's width. The reviewer then judges the build against the accepted design instead of against taste.

The checkbox stays `- [ ]` followed by the action and the result, since the evidence comment reads boxes by that shape. Only the UI reviewer ticks a box, stamping it with the commit it passed at, and the comment carries that tick forward only while the head it names is current.

### An app with no address

Read `[drive]` in `canon/config/app.toml` before writing a box. When `no-address` gives a reason there, no browser can open the app, so a person runs every box and no driver does. An empty reason, or one beside an `access`, a target, a `[preview]` table, or a `[prove]` table, counts as unset, so keep the routes and widths.

- Write each box as `- [ ] <verb> <target> → <expected visual result>`, with no route, width, or device class
- Open on the step a person takes in the running app, such as "Open the panel from the command palette"
- Keep `(taste)` where it applies, and drop `(local only)` and `(app: <name>)`, which only a driver reads

### An app a command proves

When `canon/config/app.toml` declares `[prove]`, the reviewer opens no page and judges each box from the pictures and clip that command leaves. Write each box as something one of them can show, in the form `### An app with no address` gives.

- Name the state and what is visible in it, never a value only a page could report
- When no case in the project's own suite leaves a picture of the state, the builder adds one before the pull request opens, since a box nothing shows holds the review
- Drop `(needs fixture)` too, since the case sets up its own state

## Boxes no engine reads

The UI review runs axe over every route it reaches, so a box restating what axe checks, such as contrast, a missing name, or a page title, adds a drive and catches nothing. Derive a box instead from the `ui-craft` references the changed surface reads, for each behavior below that it carries:

- **Hover content.** Content shown on hover or focus stays while the pointer moves onto it, and Escape dismisses it, per WCAG 1.4.13.
- **Keyboard trap.** Tab and Shift+Tab leave every widget the change added, per WCAG 2.1.2.
- **Outside press.** A menu, popover, or dialog the change added closes on a press outside it and when focus leaves it.
- **Context menu.** A context menu the change added opens on right-click, Shift+F10, and touch and hold, and every row's action is reachable outside it.
- **Change on input.** Choosing an option or typing changes no route and moves no focus until the person submits, per WCAG 3.2.2.
- **Clipped focus ring.** Tab to each control the change added and judge from the capture whether a parent clips its ring, per WCAG 2.4.7.

Write each in the box shape above, naming the control. A surface carrying none of these behaviors takes no derived box.

## The missing-test list

Name every automatable change this branch ships with no test, one per line, with the layer `test-craft` would place it at. Do not write the test or read the project's test config to write one against.

- A journey or a browser-only behavior goes to end to end
- A rendered state goes to a component test, and logic that renders nothing to a unit test
- When the project has no runner at that layer, say so on the line rather than moving the item to a layer that does

This list ships inside the checklist file, below the visual items, so a reviewer reads what is untested next to what to look at:

```markdown
**Shipping without a test:**

- <behavior> → <layer> (<runner, or the runner that is missing>)
```

Omit the heading when every automatable change is covered.

## Persist the checklist

Derive `<slug>` per `${CLAUDE_SKILL_DIR}/../git-branch/references/slug.md`. Fall back to `latest` on an empty result.

When a checklist is produced, write it to `.canon/tmp/handoff/ui-checklist/<slug>.md` at the main worktree root, resolved the way `session-worktree` does, creating the directory if needed and always overwriting.

- It is a handoff file rather than a deliverable. `pr-evidence` renders it into the evidence comment once a pull request opens, then removes it, and nothing here calls `gh`.
- The path names the artifact rather than this skill, so a rename moves nothing and an older binary's checklist lands where the consumer looks
- The checklist is a main-root write, so it goes out as a heredoc, routed the way `session-worktree` states
- Skip the write when there is nothing to verify visually and nothing shipping untested
- `.canon/tmp/` is gitignored, so do not stage or commit the file

## Output order

1. If a checklist was produced, write it to file, then output only the file path in chat:
   `📝 Wrote .canon/tmp/handoff/ui-checklist/<slug>.md`
2. Name the count of visual items and the count of behaviors shipping without a test, on one line each
3. If nothing was produced: `✅ Nothing to verify visually and nothing shipping untested.`

Do not repeat the full checklist in chat.
