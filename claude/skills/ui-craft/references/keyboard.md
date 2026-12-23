# Keyboard and focus standards

## Focus styles

- Style focus through the project's one focus ring rather than a per-component focus style.
- Never set `outline: none` or `outline-none` without a replacement focus indicator in the same rule.
- Give the focus ring 3:1 contrast against its background in every theme the project ships.
- Draw the ring about 2 pixels thick outside a resting border of about 1 pixel, and never stack it on a heavy border. WCAG 2.4.13 sets the floor at a 2 pixel perimeter.
- Keep the focus ring whole. Where an ancestor's `overflow` would clip it, inset it with a negative `outline-offset` or pad the edge items of the list.

## When the ring shows

- Style focus through `:focus-visible` and never bare `:focus`, so a click, a shift-click, or a drag on a control that takes no text draws no ring.
- Pass `focusVisible: false` to a `focus()` call a pointer caused, such as a roving `tabindex` reaching a clicked row or a popover refocusing its trigger. A browser rings a script focus by heuristic.
- Treat a key held through a click, Shift included, as keyboard use the browser may carry into that click's script focus. The heuristic exempts Ctrl, Alt, and Meta alone.
- Keep the ring on a text-accepting control after a click, since it matches by design.
- Draw no ring when a pointer focuses a read-only field or a dialog's own box, though `:focus-visible` can match both. Mark that focus in script, drop the outline there alone, and keep it for the keys.

## Keyboard operation

- Close a dialog, popover, menu, or inline confirmation on Escape, and cancel an in-progress edit the same way.
- Never trap keyboard focus. A person who tabs into a component can leave it by keyboard alone, and a modal dialog leaves on Escape (WCAG 2.1.2).
- Bind no single printable character as a shortcut unless a person can turn it off or remap it, or it fires only while its control has focus (WCAG 2.1.4).
- Close one layer per Escape press, innermost first, and return focus to the control that opened it.
- Keep app shortcuts working while focus sits in a toast, panel, or other surface that takes no text, and stop them inside text entry or behind an open dialog or menu.

## Composite widgets

- Keep one item of a composite widget in the tab sequence, and move between its items with the arrow keys through roving `tabindex` or `aria-activedescendant`.
- Open a combobox popup on Down Arrow, accept the focused option on Enter, and close the popup on Escape without changing the value.
- Give a custom number input the spinbutton keys, Up and Down to step and Home and End for the limits. Take the keys of any other custom widget from its ARIA Authoring Practices Guide pattern.

## Focus management

- Move focus into a dialog when it opens, and return it to the element that opened it when it closes.
- Never let a sticky header, footer, toast, hint, or docked card fully cover the focused control. Scroll it clear or place the layer elsewhere (WCAG 2.4.11).
- When a focused element is removed, hidden, or redrawn, move focus to the item that took its place, else the one before it, else the emptied list or its next action. It never falls to the page body.
- After a menu action, return focus to the item the menu was opened on, found again if the list was redrawn, unless the action opened a field or dialog of its own.
- Keep a key that an open dialog or menu does not handle inside that layer. Cancel the key press that closes the layer before focus returns, so the same Enter never presses the control behind it.
