---
title: Scratch rule ledger
description: Decisions behind governance/rules/canon/scratch.md, one row per bullet
---

# Scratch rule ledger

The rule is a core rule, so every row is a house choice rather than a citation. This ledger was written on 2026-12-28, when the last bullet was added, so the older rows carry the reason their own text gives.

## Temporary files

| Bullet                                   | Source                                                                                                                                                                                                                       | Read       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| One folder per topic under `.canon/tmp/` | House choice: a flat file name carries no topic folder, so one topic's files scatter and cannot be read or cleared as a set. It beat a flat `<slug>-<file>.md`                                                               | Unknown    |
| Never take a reserved slug               | House choice: tools write into those five folders, so a topic using the name mixes with their files and is aged by their rules. It beat leaving a collision to be noticed                                                    | Unknown    |
| Main root only when a skill says so      | House choice: scratch at the main root is shared by every session, so two sessions on one slug overwrite each other. It beat writing at the main root by default                                                             | Unknown    |
| Keep a record's file with the record     | House choice: `canon records prune-tmp` deletes old scratch and `canon records push` never backs it up, so a record pointing there loses its evidence. It beat relying on the held list, which only markdown citations reach | 2026-12-28 |
