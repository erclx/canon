---
title: Config comments rule ledger
description: Sources for governance/rules/tooling/config-comments.md, one row per bullet
---

# Config comments rule ledger

The field is comment style in configuration files. Neither the YAML spec nor the JSON-with-comments convention takes a side on what a comment says, and no published style guide covers config files the way Google's guides cover source. So every kept bullet stands on a house-choice row naming its bug class.

## Comments

| Bullet                  | Source                                                                                                                                                                                                                       | Read       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Load `canon:code-craft` | Decision: the skill's comments reference covers a `#` block in a config file, and `canon comments scan` gates the three-line limit, so the rule points at both. It beat a second copy of the comment floors for config files | 2026-11-28 |

## Declined

Every bullet the rewrite removed, grouped by why.

### A convention Claude follows unprompted

- Cut "Match the comment density of the surrounding file", since the Claude Code system prompt already tells the model to match the surrounding code's comment density

### Cut without a source or a bug class

- Cut "Keep each comment to one short line", since comment length is taste and no reviewer could point at a defect a two-line comment causes
- Cut "Prefer a one-word category label over a sentence for a group header", as taste with no bug class

### Cut for the rule-length intake, 2026-11-28

Each bullet below restated a skill the rule points at, or moved to one.

- What a key does or accepts, not its name, moved to `code-craft`'s `comments.md` with its source row.
- A block of at most 3 text lines, cut because `comments.md` states the limit for a `#` block and the scan gates it.
- True of the key and no date, hash, issue, or TODO, cut because `comments.md` and the degradation vocabulary state both for every comment.
