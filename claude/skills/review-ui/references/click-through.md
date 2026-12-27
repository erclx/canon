---
title: Click through a page
description: The traps a session meets driving a page through canon browser, being the width, the touch session, hover, finding the element, a duplicate hidden at a width, a stale ref, a check run again, and a refused file address, with the call that avoids each
---

# Click through a page

Read this before the first action of any session driving a page through `canon browser`. Every call goes through `canon browser -s=<session>`, shortened here to `pw`.

## Name the session and its folder

The CLI writes its snapshots under the folder `open` ran in and resolves a relative save path against it, so a drive run from the checkout root leaves `.playwright-cli/` there.

- Take `<session>` and the folder from the citing skill when it names them, as review-ui's pass does
- Otherwise name the session `<project>-<topic>`, with `<project>` the main worktree root's basename and `<topic>` a kebab slug for the drive
- Make `.canon/tmp/<topic>/` at the main worktree root with a lone `mkdir -p` call, and run every call from it, since that folder is gitignored scratch

## Open at a width

The pinned CLI's `open` takes no width or viewport option, so a width is two calls.

- Open a desktop session without `--mobile`, then size it with `pw resize <width> <height>` before the first read
- Never resize a `--mobile` session to a desktop width to test a hover. Touch emulation stays on, so `(hover: hover)` stays false and a hover never fires.

## Touch and hover

A tap, a swipe, or a hover at a phone width needs a second session, `canon browser -s=<session>-mobile open <address> --mobile`, since a resized desktop session keeps hover on and refuses a tap. Every call needing touch goes through that session, shortened here to `pw-mobile`, and never through `pw`.

- The pinned CLI opens the mobile session at 360 wide, so any other width runs `pw-mobile resize <width> 900` before its first read
- Read `pw-mobile --raw eval "matchMedia('(hover: hover)').matches"` first and quote it, since a run that never saw it false proves nothing about a hover query
- Tap through `pw-mobile run-code` with `page.touchscreen.tap(<x>, <y>)` at the center `getBoundingClientRect()` gives, and swipe with `pw-mobile swipe <x> <y> <dy>`, a positive `<dy>` scrolling down
- Take a frame through `pw-mobile screenshot`, and close the session with `pw-mobile close` once its work lands
- A phone width needing no touch or hover stays a resize of the desktop session, with no second session

A desktop hover goes through `pw hover <target>` on the desktop session. A page that reacts to pointer movement rather than to an element, such as a ghost following the cursor, takes `pw mousemove <x> <y>` instead.

## Finding the element

`open`, `goto`, and every action print a snapshot path under `.playwright-cli/`. Search that file for the target's role or text and take its ref, or click by a role locator such as `"getByRole('link', { name: 'Pricing' })"`. Never print a snapshot whole, since a full page costs tens of thousands of bytes nobody reads.

### A duplicate hidden at a width

A page often renders one control twice, such as a desktop nav and a phone menu, and hides one copy at each width. A role locator matches both copies, so the click can land on the hidden one or wait on it.

- Append `.visible()` to the locator, as in `"getByRole('link', { name: 'Pricing' }).visible()"`, which matches only the copy the width shows
- In a CSS selector, the `:visible` pseudo-class does the same, as in `"nav a:visible"`
- Playwright's [other locators](https://playwright.dev/docs/other-locators) page prefers `.visible()` over `:visible`, and the pinned CLI runs a Playwright past 1.63, which added it

### A stale ref

A ref names an element in the snapshot that printed it. A re-render replaces that element, so a ref taken before it can click nothing and report no error.

- Take a ref only from the snapshot the latest call printed
- Run `pw snapshot` before a ref click when the page re-rendered on its own since that call, such as after a timer, a fetch, or an animation ending
- Click a control that re-renders through a locator rather than a ref, since a locator resolves at the moment of the click
- Read the page after the click, since a click that hit nothing looks like one that worked until something is read

## Repeat a check

A check typed again by hand differs from its first run, so a difference between two builds can come from the typing. A page left over from the last scenario carries its state into the next one the same way.

- Keep the check as one `async (page) => { }` function in a file under the drive's folder, and run it unchanged with `pw run-code --filename=<file>.js`
- Give each scenario a fresh page from `page.context().newPage()`, and close it when the scenario ends
- Collect errors with `p.on('pageerror', ...)` set before `goto`, and return them with the result, since an error on load fires before a later listener hears it
- Run a scenario that depends on a timer alone, since pages running beside it delay its clicks
- Run any difference between two builds again alone before reporting it, and drop one that does not repeat

## Reach the page over http

The pinned CLI refuses a `file:` address unless its config sets `allowUnrestrictedFileAccess`, which lifts the block for every page the session opens. Leave that setting off and serve the folder instead, opening the link the command prints:

```bash
canon serve <dir> --entry <page>.html
```

The server binds `127.0.0.1` and runs until stopped, so start it in the background and stop it when the drive ends.
