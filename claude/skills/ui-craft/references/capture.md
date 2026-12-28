# Surface capture standards

## What a surface is

- Treat anything the project renders for a person as a surface, generated pages included.
- Skip a component the production build strips out, such as a dev-only switcher.

## When to capture

- Run the project's capture command against a preview server, never a dev server, after changing a surface. Report a project with none.
- Capture every theme the surface ships, and again after fixing a defect found.
- Add a case for every rendered state the change adds or alters, on a new surface or an already captured one. Proof is the default.
- Count a focus ring, an outline, a toast, a tooltip, a size change from server-written markup, and a state reachable only by interaction as visible states.
- Read your capture against the `canon:ui-checklist` boxes before opening the pull request, reporting a skill that does not resolve.

### The pointer-only pass

A clean frame from this pass does not clear a script focus a pointer event causes, since synthetic input may never reach the browser's heuristic.

- Drive a changed surface with the pointer alone in a session opened with `canon browser open --headed`, then capture it. Count any ring as a finding whatever the selectors read.

### The exemption

Only a change with no visible result in any reachable state is exempt, such as a keyboard order that moves no ring. A capture costs one command and a missing one costs a review round, so the worker never judges the exemption alone.

- State it in the pull request body as a line naming the path and why nothing shows.
- A reviewer accepts it by writing a ``- **Waived capture:** `<path>`: <reason>`` line in a review.
- A painted path with neither a case nor that line keeps the pull request in draft.

## When the fixture cannot reach a state

- Extend the drive fixture in the same branch when a box or a case needs a state it lacks, and commit the added state under a path the fixture declares, since the throwaway copy wipes anything else.
- Never record the missing state as a skip, since the next pull request meets the same fixture and skips again.
- State the setup inline when the project has no `[drive]` table or `app-drive.toml`, since the drive there starts from the served root and a fixture file is not owed.

## What a capture covers

- Capture the full page, never a component in isolation.
- Capture a layout case at each `## Layout` breakpoint in `DESIGN.md`, or at 390, 768, and 1280 when there is none, and check it for sideways scroll at 320, capturing nothing there.
  - Skip each width whose device class `canon design classes --changed --json` leaves out, and the 320 check with phone. The screenshot harness skips them per case, from its `deviceScope`.
- Capture resizable chrome at its narrowest and widest clamp, at the narrowest width keeping it persistent. Judge the content width beside it.
- Capture a state case at one width, driving states a first render cannot reach, such as an open menu.
- Add a surface's case with the surface, and remove it with the surface.
  - Name the scope as the case's `deviceScope` when a `[device-classes]` scope in `canon/config/app.toml` covers the surface, since a case naming none captures at the default alone.

## Before anyone else sees it

A visible change owes this pass once its captures are clean. A change nobody can see owes none of it.

- Sweep `widths` from 320 to 1920 with `canon drive` and its `layout` probe, starting at the narrowest class the surface supports. Answer each finding with a fix or a reason.
- Hover one of each kind of control with a real pointer, in each theme, and count a color or line that means nothing there as a finding.
- Open each menu after a scroll as well as at the top, since a header or a fade can paint over it only then.
- Reach and use every control by keyboard alone, and see where focus sits at each stop.
- Read the screen at twice the text size, by doubling the root font size, or by halving the window's width where text set in pixels does not grow (WCAG 1.4.4).

## What a moving change owes

- Verify a change that scrolls, snaps, or tracks the scroll with the input a person uses, at each width it is captured at. A scripted `scrollIntoView` only brings a target into view.
- Send the wheel in 100 px notches at two paces, spaced and in a burst, since a snap or scroll-linked page can stall at one pace and move at the other.
- Move the same surface with the keyboard, through the arrow keys and Page Down, since a surface the wheel moves and the keys cannot fails keyboard operation.
- Sample the motion at fixed steps across its range, reading the position after each notch or key, never only where it ends.
- Drive a touch or hover behavior in a session opened with `canon browser open --mobile`, scrolling by touch with `swipe`, since a resized desktop window keeps hover on and a wheel fires no touch event.

## Sharing a capture

- Write a capture into a folder named `evidence`, which the pull request comment collects from.
- Commit a flagged case's evidence output and never the sweep, unless the project already commits the same comparison elsewhere.
- Commit a new evidence case only after two captures with no code change between them match byte for byte.

## Masking a moving value

- Mask the smallest element holding a value that moves between runs, such as a clock, before the double capture.
- Expect a mask skipped where an opaque element such as a dialog covers its element, since the bar would land on the dialog. A value under a dimmed backdrop stays masked, since it still shows through.
- Name the variance in the pull request when masked outputs still differ, never re-running toward a match.
