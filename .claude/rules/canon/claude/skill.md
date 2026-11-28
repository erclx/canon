---
description: Route edits to a skill body or its requirement to the write-skill skill, and re-read a body edited this session
paths:
  - '.claude/skills/**/SKILL.md'
  - 'claude/skills/**/SKILL.md'
  - '.claude/skills/**/REQUIREMENT.md'
  - 'claude/skills/**/REQUIREMENT.md'
---

# Skill standards

## Skill files

- Load the `canon:write-skill` skill before a hand edit to a `SKILL.md` or a `REQUIREMENT.md`.
- Re-read a skill body this session edited before invoking that skill again. Revisit when Claude Code reloads an edited skill body.
- Do not read a resolved path in a held body as evidence the body is current.
