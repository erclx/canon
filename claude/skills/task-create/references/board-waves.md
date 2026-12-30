---
title: Board waves example
description: One worked `## Up next` section holding two numbered waves and a row in neither, and the command that moves a row between them
---

# Board waves example

Read this beside `### Wave headings` in `board.md`, for what the section looks like after `canon tasks waves --apply` numbers it.

```markdown
## Up next

### Wave 1

| Task                                  | Touches                 | Launch                         | Waiting on                    |
| ------------------------------------- | ----------------------- | ------------------------------ | ----------------------------- |
| [v3.1: Export](v3.1-export.md)        | 4 files under `src/io/` | worker, opus, high, background | Launch on the operator's word |
| [v3.2: Dark theme](v3.2-dark-mode.md) | 2 files under `web/`    | worker, opus, medium, hand     | Planned, not dispatched yet   |

### Wave 2

| Task                           | Touches                 | Launch                         | Waiting on                     |
| ------------------------------ | ----------------------- | ------------------------------ | ------------------------------ |
| [v3.4: Import](v3.4-import.md) | 3 files under `src/io/` | worker, opus, high, background | After v3.1, on the file format |

### Not in a wave

| Task                             | Touches              | Launch                         | Waiting on                         |
| -------------------------------- | -------------------- | ------------------------------ | ---------------------------------- |
| [v3.3: Billing](v3.3-billing.md) | 5 files under `src/` | worker, opus, high, background | The payment account, once it opens |
```

Billing was placed after the split, so it has no wave until the next `--apply`. The number sits in the heading alone, while a command takes and reports the note with the number in front:

```bash
canon tasks block v3.4-import "Wave 1. The file format is settled"
```

That moves the import row under `### Wave 1`. With no row left in it, the `### Wave 2` heading goes on the same write.
