---
name: prompt-restate-in-own-words
description: Why the restate-before-acting ask is a saved prompt, and the prompt-only bound it keeps
---

# Prompt restate in own words requirement

## Gap

Without this prompt, a user who wants the agent to check its reading of a request before acting retypes the same ask, and an agent left unasked acts on a misread it never surfaced.

## Must

- The sent prompt asks the agent to restate the goal, what it would change, and what it would leave alone
- It asks the agent to name its assumptions and to wait for confirmation before acting

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill
