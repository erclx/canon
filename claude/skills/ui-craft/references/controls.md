# UX controls standards

## Destructive actions

- Confirm a destructive action, such as a delete, disconnect, or discard, before it runs, unless it can be undone afterward.
- Restore the value from before an edit when the edit is cancelled. Never discard typed work on Escape or an outside click unasked, but confirm first when the person has typed something.
- Keep an undo until the person leaves the surface, through opening other items and saving, so a toast that times out is never its only home. Undo several removals newest first.
- Save unsaved text into the item's saved copy before a removal or a handover to another app, and hold the action if that fails, since an undo restores that copy and never a kept draft.

## Modals

- Open a modal only for a task that needs the person's full attention or an answer before they continue, and use inline content for anything they can ignore.
- Never open a modal from inside a modal, and close the first before showing the second. A confirm or alert may sit over one, one at a time.
- Open a surface one control revealed beside it on wide screens, as a popover aimed at it and covering it as little as it can. A phone takes a sheet, and a confirm or alert takes the viewport placement.

## Navigation

- Use a tab bar to move among a page's sections, and never to run an action, since an action takes a button. Tabs that switch a view inside one section are not covered.
- Label every tab with text, beside or beneath its icon.
- Keep every tab shown and enabled when its section is empty, and say why the section has nothing.
- Show Back only on a drilled view, never on a top-level section. Run it through history, and send it to the parent view when history holds no entry inside the app, such as after a deep link.

## Primary actions

- Give each state of a view one primary action and draw every other action as secondary, since a second primary weakens both.
- Give the action a person repeats most the fewest steps, such as a control on the surface rather than one behind a dialog.

## Icons

- Show words beside an icon at all times, never on hover alone, unless nearly everyone knows it, as with home, print, and search.
- Never put two look-alike icons on one surface, such as two made of three lines. Change one or give both words.

## Permissions

- Ask for a browser permission, such as location, notifications, or the camera, when the person first uses the feature that needs it. Ask at load only when the page cannot work at all without the grant.

## Element states

- Give every interactive element distinct hover, active, focus, and disabled styles.
- Never flash an intermediate state, such as a light frame before a dark theme or a layout jump before data arrives. Reserve the space or settle it first.
- Say why a control is disabled, in text beside it or a tooltip, and keep it focusable through `aria-disabled` when the reason matters.
- Declare `color-scheme` on `:root` to match each theme, so scrollbars and form controls follow the theme instead of staying light.

## Signifiers

- Give nothing a control's look, such as a button fill or a tab underline, unless it acts, since the look promises a response.
- Keep the default cursor on decorative chrome, such as a mock tab bar, a status pill, or an address bar.
- Show no text cursor on a field or name that takes no typing on that click, such as a read-only field. Selectable body text keeps the browser's own cursor.

## Hover and focus effects

- Keep content shown on hover or focus dismissible without moving the pointer, hoverable, and visible until the trigger leaves or the person dismisses it (WCAG 1.4.13).
- Change no context, such as navigating, submitting, or moving focus, when a control gains focus or changes value, unless the person was told first (WCAG 3.2.1, 3.2.2).
- Put hover styles behind `@media (hover: hover)`, since a touch screen keeps the last tapped element in hover.
