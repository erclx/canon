---
title: UX completeness reference ledger
description: Sources for claude/skills/ui-craft/references/states.md, one row per bullet
---

# UX completeness reference ledger

The field is interaction design, and the authorities are the Nielsen Norman Group's research articles, WCAG 2.2 for timing, MDN for the `title` attribute, CSS truncation, and browser storage, web.dev for layout shift, and the W3C Technical Architecture Group for state in the address.

## Feedback

| Bullet                                 | Source                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Read                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Confirm success and failure            | [Visibility of system status](https://www.nngroup.com/articles/visibility-system-status/): "Whenever users interact with a system, they need to know whether the interaction was successful"                                                                                                                                                                                                                                                                        | 2026-10-18           |
| Auto-dismiss only a redundant message  | [Understanding Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html): "If the user has no other means of discovering the same information (or performing the same function), then each message would need to meet this success criterion"                                                                                                                                                                                          | 2026-10-18, WCAG 2.2 |
| Timed messages pause and take no focus | [Fluent 2, Toast usage](https://fluent2.microsoft.design/components/web/react/core/toast/usage): a toast with no action times out "after seven seconds", and mouse users "can pause the timer by hovering". [Understanding Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html): status messages are presented "without receiving focus". The pause leaves the redundant-message bullet's rule for when a message may leave unchanged | 2026-10-23           |
| No optimistic status                   | House choice: a "connected" dot shown over unsaved edits reports a state the system has not reached, and the person leaves believing their change took                                                                                                                                                                                                                                                                                                              | 2026-10-18           |
| Layers clear of chrome and labels      | House choice: no source read states it, and WCAG 2.4.11 covers only the focused control, which `keyboard.md` holds. Frameboard's six layer fixes are the field report, among them the toast stack clear of the toolbar in its erclx/frameboard#231, waiting cards docked above it in erclx/frameboard#57, and a drop hint kept off a folder's name in erclx/frameboard#229                                                                                          | 2026-11-19           |

## Live signals

| Bullet                        | Source                                                                                                                                                                                                                                                                                                                                                                  | Read       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Three states of a live signal | [Visibility of system status](https://www.nngroup.com/articles/visibility-system-status/): "systems should always keep users informed about what is going on, through appropriate feedback within reasonable time". Naming the three states is a house reading, from a field report where a listening signal looked the same before starting as when running in silence | 2026-12-23 |

## Empty states

| Bullet                         | Source                                                                                                                                                                                                                                               | Read       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Empty state with a next action | [Designing empty states](https://www.nngroup.com/articles/empty-state-interface-design/): designed empty states "Provide direct pathways for getting started with key tasks"                                                                         | 2026-10-18 |
| Distinguish new from filtered  | [Designing empty states](https://www.nngroup.com/articles/empty-state-interface-design/): after a filter returns nothing, people wonder "Did an error occur? Did I set the wrong filters or parameters?", and "Totally empty states cause confusion" | 2026-10-18 |

## Loading states

| Bullet                         | Source                                                                                                                                                                                                                                                                                                                    | Read       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Indicator past one second      | [Progress indicators](https://www.nngroup.com/articles/progress-indicators/): "Use a progress indicator for any action that takes longer than about 1.0 second"                                                                                                                                                           | 2026-10-18 |
| Mark stale content as updating | [Progress indicators](https://www.nngroup.com/articles/progress-indicators/): "Without any visual change from the system, most users will assume the action was not registered and they will try again"                                                                                                                   | 2026-10-18 |
| Placeholder for a whole view   | [Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/): "This specific type of progress indicator is used exclusively for full-page loads", and "Spinners are typically best used on a single module". Practitioner guides allow one for any predictable layout, and the row keeps the scoped reading | 2026-11-17 |
| Neither under one second       | [Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/): "If a page takes less than 1 second to load, skeleton screens or spinners aren’t necessary"                                                                                                                                                   | 2026-11-17 |

## State across a reload

| Bullet                                                    | Source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Read       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| View state in the address                                 | [Identifying Application State](https://www.w3.org/2001/tag/doc/IdentifyingApplicationState): "Create URIs for intermediate states or documents in a Web application and manage the browser history so that states/documents can be bookmarked and the back button does the right thing". The list of kinds is the operator's, settled on 2026-11-17                                                                                                                                               | 2026-11-17 |
| Draft and panel sizes in storage that outlives the window | [sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage): "Closing the tab/window ends the session and clears the data in `sessionStorage`", while [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) "data has no expiration time". Keeping a draft and panel sizes is a house choice the operator settled on 2026-11-17. A password or payment field stays out, since browser storage is plain text that outlives the sign-out | 2026-12-23 |
| Two windows never overwrite each other                    | [storage event](https://developer.mozilla.org/en-US/docs/Web/API/Window/storage_event): it "fires when another document that shares the same storage area" updates it, and "is not fired on the window that made the change". Writing only what changed, and keeping both texts on a clash, are house choices from a field report where two open windows erased each other's words                                                                                                                 | 2026-12-23 |
| A draft ends once saved or sent                           | House choice: `localStorage` "data has no expiration time", so nothing but the page ends a draft, and clearing it before the save succeeds loses the only copy. Clearing only matching text keeps words a second window added after the first one sent                                                                                                                                                                                                                                             | 2026-12-23 |
| Destructive and one-time state resets                     | House choice: a reopened confirm dialog invites a second destructive act, a replayed message reports an event twice, and a restored selection whose item is gone points at nothing. The list is the operator's, settled on 2026-11-17                                                                                                                                                                                                                                                              | 2026-11-17 |

## Search

| Bullet                    | Source                                                                                                                                                                                                                                                                                 | Read       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Show what a search covers | [Searching](https://developer.apple.com/design/human-interface-guidelines/searching): "Clearly display the current scope of a search", using "descriptive placeholder text, a scope bar, or a title"                                                                                   | 2026-11-23 |
| Offer suggestions         | [Searching](https://developer.apple.com/design/human-interface-guidelines/searching): "Provide suggestions to make searching easier", by showing recent searches before people type or predictive suggestions while they type. Keeping the field usable without them is a house choice | 2026-11-23 |

## Content that changes in place

| Bullet                          | Source                                                                                                                  | Read       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------- |
| Size from the fullest state     | House choice, from [issue 3925](https://github.com/erclx/canon/issues/3925), where a menu resized on every letter typed | 2026-12-27 |
| An empty result shrinks nothing | House choice: a frame fitted to the empty result jumps furthest just as the person corrects their search                | 2026-12-27 |
| Scroll inside past the window   | House choice: a frame longer than the window pushes its own controls off the screen                                     | 2026-12-27 |

## Overflow

| Bullet                        | Source                                                                                                                                                                                                                                                                                                                                                                         | Read       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Ellipsis over overflow        | [text-overflow](https://developer.mozilla.org/en-US/docs/Web/CSS/text-overflow): `text-overflow: ellipsis` with `overflow: hidden` and `white-space: nowrap` clips text at the box with a visible marker                                                                                                                                                                       | 2026-10-18 |
| Never `title` alone           | [The title attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/title): "Use of the title attribute is highly problematic for" people using touch-only devices, keyboards, and assistive technology                                                                                                                                        | 2026-10-18 |
| Borders clear of clipping     | House choice: a ring cut off by a parent's `overflow` shows on the middle items of a list and vanishes on the first and last, so the focus indicator fails exactly where the list ends                                                                                                                                                                                         | 2026-10-18 |
| Clear of the safe areas       | [Layout](https://developer.apple.com/design/human-interface-guidelines/layout): "Respecting the safe area is essential to make sure system UI and hardware features like the Dynamic Island don’t obstruct content and controls". The page names no web API, so `env(safe-area-inset-*)` and `viewport-fit=cover` are the house mapping, with the zero inset on a desktop page | 2026-11-23 |
| A fade seen on its own ground | [The illusion of completeness](https://www.nngroup.com/articles/illusion-of-completeness/): "Six out of eight users did not realize they could scroll down this page." A fade nobody can see leaves that in place                                                                                                                                                              | 2026-12-27 |
| A fade covers nothing in use  | House choice: a fade at the foot of one list covered its text box, and one left at the end promises content that is not there                                                                                                                                                                                                                                                  | 2026-12-27 |

## Declined

Every bullet the rewrite removed or reshaped, grouped by why.

### Contradicted by the source

- Replaced the `title`-or-expand truncation bullet with the never-`title`-alone bullet, since MDN calls the attribute "highly problematic" for touch and keyboard users.
- Qualified "feedback must auto-dismiss after 2 to 3 seconds" against WCAG 2.2.1, since a message carrying the only copy of its information sets a time limit on reading it.
- Rewrote "do not show stale content while new content is loading", which offered keeping the previous content as its own alternative, to the marking bullet.

### Moved to a sibling rule

- Moved "confirmation UI must be dismissible via Escape" and "inline confirmation rows must be dismissible via Escape" to the Escape bullet in `keyboard.md`.
- Moved "status indicators must reset to a neutral state when their source input changes" to `forms.md`, which held the same bullet for derived values.
- Cut "confirmation labels and destructive buttons must have sufficient contrast", which `a11y.md` holds for every control.

### Cut without a source or a bug class

- Cut "disabled elements must use muted colors and `cursor: not-allowed`", a convention Claude already follows that no source sets.
- Cut "use CSS transitions or deferred rendering to prevent visible flicker", merged into the intermediate flash bullet as its remedy.

### Merged or reworded

- Merged the `## Inline confirmations`, `## Status indicators`, `## State transitions`, `## Interactive element states`, and `## Scroll and clipping` H2s into six, the merge the plan suggested.
- Merged "every list must handle the empty state" with "empty states must include a next action", and the two filter bullets into one.
- Merged "do not rely on a single state to communicate interactivity" into the distinct states bullet.
- Reworded "every async operation must show a loading indicator" to NN/g's one second threshold, since a shorter spinner distracts.
