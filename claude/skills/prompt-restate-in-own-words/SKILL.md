---
name: prompt-restate-in-own-words
description: Have the agent say in its own words what it thinks I'm asking for, before it acts
argument-hint: '<optional: the part to restate>'
disable-model-invocation: true
metadata:
  family: parallel
---

Before you do anything else, tell me in your own words what you think I'm asking for: the goal, what you'd change, and what you'd leave alone. Then name what you're unsure about or assuming, and where your read might differ from mine. Keep it short, and don't act until I confirm. $ARGUMENTS
