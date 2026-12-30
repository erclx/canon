---
title: CLAUDE.md reference
description: The test a line passes to stay in CLAUDE.md, what always stays, where every other line goes, what else loads in every session, and the check to run after an edit
---

# CLAUDE.md reference

Applies to `CLAUDE.md` at the project root. Every session reads the whole file before its first message, so each line costs every task, including the ones it has nothing to do with.

## Contents

- [Scope](#scope)
- [The test for a line](#the-test-for-a-line)
- [What stays](#what-stays)
- [Where the rest goes](#where-the-rest-goes)
- [What loads in every session](#what-loads-in-every-session)
- [Length](#length)
- [After an edit](#after-an-edit)
- [Template](#template)

## Scope

Governs `CLAUDE.md` at the project root: which lines it holds, where the others go, and its length.

Does not govern:

- The shape, content, and folder of a rule a line moves into: `rule.md`
- The shape of a context entry: `../context-sync/references/context.md`
- Punctuation and formatting: `../markdown-craft/references/markdown.md`

## The test for a line

Ask one question of each line. Would most sessions in this project get something wrong without it?

- Keep the line on a yes, and name the mistake it prevents before you write it
- Move the line when only one kind of task needs it, to the place the table under `## Where the rest goes` names
- Cut the line when a session can read the same fact off the code, such as a folder list or the framework in use

A file holding a line that fails this test is non-conforming, however short the file is.

## What stays

These pass the test in nearly every project.

- The commands that check the work, being tests, types, and lint. Shipping runs what this file names, so never move or trim them.
- One or two lines on what the project is
- Behavior every task needs that a session would not guess, such as a package manager or a branch to leave alone
- The imports of the project's own records, such as `@canon/REQUIREMENTS.md`
- A folder whose name misleads or hides something, such as `store/` holding shop listings rather than state

When the file names no check command, add one before trimming anything else. Read the project's scripts for the name, and ask when none of them checks the work.

## Where the rest goes

Move a line whole and delete it here, so the fact keeps one home.

| Line                                            | Goes to                                                |
| ----------------------------------------------- | ------------------------------------------------------ |
| A convention for one kind of file               | A rule with `paths:`, shaped by `rule.md`              |
| A command only one kind of task needs           | The entry for that task under `canon/context/`         |
| How a part of the project works, and its traps  | The entry for that part under `canon/context/`         |
| Steps for a job done now and then               | A skill under `.claude/skills/`                        |
| Goals, limits, and what the project will not do | `canon/REQUIREMENTS.md`                                |
| Something that must happen every time           | A hook, or a permission rule                           |
| A preference of one person or one machine       | `CLAUDE.local.md`, or the user's `~/.claude/CLAUDE.md` |
| A folder whose name already explains it         | Nowhere, so cut it                                     |

Read the place a line is going first. When the fact is there already, cut the line here rather than writing it twice.

## What loads in every session

Moving a line saves nothing when its new home loads as often as this file does. Three things load at the start of every session.

- `CLAUDE.md` itself
- Each file it imports with `@`, whole
- Each rule with no `paths:`, or with an empty list

A rule with no `paths:` is right when the convention is about conduct rather than a kind of file, such as where records go. Keep it as a rule then, and expect no saving. `canon gov audit` names each project rule that loads this way with its word count.

## Length

`canon claude audit` warns past 400 words. The number asks for a second read and never sets a target.

- Move or cut whole lines that fail the test, longest section first
- Never squeeze a useful line to reach the number, since a clipped line stops preventing its mistake
- Leave a file past 400 words alone when every line passes

## After an edit

Run `canon claude audit` from the project root. It exits 0 on a finding, so read what it prints.

- A length warning sends you back to `## Length`
- A missing script or path is renamed or removed here, after a look at whether it moved. A line saying not to use something that is gone can go too.
- Scripts read as unread with no `package.json`, so check those commands by hand
- Say the check did not run when `canon` does not resolve, rather than calling the file clean

## Template

```markdown
# <Project name>

<One or two lines on what the project is.>

## Context

@canon/REQUIREMENTS.md
@canon/context/index.md

## Behavior

- <what every task needs and a session would not guess>

## Commands

- Run `<check command>` to verify before a push.

## Key paths

- `<folder>/`: <what its name misleads about or hides>
```
