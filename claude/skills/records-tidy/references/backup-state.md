---
title: What the backup holds
description: How records-tidy tells whether the backup holds a design round, a video folder, or a stray folder, and the words its line takes
---

# What the backup holds

Read at Step 3 of `records-tidy`, once Step 1's push has answered. The operator picks on these words, so never print `backed up` from a guess.

For a design round, a video folder, or a stray folder, list the files the backup lacks. `<folder>` starts below `.canon/`, such as `board/landing-v2`:

```bash
git -C .canon --git-dir="$PWD/.canon/.records.git" --work-tree="$PWD/.canon" ls-files -o -- '<folder>'
```

| Reading                                                                          | The line reads           |
| -------------------------------------------------------------------------------- | ------------------------ |
| The last push succeeded, this prints nothing, and `skipped` names nothing inside | `backed up`              |
| The last push succeeded, and this prints files or `skipped` names some           | `not backed up: <files>` |
| The project has no backup                                                        | `no backup`              |
| The last push failed any other way                                               | `backup may be old`      |

A folder with a `.git` inside it reads `not backed up: <that clone>`, since the backup keeps only a pointer to a nested repository.
