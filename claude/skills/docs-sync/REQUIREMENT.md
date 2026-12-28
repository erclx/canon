---
name: docs-sync
description: Scope boundary for consumer-facing prose against the agent-facing docs the ship chain syncs beside it
---

# Docs sync requirement

## Gap

A rename or a dropped flag ships with the README still describing the old surface, and no test reads prose. Rewriting whole files churns sections the change never reached. A doc edited earlier in the session passes file-level classification while a later change leaves a section stale.

"Sync the docs" names either corpus, so a bare description takes a request meant for its sibling. A diff resolved against a bare local ref equals HEAD on `main`, so the skill reports nothing to sync and reads as clean. A hardcoded doc list misses a file added later.

### Where a new surface lands

A sync with no step that creates a page lands every feature on the nearest existing one, until a few pages cover a whole product and one section runs dozens of bullets. Left to judgment, two sessions place one new name on two pages.

### A README nobody checked

A README drifts from the landing page and promises what the product does not do, since a sync compares it with the diff and never with the page or the code. A rewrite lands before the operator has seen what it replaces.

## Must

- Name the corpus in every trigger phrase
- Resolve one merge base, prefer the remote ref, reuse it wherever the diff is read, and say so when the baseline degrades rather than reporting a clean pass
- Discover the doc set by glob at run time, and classify and rewrite at section level
- Mark a section stale only when the diff changes what a caller sees, and write right after the preview, bar a README rewrite
- Place each new surface before rewriting, creating a page or heading only when a closed list's trigger fires, finding the nearest page by a search, and naming each created or moved path

### A README's promises

A reader decides on these lines, so each one is proved and a new version is agreed.

- Set each claim a README or setup guide edit adds or changes beside what proves it, and reword one with no proof
- Show a README rewrite as old beside new and wait for a yes, and leave it owed when nobody can answer

## Must not

- Touch a section the change does not reach, bar a README rewrite the user asked for
- Rewrite a doc to match the diff when the doc records an intent the diff departed from
- Read docs when there is no committed or working-tree change, bar the same rewrite
- Split a page or an H2 the run is not writing into

## Out of scope

- The context entries, which `context-sync` owns, and the task board, which `task-complete` owns
- The requirements record, which `document-health` owns
- `CLAUDE.md` and the installed seed docs, which an operator reconciles by hand
- Changelog entries, which release tooling generates
- Whether the prose conforms to its standards, which `canon markdown audit` reports
