---
name: docs-sync
description: Rewrites stale `README.md` and `docs/*.md` sections based on changes since main. Use before staging, or when asked to "sync the public docs" or "update the README". Do NOT use for the context entries, which `context-sync` owns, the task board, or changelog and `CLAUDE.md` updates.
metadata:
  family: ship
---

# Docs sync

Read these files in parallel:

- `${CLAUDE_SKILL_DIR}/../markdown-craft/references/markdown.md`: punctuation and formatting for all generated text
- The `write-human` skill: voice, rhythm, and sentence construction for all generated text
- `${CLAUDE_SKILL_DIR}/references/readme.md`: README structure, required sections, and content rules, with `readme-message.md` beside it for a root README's message and sections
- `${CLAUDE_SKILL_DIR}/references/docs.md`: the reader a page under `docs/` serves, its frontmatter, structure, and what it links out rather than carrying
- `${CLAUDE_SKILL_DIR}/references/placement.md`: the triggers that let a sync create a page or a heading, the default that creates nothing, and the split steps

## Diff baseline

Resolve the base ref once and reuse it in Context and in Guards:

```bash
git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main 2>/dev/null
```

Prefer `origin/main` over local `main`. On `main` itself the local ref resolves to HEAD, so every committed change drops out of the set and the skill reports nothing to sync rather than admitting it cannot see the work.

The baseline is unusable in two cases:

- No merge base resolves against either ref.
- The base equals HEAD, whichever ref resolved it. Nothing is committed ahead of the base to compare against. This is the ordinary shape on `main`, and on a feature branch before its first commit.

An unusable baseline costs only the committed half. `git diff --cached <base>` degrades to the staged set and `git status --short` still reports the working tree, so both reads stay at this skill's own scope.

Say so in the preview with `⚠ Baseline unusable. Synced against the uncommitted set only.` The base ref is the only thing this change touches, and the `--cached` scope stays.

## Context

Run these commands in parallel:

- `git diff --cached <base> -- . ':(exclude)*.lock' ':(exclude)*-lock.json' 2>/dev/null || echo "NO_DIFF"`
- `git diff --cached --name-only <base> 2>/dev/null || echo "NO_FILES"`
- `git status --short 2>/dev/null || echo "NO_STATUS"`

## Guards

- If `git diff --cached <base>` output is empty and `git status --short` output is empty, stop: `❌ No changes since main. Nothing to sync.`
- Skip that stop when the user asked for a README rewrite, which reads the README whole rather than the diff
- Resolve the base ref first, since a guard reading bare local `main` stops the skill on `main` before it reaches the corrected read

## Discovery

Discover docs dynamically. Do not hardcode paths:

- Glob `README.md` at project root
- Glob `docs/**/*.md`

Read each discovered file in parallel.

## Analysis

For each discovered doc, classify as one of:

- `stale`: the diff changes something a caller sees in what the doc describes, being a flag, the output, a refusal, or how commands chain
- `departed`: the doc records a deliberate contract and the diff broke it
- `unrelated`: no overlap between diff and doc content, or the diff changes only internals a caller never sees

The split between `stale` and `departed` is whether the doc was describing or promising. A doc that trailed the code is `stale`. A doc stating a contract the code was meant to keep is `departed`, and rewriting it to match the diff would record the regression as the contract.

Classify at the section level, not the file level. A doc edited earlier in the session can still be partially stale. For each diff surface, verify the corresponding section is synced.

## Placement

Place each surface the diff adds before rewriting any line, per `${CLAUDE_SKILL_DIR}/references/placement.md`. Take the first trigger row that fires for each surface, and run the nearest-page search for a new name rather than picking a page by judgment.

- Create nothing when no row fires. The default rewrites stale lines in place, and a new flag or output field never earns a page.
- Report a name the search places nowhere as unplaced, and write nothing for it
- Split only a page or an H2 this run writes into, and only from an audit finding, so the H2 split runs in the audit below. A page the diff does not reach stays as it is.
- Placement runs ahead of the rewrite and never replaces it. A `departed` section stays unwritten wherever the surface it covers lands.

## Action

Rewrite only the stale sections, and write each page or heading Placement created. Do not touch sections unrelated to the diff, bar a rewrite the user asked for.

- Write the updated file immediately after the preview. Claude Code's tool permission dialog is the confirmation gate, so do not wait for user input. A rewrite is the exception below.
- Never rewrite a `departed` section. Leave it as written and report it as a finding, since the repair belongs in the code rather than in the prose.

### Prove each claim

Before keeping an edit to a root README or a setup guide, run the claim check in `${CLAUDE_SKILL_DIR}/../ui-craft/references/page-copy.md`. It covers the claims this run adds or changes, so an edit adding none owes nothing.

- Set each claim beside the command, file, or count that proves it, and reword one with none to what is known
- List each claim and its proof in the summary, with any claim that was reworded
- Report an unchanged line you know is false, and leave it as written

### Show a rewrite first

A rewrite gives a README new wording beyond the facts the diff changed, in its opening or in several sections. Correcting stale facts is a sync however many sections it touches, and it is written at once.

1. Show the current text.
2. Say what is wrong with it.
3. Show the new text, with each claim beside its proof.
4. Show old beside new, per `${CLAUDE_SKILL_DIR}/../design-pick/references/compare-frame.md`.
5. Wait for the yes, then edit the file.

With nobody there to answer, such as a dispatched ship run, correct the stale facts alone and report the rewrite as owed.

## Audit

Run `canon markdown audit <path>` over every page this run rewrote, created, or moved, and fix each ban, density, and reference shape finding it reports per the markdown standard and the docs reference read above.

- Fix a finding inside a section this run rewrote or a page it created, then re-run the audit on that page until it reports none there
- Split rather than fix a bullet-run or ceiling finding on a page this run wrote into, per the split steps in `${CLAUDE_SKILL_DIR}/references/placement.md`, then fix the new page in place
- Report a finding in a section the diff does not reach as an audit line in the summary, since the rule above leaves that section as it is
- Report a refusal or a missing subcommand as an audit line and continue

## Response format

### Preview

**Changes since main:** `<n>` files
**Docs discovered:** `<list>`

| Doc         | Status    | Action |
| ----------- | --------- | ------ |
| README.md   | stale     | update |
| docs/cli.md | departed  | report |
| docs/api.md | unrelated | skip   |
| docs/run.md | created   | create |

After outputting the preview, write all stale updates and placements immediately. A README rewrite waits for its yes.

### Summary

One line per file, using the same relative path format as the preview table (e.g. `README.md`, `docs/api.md`):

```plaintext
✅ Updated: <relative-path>
⏭️  Skipped: <relative-path>
⚠️ Departed: <relative-path> records <the contract>, and the diff <what it did>. Left unwritten.
🆕 Created: <relative-path>, by the <trigger> row
🔀 Moved: <old-path> to <new-path>
⚠️ Unplaced: <name>, no page names <parent>. Nothing written.
⚠️ Past limit: <relative-path>, <limit>. Left unsplit, since <the diff does not reach it, or no H2 this run wrote into is left>.
⚠️ Audit: <relative-path>, <finding>
🔎 Claim: <relative-path>, <claim>, proven by <command, file, or count>
✏️ Reworded: <relative-path>, <old claim> to <new claim>, since <what the check found>
⚠️ False: <relative-path>, <unchanged line>, since <what the check found>. Left as written.
⚠️ Rewrite owed: <relative-path>, <what is wrong>. Nobody was there to say yes.
```

Name every created and moved path, since another branch may cite the old one.
