# Pointer standards

## Pointer actions

- Dismiss a popover or menu on a press outside it and when focus leaves it, as well as on Escape.
- Run a pointer action on release rather than press, so a person can slide off the target to abort it (WCAG 2.5.2).
- Give a path-based or multipoint gesture, such as a swipe or pinch, a single-pointer alternative with no path (WCAG 2.5.1).
- Leave the browser's and system's edge gestures alone, such as the swipe that goes back. Put no swipe handler on the edge strip, and keep any Back control the page offers.

## Drags

- Give every author-defined drag a single-pointer alternative and a keyboard path, such as move buttons or arrow-key reordering (WCAG 2.5.7).
- Show a dragged item as grabbed, by an outline, shadow, or offset, and preview where it lands by highlighting the drop target before the pointer reaches it.
- Let a person grab a draggable item anywhere on it, unless it holds controls of its own, which take a grab handle instead.

## Pointer targets

- Size a web pointer target at least 24 by 24 CSS pixels, or space it so a 24 pixel circle centered on it touches no other target (WCAG 2.5.8).
- Size a native touch target at the platform figure, 44 points on iOS and 48 dp on Android, and never swap the web and native figures.
- Grow a web touch target to 44 by 44 CSS pixels under `@media (pointer: coarse)` (WCAG 2.5.5), never by viewport width or for every pointer, so a fine pointer keeps the 24 pixel floor at any width.
