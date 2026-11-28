---
name: markdown-craft
description: Carries the format and structure rules for markdown, being headings, density limits, lists, code spans, punctuation, and file references, and runs the audit after an edit. Use before editing any `.md` file, or when asked "which characters are banned". Do NOT use for voice, which is `write-human`.
metadata:
  family: answer
---

# Markdown craft

Read the references below before a substantial markdown edit. Every rule in them is a fact a scan can settle, so do not work the banned characters from memory.

- `${CLAUDE_SKILL_DIR}/references/markdown.md`: headings, density, code spans, punctuation, and every other format rule
- `${CLAUDE_SKILL_DIR}/references/tables.md`: the four table limits and their fixes, read before writing a table or fixing a table finding

Run `canon markdown audit <path>` after the edit, and fix every ban and density finding it reports before moving on. Rewrite the sentence carrying a ban hit rather than swapping the token for a near-synonym, and fix a density finding by its shape rather than trimming characters.

A table cell past its cap and a list after a table gate where density does, and the row count and the wide token report without failing the run. Fix each the way `tables.md` gives for its limit.

## Routes

- Voice, rhythm, sentence construction, and information density: load `write-human`.
- A Mermaid fence or a figure: load `draw-figure`, since the audit skips every line inside a fence.
