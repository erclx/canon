---
title: Rename merge
description: How target-update merges the shipped rule into a customized one that a renamed rule moves onto, instead of restoring the project's file whole
---

# Merge a rename into a customized rule

Step 5 of `target-update`. The session reads this file when a `renamed` entry's notice names a rule the report also lists as `customized`.

The sync deletes the renamed rule and writes its text into the shipped copy of the customized one. Restoring the project's old file whole drops that text, so the project ends with neither rule.

- Keep the shipped file the sync wrote, and never run `git restore` on it
- Add back each line the project wrote, read from the lines `git diff -- <rel>` removes
- Read `git log -p -- <rel>` for who wrote a removed line, since some are older toolkit lines the new copy replaced. Ask the operator about one the history does not settle.
- Leave out a removed line the shipped file now states in other words

Report the file as merged rather than kept, listing the lines carried over.
