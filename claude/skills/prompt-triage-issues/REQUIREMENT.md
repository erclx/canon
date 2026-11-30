---
name: prompt-triage-issues
description: Why the issue triage launch is a saved prompt, and the prompt-only bound it keeps
---

# Prompt triage issues requirement

## Gap

Without this prompt, a user dictates the same paragraph to the orchestrator each time they want a repository's open issues triaged, and the wording drifts between launches.

## Must

- The sent prompt asks the orchestrator for a talk planner that files the open issues, walks the items with the user, and plans each promoted one
- The planner's reply carries each promoted row's title, origin, surface, and plan path

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill
- Restate the brief the orchestrator's own runbook builds

## Out of scope

- Filing and measuring the issues, which `issue-triage` owns
