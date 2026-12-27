# UX completeness standards

## Feedback

- Confirm every user-initiated mutation, such as a save, delete, or import, inline on success, and show an inline error when it fails.
- Auto-dismiss a success message only when its outcome stays visible elsewhere. Keep a message carrying the only copy of its information until dismissed (WCAG 2.2.1).
- Pause a timed message while it has pointer hover or keyboard focus, and take no focus for it. A person finishes reading it, and a status message never interrupts typing (WCAG 4.1.3).
- Show no optimistic status, such as a green dot or "connected", while unsaved edits are pending.
- Place a toast, hint, or docked card clear of fixed chrome and of the label of the target it annotates.

## Live signals

- Make off, on with nothing happening, and working look different on any live signal, such as a recording, an upload, a sync, or a connection. "Not started" never reads as "nothing coming in".

## Empty states

- Give every list, table, or collection an explicit empty state carrying a next action, such as a button or link.
- Write different copy for "nothing exists yet" and "nothing matches your filter", and give the filtered state a way to clear the filter.

## Loading states

- Show a progress indicator for any operation a person waits on for longer than about one second.
- Mark previous content as updating while new content loads, rather than showing it unmarked as current.
- Show a placeholder shaped like the content while a whole view or page loads, and keep a single module such as a card on the progress indicator.
- Show neither a placeholder nor an indicator for a load under about one second, since the flash of either costs more than the wait.

## State across a reload

- Hold the route, the selected tab, filters and sort, search text, pagination, and the selected item in the address, so a reload, a bookmark, and the back button reach the same view.
- Keep an unsent draft and panel sizes in storage that outlives the window, such as `localStorage` and never `sessionStorage` alone, and restore them on return. Leave a password or payment field out.
- Write only what changed in this window, and take in another window's edits through the `storage` event. When both changed one field, keep both texts and let the person choose.
- End a draft only once its words are in the item's saved copy or sent. Clear it in each window whose text matches those words, and keep text that differs as a draft.
- Reset an open confirm or destructive dialog, a one-time message, hover and focus, an in-flight drag, and a selection whose item is gone, since restoring one repeats an act or points at nothing.

## Search

- Show what a search covers, in a placeholder, a scope control, or a title, such as the mailbox or section being searched.
- Offer suggestions, such as recent searches before typing starts or matches while typing, and keep the field usable without them.

## Content that changes in place

- Size a dialog, menu, or panel from its fullest state, a list inside one included, and keep that size and place while a search, filter, tab, or toggle changes what it holds.
- Shrink nothing for an empty result. Show the empty state inside the same frame.
- Stop the frame at the window's height, and scroll the contents inside it past that.

## Overflow

- Truncate long text in a constrained container with an ellipsis rather than letting it overflow.
- Expose truncated text through an expand control or full text on focus, never through a `title` tooltip alone.
- Keep interactive borders clear of a parent's `overflow` clipping, padding the edge items of a scrollable list.
- Keep content and controls clear of a notch or home indicator, padding with `env(safe-area-inset-*)` on a page set to `viewport-fit=cover`. The inset is zero on a desktop, so it costs nothing there.

### Fades

A fade at an edge says there is more to scroll to, so it has to be seen and has to be true.

- Make a fade that hints at more content visible against its own ground in every theme, since white fading over near white shows nothing.
- Keep a fade off any text or control in use, and drop it once nothing is left to scroll that way.
