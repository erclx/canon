---
title: Saved prompt reference
description: Shape rules for a skill whose body is a prompt the user would otherwise retype, run by slash command alone
---

# Saved prompt reference

Applies to a `skills/<name>/SKILL.md` whose body is one prompt the user types the skill's name to send. It holds wording a person repeats, never a procedure, and it changes when the user's ask does.

## Scope

Governs the flag, description, argument slot, and body of a saved prompt's `skills/<name>/SKILL.md`, and the requirement beside it.

Does not govern:

- A skill carrying steps, rules, or lookups: `skill.md`
- The frontmatter fields and their limits: `skill-frontmatter.md`
- The sections and caps of the `REQUIREMENT.md`: `skill-requirement.md`
- The voice and rhythm of the prompt: the `write-human` skill

## What a working saved prompt looks like

A saved prompt works when typing its name with an argument sends what the user would have typed by hand:

- Does the body read as the user's own ask, addressed to the session that receives it?
- Does the receiving session run the work from its own skills and instructions, with nothing restated here?
- Does the argument slot carry the one part that changes between uses?

A saved prompt failing these is non-conforming even when it satisfies every shape rule below.

## Whether it earns a folder

A saved prompt answers the creation test on wording rather than procedure. It earns its folder when the user retypes the same ask, nearly word for word, often enough that the retyping costs more than the file.

- Keep an ask the user types once or twice as typing, since a folder for it is a menu entry nobody returns to
- Move a prompt that starts needing steps, guards, or lookups to a regular skill, since keeping it here hides a procedure behind a shortcut's name

## Frontmatter

- `disable-model-invocation: true` (required): the description stays out of context, so the prompt costs nothing until typed
- `description` (required): one line saying what the prompt asks for, written as a menu entry the user scans rather than a trigger a model matches
- `argument-hint` (required when the body takes `$ARGUMENTS`): the part the user fills, in angle brackets, and quoted when it holds a colon, which YAML otherwise reads as a key
- `name` (required): a shared prefix such as `prompt-` groups saved prompts in the slash menu
  - A regular skill that only the user types may take the prefix too. It carries steps and guards, so it follows `skill.md` and nothing under `## Body` here.

The flag carries limits the body works within.

- Another skill cannot chain into a saved prompt, and a scheduled task cannot fire one as its prompt
- A saved prompt that starts a recurring task gives it a plain-text prompt, never its own name

## Body

- Write one or two paragraphs of the ask, in the user's voice, with no heading
- Place `$ARGUMENTS` where the changing part reads naturally in the sentence, or at the end when it is a free note
- Name the outcome the user wants back, and leave how to get it to the receiving session
- Carry no guards, numbered steps, file reads, or command lines, since each is a procedure and belongs in a skill
- Restate no runbook or brief another skill builds, since the copy drifts from the skill it duplicates

## Requirement

The `REQUIREMENT.md` beside it stays a few lines in the shape `skill-requirement.md` sets.

- Gap names the ask the user retypes and what retyping it costs
- Must names what the sent prompt asks the receiving session for
- Must not holds the prompt-only bound, being no steps, guards, or lookups in the body

## Template

```markdown
---
name: prompt-<what-it-asks>
description: <what the prompt asks for, as a menu entry>
argument-hint: <the part that changes between uses>
disable-model-invocation: true
---

<The ask in the user's voice, naming the outcome they want back.> $ARGUMENTS
```
