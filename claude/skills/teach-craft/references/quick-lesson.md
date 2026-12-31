---
title: Quick lesson reference
description: Parts of a one-concept markdown lesson, its diagram, where the file goes under .canon/teach/, and the two index files that list it
---

# Quick lesson reference

Read this before writing a quick lesson, the short markdown file a learner gets for one concept. It is read in place of `pedagogy.md`, `lesson-craft.md`, and `presentation.md`, which serve a course.

Every rule here is house judgment, recorded in `adopted.md` beside this file.

## Parts

A quick lesson holds these parts in this order. Its length follows the concept.

| Part                  | Holds                                                    | When                      |
| --------------------- | -------------------------------------------------------- | ------------------------- |
| What you can do after | One sentence naming what the learner can now do          | When the concept needs it |
| The short version     | The whole idea in a few plain sentences                  | Always                    |
| One diagram           | The idea drawn, per `## The diagram` below               | Always                    |
| How it works          | The detail behind the short version, terms defined first | When the concept needs it |
| A real case           | One concrete case, each part tied back to the idea       | When the concept needs it |
| The common mistake    | The wrong idea in a learner's words, then why it fails   | When learners hold one    |
| Sources               | Each source read, linked, and what it backs              | Always                    |

The table fixes what the lesson holds, and these rules fix how it is written.

- Choose and explain the content by `explanation.md`, and skip the quiz and teach-back it plans for
- Mark a claim that rests on recall, where no source was reachable
- Add no quiz, teach-back, board frame, lesson kit, course map, or learning record

## The diagram

The rules for a diagram sit in `${CLAUDE_SKILL_DIR}/../draw-figure/references/mermaid.md`. Read it before drawing, for the kind that fits the idea, the layout, and the labels.

- Write the diagram as a plain Mermaid fence in the lesson, never as a rendered image, so the learner can still edit it
- Put a small comparison table in its place when the concept has nothing to draw

## Where the file goes

Write the lesson to `.canon/teach/<nn>-<subject>/<nn>-<concept>.md` at the main worktree root. From a linked worktree, resolve that root and route the write per `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md`, since a copy left in the worktree is deleted with it.

- Join the subject's folder when one exists, matched on the name after its number, and open a new one otherwise, even for a first lesson
- Name the folder and the file in kebab-case after a two-digit number, such as `02-git/01-worktrees.md`
- Take the next number after the highest already in that folder, starting at `01`, and never change a number once given
- Give the lesson a `title` and a `description` in its frontmatter, which its index line is built from
- Revise a lesson that already covers the concept rather than writing a second one beside it

### A path the learner names

Write the lesson at the path the learner names when they name one. Create no index there and run no regen, since that folder is theirs.

## The index files

`.canon/teach/index.md` lists the subjects, and `.canon/teach/<nn>-<subject>/index.md` lists that subject's lessons.

The command below leaves a subject with no `index.md` out of the list without an error, and fails when the index above is missing too. Create each missing one first, with this frontmatter and nothing under it, and leave one that exists as it is.

```markdown
---
title: <Lessons, or the subject's name>
subtitle: <one line on what the folder holds>
---
```

Then fill both from the lessons:

```bash
canon indexes regen --no-stage --root <main-root> <main-root>/.canon/teach <main-root>/.canon/teach/<nn>-<subject>
```

- Leave an older folder with no `index.md` alone unless this lesson joins it. It stays out of the list, which is expected.
- Report a file the command names as broken when this lesson did not write it, and leave that file unchanged
- Never stage or commit the lesson or its indexes, since `.canon/` stays out of git

## Before handing over

Check each line, then report the lesson's path from the project root.

- The lesson holds the short version, one diagram or the table standing in for it, and its sources.
- It holds no quiz, and nothing was written to a board or a learning record.
- Both indexes list it, being the lesson in its subject's index and the subject in the one above, unless the learner named the path.
