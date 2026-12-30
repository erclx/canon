---
name: prompt-draw
description: Ask for one considered drawing on this project's design board, with a link that opens
argument-hint: <what to see>
disable-model-invocation: true
metadata:
  family: generate
---

Draw this for me on this project's design board: $ARGUMENTS

Draw one version, as well as you can, using canon:design-taste, and canon:ui-craft if it's a screen people would use. Put it in the project we're working in, or in a new one named for what it shows. If it's there to explain something, put a new project under `Teach`. Group what belongs together in named sections.

- Find our board, or start one if there's none, the way `${CLAUDE_SKILL_DIR}/../design-pick/references/board.md` says.
- Look at it in light and dark and fix what's off before you show me.
- Then give me a link you've checked opens on my computer, and say in a line or two what I'm looking at.
- If this is really a choice between looks, say so and point me to canon:design-pick.
