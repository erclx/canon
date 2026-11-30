---
name: prompt-simplest-solution
description: Ask for the smallest change that fully solves the problem, without over-engineering
argument-hint: '<optional: the problem, if not the current one>'
disable-model-invocation: true
metadata:
  family: parallel
---

First list, in a few bullets, what a solution must achieve to count as done. Then give me the simplest change that meets every one of them, not the most complete one. Name what it deliberately leaves out and what would make that worth adding later.

If the simplest version misses a must-have, say so and give the smallest addition that closes the gap. $ARGUMENTS
