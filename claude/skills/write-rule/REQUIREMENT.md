---
name: write-rule
description: Why a project-local rule needs a subdir, a slug free in it, and a scope key that decides when it fires
---

# Write rule requirement

## Gap

Without this skill, a project rule is written into the rules folder under a name already taken, or one a shipped rule claims later and overwrites. Writing under `.claude/rules/project/` closes that by location, leaving only a slug taken in the same subdir to check.

The subdir gets picked by feel, so a UI copy rule loads on every session. The scope key fails both ways, and a body written from memory drifts from the rule standard's shape. A rule restating what canon ships duplicates it, and one committed unseen lands before the operator read it.

### Lines in `CLAUDE.md`

`CLAUDE.md` fills up the same way. Nothing says what earns a line there, so conventions, folder lists, and one task's commands pile up in the file every session reads.

## Must

- Resolve what the rule enforces and where it applies, asking only for what the request leaves missing, and stop when it names no behavior
- Write under `.claude/rules/project/` in a subdir picked from the topic, with a slug no rule in that subdir uses, and propose a narrower slug when it is taken
- Read the rule standard before writing, then hold the body to its shape limits and content test and run every bullet through its checklist before reporting
- Emit the path scope for a path-scoped rule and omit the key for an always-on one, say when the rule loads, then write and show the diff, leaving the commit to the operator's OK
- Check what canon ships and the installed skills for one already covering the topic and point the rule at it, and tell the user to cite a source in the commit when the rule claims outside practice

### An edit to `CLAUDE.md`

Hold each line to one test, keep the check commands there, and name the place every other line goes. The file has no folder or slug to pick, so an edit skips those steps.

## Must not

- Install or sync a toolkit source rule, which `internal-governance` owns
- Work the body shape or the frontmatter from memory
- Overwrite a project rule already holding the slug
- Write more than one topic into a single rule

## Out of scope

- The install and sync path of a toolkit source rule, which `internal-governance` owns
- Installing the rules the toolkit ships, which `target-setup` owns
