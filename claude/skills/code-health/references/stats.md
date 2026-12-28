---
title: Code statistics summary
description: What the stats form shows, the record key behind each line, and what each line says when its figure is missing
---

# Code statistics summary

The `stats` form answers how big a project is and how it is moving, in at most eight lines a newcomer can read. Every figure comes from a record, so two sessions on one commit print the same numbers.

## The lines

Print these in order, one bullet each, and leave a line out only where `## When a figure is missing` says so.

| Line               | Source                                                                          |
| ------------------ | ------------------------------------------------------------------------------- |
| Size               | Census `kinds.code`, its `files` and `lines`                                    |
| Tests              | Census `kinds.tests`, beside `kinds.code`                                       |
| Main languages     | Census `byExtension`, limited to the audit's `lengthExtensions`                 |
| Recent changes     | History `weeks`, the `merges` of the last entry and of the last four together   |
| Features and fixes | History `weeks`, `types.feat` and `types.fix` added across the window           |
| Growth             | History `weeks`, the `size.byExtension` of the first and last week carrying one |
| Close to the limit | Audit `nearFiles`, against `fileLimit`, and any `longFiles` already past it     |

### How each figure is taken

Compute with a command over the records, never in your head.

- **Main languages:** add the `lines` of one language's extensions first, per the list below, then take the top three. These totals include tests and fixtures, so say so.
- **Recent changes:** the last entry is the current week and may be a day old, so write `so far this week` beside its figure
- **Features and fixes:** a type absent from a week counts as zero there, and the weeks named run from the first with a merge to the last
- **Growth:** add the `lines` of the `lengthExtensions` at each end, and state both totals and the change. They include tests and fixtures.
- **Close to the limit:** name at most three files with their lines, longest first, then how many more there are

### Extensions of one language

Census gives each extension a row of its own, so a language spread over several needs one total. Name the language in words, and never print it twice.

- TypeScript: `ts`, `tsx`, `mts`, and `cts`
- JavaScript: `js`, `jsx`, `mjs`, and `cjs`
- Shell: `sh` and `bash`
- Any other extension is a language alone, such as Python for `py`

## Shape

Lead with the project's name, then the bullets, then stop. Round nothing, and group digits with commas.

```markdown
Code statistics: `<project>`

- Size: <n> lines of code in <n> files
- Tests: <n> lines in <n> files
- Main languages: <language> <n>, <language> <n>, and <language> <n> lines, tests included
- Recent changes: <n> merged so far this week, <n> in the last four weeks
- Features and fixes: <n> features beside <n> fixes over <n> weeks
- Growth: from <n> to <n> lines over <n> weeks, tests included
- Close to the limit of <n> lines: `<path>` at <n>, and <n> more
```

Use plain words throughout. A record key, a checkpoint name, or a term only canon uses never reaches the reader.

## When a figure is missing

Say what is missing in the line's place, and never fill it by counting files yourself.

- **No tests:** `kinds.tests.files` at zero prints `Tests: none found`, with no ratio, since there is nothing to divide
- **No code:** `kinds.code.files` at zero prints `Size: no code files found`, and the languages line is left out
- **A young repository:** a week with a null `size` had no commit, so growth starts at the first week carrying one and names the weeks between, never twelve
- **Under four weeks of history:** the recent changes line names the weeks since the first merge in place of four
- **One week with a size:** print `Growth: too new to compare`, since one point shows no change
- **Null `types`:** too few changes name their kind, so print `Features and fixes: not readable, since most changes do not name their kind`

### Files and refusals

A result with nothing in it and a read that failed say different things.

- **No file close or past:** print `Close to the limit: none`
- **A file past the limit:** open the line with it, as `past the limit`, since it is the more urgent reading
- **A verb that refused:** print one line naming what could not be read and the cause, in place of the lines it feeds

## No verdict

State figures and no grade. More test lines than code is a fact about the project rather than a sign of quality, and the only comparison is with the project's own past.
