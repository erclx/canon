---
name: prompt-simplest-solution
description: Why the smallest-sufficient-change ask is a saved prompt, and the prompt-only bound it keeps
---

# Prompt simplest solution requirement

## Gap

Without this prompt, a user who wants the smallest change that still solves the problem retypes the same ask, and an agent left unasked reaches for the most complete solution.

## Must

- The sent prompt asks the agent to list what a solution must achieve, then give the simplest change meeting all of it
- It asks the agent to name what the change leaves out and the smallest addition when a must-have is missed

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill

## Out of scope

- How to shape code once the change is chosen, which `code-craft` owns
