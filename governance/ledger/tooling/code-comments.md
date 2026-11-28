---
title: Code comments rule ledger
description: Sources for governance/rules/tooling/code-comments.md, one row per bullet
---

# Code comments rule ledger

CI workflows and action files load this rule beside `config-comments`, since their `if:` conditions and steps are logic a comment explains. The field is software engineering practice for source comments, which has no spec. The authorities are the published style guides of large codebases, here Google's guides for Python, C++, TypeScript, JavaScript, and shell, read as practice from one large codebase rather than as a settlement of the field.

## Practice

| Bullet                             | Source                                                                                                                                                                                                                      | Read       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Load `canon:code-craft`, then scan | Decision: the skill's comments reference carries what a comment says, where it sits, and what it leaves out, and `canon comments scan` gates the limits, so the rule points at both. It beat a rule restating the reference | 2026-11-28 |

## Degradation vocabulary

| Bullet                         | Source                                                                                                                                                                                                                                                                                                                                                                                    | Read       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `TODO`, `FIXME`, `HACK`, `XXX` | House choice: each term marks deferred work or a known defect in a place no tracker query reaches. Google's guides depart, asking for a `TODO` with an owner or a bug link so it "can be searched to find out how to get more details" (Python guide). Google's guide governs Google's code rather than settling the field, so this rule keeps the ban and sends the work to the tracker. | 2026-10-18 |

## Declined

Every bullet the rewrite removed or reshaped, grouped by why.

### Merged or reworded

- Merged "Let comment density follow how much of a file's behavior is decided outside that file" into the density bullet as its reason. On its own it named no line a reviewer could check.
- Merged "State only what is true of the code as written" into the update bullet, which states the same requirement and adds when to meet it

### Owned by the code-craft skill

- Cut "give a comment on an internal declaration or a member a reason or a constraint, never a description its name and type already carry". `code-craft/references/comments.md` states it word for word, per groundwork 266.

### Cut for the rule-length intake, 2026-11-28

Each bullet below restated a skill the rule points at, or moved to one.

- Only a fact the code cannot carry and do not restate the line, cut because `code-craft`'s `comments.md` states both under `## What a comment says`.
- No comment on a self-describing function and contract not steps, cut because the same section of `comments.md` states both.
- No edit history and no date, hash, or issue, cut because `comments.md` states both under `## What it leaves out` and `canon comments scan` flags each.
- A file at 15% comment text, cut because `canon comments scan` gates the share and `comments.md` points at it.
- No person, ticket, or date in its place, moved into the history bullet in `comments.md`, which now names a person beside the date, commit, and issue.
- True as written, delete commented-out code, and no deferred work, moved to `comments.md` with their source rows.
- Report an unresolved skill, moved on 2026-11-28 to the `plugin` base rule, which states it once for every rule.
