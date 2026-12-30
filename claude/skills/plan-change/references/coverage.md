---
title: Plan coverage
description: How a planner matches each Review focus case to what handles it, and finds the pages still telling the old behavior for the Descriptions section
---

# Plan coverage

Applies to `plan-change` Step 3, once `## Files to touch` and `## Callers` are drafted and before the plan is written out. A plan can name a case it never handles, or miss a page that goes stale, and either one comes back as a review finding. The other sections stay in `${CLAUDE_SKILL_DIR}/references/plan.md`.

## Match each case to what handles it

Take the `## Review focus` cases one at a time and find what in this plan makes the case come out right. Read the entry or the wording again rather than trusting that it is covered.

| What handles the case                   | Write the bullet as                                                        |
| --------------------------------------- | -------------------------------------------------------------------------- |
| A file under `## Files to touch`        | `- <case>: <what must happen>, handled by` then the path in backticks      |
| Wording in a `## Verbatim` block        | `- <case>: <what must happen>, handled by` then the words in double quotes |
| Nothing, since the case changes nothing | `- <case>: none, <why nothing changes there>`                              |

The check reads everything after `handled by`, so put that part last in the bullet.

- Name the full path as the plan lists it, and only a file whose entry says it does this
- Quote words from inside the block's fence. A lead sentence can hold the line being replaced, so it settles nothing.
- Prefer the quote where the change is text a session or a person follows, since the words show whether the case is met

### When nothing handles a case

A case with no file and no wording behind it is an open decision, found while it is still cheap.

- Add the file entry or the step yourself when the plan's outcomes already decide what must happen
- Ask the operator when they do not, before the plan is written out, and settle the answer in the plan's files or wording
- Write it under `## Questions` as `needs your call` when no operator can be reached, and never drop the case to clear the report

## Find the pages telling the old behavior

A caller runs the changed thing. A description only tells a reader how it works, so a search for the command misses it. Search for the sentence that stops being true.

1. Write down what the project says today that this change makes false, one short phrase per fact.
2. Search every page for each phrase, with the synonyms a page would use. Include requirement files, templates, and the references beside a page already listed.
3. Record each phrase that found something, or would have, as a `Searched` bullet.
4. Give each page found an entry under `## Files to touch`, or a bullet here saying why it stays true.

### Pick the phrase

The phrase decides what the search can find.

- Take words that tell the old behavior, such as `leaves the rest alone`, and never a bare command name, which matches every page naming the command
- Keep it to a few words that sit together on the page, since the match is exact apart from case, backticks, and line breaks
- Write a second phrase where two pages word the same fact differently

### Write the section

`## Descriptions` sits after `## Callers`.

```markdown
## Descriptions

- Searched: "<phrase telling the old behavior>"
- `<page>`: here, <what changes in it>
- `<page or folder>`: none, <why it stays true>
```

- Leave out a page `## Files to touch` already lists, since its entry covers it
- Open every page under a folder before writing one bullet for the folder. A single "none" over a folder has hidden the one page that was wrong.
- Write `None identified.` when the plan changes a command or a skill and the search found no text describing it
- Leave the section out of a plan that changes no behavior a page describes, such as an internal refactor

## Read the report

`canon records validate plans feature-<slug>` reports both steps under `coverage`, beside each outside tool the plan gives no source for, and never in the exit.

| Entry                    | What to do                                                              |
| ------------------------ | ----------------------------------------------------------------------- |
| `case-unhandled`         | Name what handles the case, or settle it as above                       |
| `descriptions-missing`   | Run the search and write the section                                    |
| `description-unsearched` | Quote each `Searched` phrase, or say the search did not run without git |
| `description-unlisted`   | Open each page named, then list it or give it a bullet                  |
| `description-malformed`  | Give the bullet a path in backticks and a verdict with its reason       |
| `source-unstated`        | Open the tool's own docs and cite them, or write `none, <reason>`       |

The search reads the project's markdown pages, and skips changelogs and session records. It cannot tell whether a named file really handles a case, or whether a phrase was well picked, so a clean report still rests on the two steps above.

The source report reads which tools a plan names, never what it claims about them. Check each claim yourself, per `### Outside sources` in `${CLAUDE_SKILL_DIR}/references/procedure.md`.
