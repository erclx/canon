---
title: Board waves example
description: One worked `## Up next` section holding two numbered waves and a row in neither, and the command that moves a row between them
---

# Board waves example

Read this beside `### Wave headings` in `board.md`, for what the section looks like after `canon tasks waves --apply` numbers it.

```markdown
## Up next

### Wave 1

| Task                                   | Touches                                               | Launch                         | Waiting on                    |
| -------------------------------------- | ----------------------------------------------------- | ------------------------------ | ----------------------------- |
| [vXX.1: Export](vXX.1-export.md)       | [4 files](../plans/feature-export.md) under `src/io/` | worker, opus, high, background | Launch on the operator's word |
| [vXX.2: Dark mode](vXX.2-dark-mode.md) | [2 files](../plans/feature-dark-mode.md) under `web/` | worker, opus, medium, hand     | Planned, not dispatched yet   |

### Wave 2

| Task                             | Touches                                               | Launch                         | Waiting on                      |
| -------------------------------- | ----------------------------------------------------- | ------------------------------ | ------------------------------- |
| [vXX.4: Import](vXX.4-import.md) | [3 files](../plans/feature-import.md) under `src/io/` | worker, opus, high, background | After vXX.1, on the file format |

### Not in a wave

| Task                               | Touches                                             | Launch                         | Waiting on                         |
| ---------------------------------- | --------------------------------------------------- | ------------------------------ | ---------------------------------- |
| [vXX.3: Billing](vXX.3-billing.md) | [5 files](../plans/feature-billing.md) under `src/` | worker, opus, high, background | The payment account, once it opens |
```

Billing was placed after the split, so it has no wave until the next `--apply`. The number sits in the heading alone, while a command takes and reports the note with the number in front:

```bash
canon tasks block vXX.4-import "Wave 1. The file format is settled"
```

That moves the import row under `### Wave 1`. With no row left in it, the `### Wave 2` heading goes on the same write.
