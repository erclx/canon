---
name: write-doc
description: Drafts one brand-new project document against the standard for its kind, being a `docs/` page, a context entry, a wiki page, or a README.md. Use when asked to "write a new docs page for X" or "write a README" where none exists. Do NOT use to sync an existing page, which is `docs-sync`.
metadata:
  family: generate
---

# Write doc

Drafts one brand-new project document end to end: resolve its kind, read the standard that kind answers to, check the catalog for a collision, place it, draft, confirm with the user, then write.

## Resolve the kind

Each kind has one standard and one reference. Load the reference for the resolved kind and no other, since every step below that differs by kind lives there.

- **docs** lands at a page under `docs/`. Standard `${CLAUDE_SKILL_DIR}/../docs-sync/references/docs.md`, reference `${CLAUDE_SKILL_DIR}/references/docs.md`.
- **context** lands at an entry under `canon/context/`. Standard `${CLAUDE_SKILL_DIR}/../context-sync/references/context.md`, reference `${CLAUDE_SKILL_DIR}/references/context.md`.
- **wiki** lands at a reference page on a subject owned outside this project. Standard `${CLAUDE_SKILL_DIR}/references/wiki.md`, reference `${CLAUDE_SKILL_DIR}/references/wiki-kind.md`.
- **readme** lands at a `README.md`, at the root or in a folder. Standard `${CLAUDE_SKILL_DIR}/../docs-sync/references/readme.md`, reference `${CLAUDE_SKILL_DIR}/references/readme.md`.

Resolve the kind from the request by the rules below.

- Read the kind off the destination the request names: a path, a folder, or the document's own name, such as "a context entry" or "a wiki page".
- Ask which kind when the request names no destination, offering the candidates the subject fits with the likeliest first
- Never default to `docs/` without saying so, since a subject documented in the wrong surface is invisible to the session that looks for it in the right one
- If no subject is given for any kind but readme, stop: `❌ No subject given. Name what this document should cover.`
- A README covers the project or the folder it sits in, so its subject is the target path

## Read

Read these in parallel, from the project root where a path is relative:

- The kind's standard from the kind list above: the reader the document serves, its frontmatter, its structure, and what it links out to rather than restates
- `${CLAUDE_SKILL_DIR}/../markdown-craft/references/markdown.md`: punctuation and formatting for all generated text
- The `write-human` skill: voice, rhythm, and sentence construction for all generated text
- The kind's reference from the kind list above

## Guards

Run the guards the reference states before placing or drafting anything. Each one stops toward the surface that owns the case, and a stop writes nothing.

## Placement

Settle the path and check the catalog for a collision the way the reference states. An exact-name check alone misses a document already covering the subject under another name, so check the titles and descriptions of the catalog the placement step already reads, and stop the same way on a match.

## Draft

- Draft against the kind's standard, keeping its template and its section order.
- Draft frontmatter where the standard requires it, then the body, following the reference for what the kind adds.
- Write for a reader with no source open. Omit an expected section with nothing to put in it rather than padding it.
- For a root README or a setup guide, run the claim check in `${CLAUDE_SKILL_DIR}/../ui-craft/references/page-copy.md` on the draft, and reword or cut each claim with no proof.

## Confirm

- Show the kind, the resolved path, whatever else the reference names for the preview, and the full drafted content before writing.
- List each claim beside the command, file, or count that proves it, for a root README or a setup guide
- Confirm with the user, and wait for that answer rather than treating the tool permission dialog as the gate
- The kind, the placement, and every detection the reference runs are judgment calls with no diff to preview them against, which is why the dialog cannot stand in

## Write

- Write the file at the confirmed path, creating the folder when it is absent unless the reference narrows that.
- Run `canon markdown audit <path>` and fix every ban, density, and reference shape finding until a re-run reports none. The whole file is this run's draft, so every finding is its own.
- Run `canon indexes regen <folder>` on the folder the reference names, so its `index.md` picks up the new document. Skip it where the reference says the kind keeps no catalog.

## Response format

### Preview

**Kind:** `<docs | context | wiki | readme>`
**Subject:** `<subject, or the target path for a README>`
**Placement:** `<path>`
<one line per preview field the reference names>
**Claims:** `<each claim beside its proof, for a root README or a setup guide only>`

```markdown
<drafted frontmatter and body>
```

### After confirmation

One line once the file is written and its audit reports nothing.

```plaintext
✅ Drafted: <path>
```
