---
title: Whole products and live pages
description: The list written before a large prototype is built, covering the feature list of a whole product, the list of what a live page already does, and how both are confirmed, built, and checked
---

# Whole products and live pages

Read when the operator takes the whole product in the offer, or when the page being prototyped is already live. Both fail the same way. Something nobody listed is missing, the operator finds it, and the page is rebuilt around it.

## The list

Write it in `features.md` beside `page.html`, one line per thing a person can do or see, and write it before any of the page.

- Say what the person does and what happens, such as `Presses Copy, and the button reads Copied for a moment`
- Group the lines by screen, or by section on a page
- Mark each line `built`, `later`, or `dropped`, and add the version that built it
- Check the list with the operator before building, and build nothing that is not on it

## A whole product

Take the features from the requirements record, the picked frames, and what the operator has said, and name the source of any that only one of them holds.

1. Ask which features the prototype holds as one choice, the suggested set first with what it leaves out, per `### Answers that go together` in `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`.
2. Build one screen at a time, starting with the one the primary feature opens on.
3. Publish each screen when it passes its check, so the operator uses the first while the next is built.
4. Let a control whose feature is marked `later` say `Not in this prototype`, as `## Scope` in `prototype.md` states.

A part no picked frame shows is a new look, so it takes the look test in `versions.md` beside this file before it is built.

## A live page

Use the live page before listing it, since its source shows what it contains and seldom what it does. Drive it through `canon browser` at each width the prototype takes, from the scratch folder `## Check` in `prototype.md` names.

| Look for         | Such as                                                              |
| ---------------- | -------------------------------------------------------------------- |
| What stays put   | A fixed header, and a line or shadow it gains once the page scrolls  |
| What follows you | The marker on the section being read, at the top and at the very end |
| What opens       | The menu on a small screen, and every way it closes                  |
| What answers     | Copy buttons, tabs, forms, and what each says when it fails          |
| What moves       | An animation, when it starts, and what it does under reduced motion  |
| What is kept     | The theme across a reload, and the place in the page after Back      |

Then settle the list with the operator before building from it.

- Show the operator the list, and ask which lines the new design drops. Never drop one silently.
- Build every line that is not dropped into the first version, so the first thing the operator opens does what the live page does
- Drive each `built` line in the whole check, on the prototype and by the words of the list
