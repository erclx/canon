---
name: prompt-triage-feedback
description: Why the feedback triage launch is a saved prompt, and the prompt-only bound it keeps
---

# Prompt triage feedback requirement

## Gap

Without this prompt, the operator dictates the same paragraph to the orchestrator each time they want the open feedback issues triaged, and the wording drifts between launches.

## Must

- The sent prompt asks the orchestrator for a talk planner that files the open feedback issues, walks the items with the operator, and plans each promoted one
- The planner's reply carries each promoted row's title, origin, surface, and plan path

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill
- Restate the brief the orchestrator's own runbook builds

## Out of scope

- Filing and triaging the issues, which `internal-feedback-triage` owns
