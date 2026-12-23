---
title: Managed lists reference ledger
description: Sources for claude/skills/ui-craft/references/lists.md, one row per bullet
---

# Managed lists reference ledger

The field is interaction design, and the authorities are Apple's Human Interface Guidelines on lists and the ARIA Authoring Practices Guide for the keys. Apple's page was read through its JSON data endpoint. The field report is one app where about eight of these operations arrived one request at a time.

## Choosing

| Bullet                      | Source                                                                                                                                                                                                                                                                           | Read       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Pick by count and frequency | [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables): "Let people edit a table when it makes sense". Item count and frequency as the two tests are a house choice, since a list like this one invites a session to build all of it | 2026-12-23 |
| Name what was left out      | House choice: the field report spent a round on each operation the person found missing, and one stated list lets them decline the rest together                                                                                                                                 | 2026-12-23 |

## Operations

| Bullet                  | Source                                                                                                                                                                                                                                                                                                                                                                                    | Read            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Make                    | [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables): a list "can support user interactions like selecting, adding, deleting, and reordering". Naming the item in its own row, and dropping an unnamed one, are house choices from the field report, where a new item was missing until saved                                               | 2026-12-23      |
| Rename                  | [Grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/): F2, "If the cell contains editable content, places focus in an input field". Taking the key to a list, and the visible control beside it, are house readings                                                                                                                                                              | 2026-12-23, APG |
| Remove                  | [Tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): Delete, "If deletion is allowed, deletes (closes) the current tab element". Taking the key to a list is a house reading, and [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) backs the undo, "do try your best to offer undo"                                                               | 2026-12-23, APG |
| Open                    | [Developing a keyboard interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/) backs moving through a composite by the arrow keys. One click and Enter to open are house choices                                                                                                                                                                                        | 2026-12-23, APG |
| Choose several          | [Listbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/): Space "changes the selection state of the focused option", Shift + Space "Selects contiguous items from the most recently selected item to the focused item", and Control + A "Selects all options in the list". The pointer forms and the visible control on touch, which has no modifier keys, are house choices. | 2026-12-23, APG |
| Drop or undo the choice | [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo) backs one undo for a group, "the ability to undo a batch of discrete but related actions". Escape dropping the choice first is a house choice, in line with the one-layer Escape bullet in `keyboard.md`                                                                                     | 2026-12-23      |
| Menu                    | [Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus): "Support context menus consistently throughout your app". The rules themselves sit in `menus.md`                                                                                                                                                                                            | 2026-12-23      |
| Sizes                   | [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables): "When a table is narrow", "you want content to remain recognizable and easy to read". The five sizes are a house choice from the field report                                                                                                                                         | 2026-12-23      |

## Declined

- Declined a key to move between two sides of a dialog, which the field report listed. It belongs to a two-pane layout rather than to a list.
- Declined reordering, which Apple names, since no report asked for it and a person's own order suits few lists.
