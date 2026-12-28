---
title: Onboarding to a domain
description: The context lookup, the safe run form per surface kind, and the not-run record a planner takes before reading code
---

# Onboarding to a domain

Applies to the first two reads of `plan-change` Step 1 and Step 2, taken ahead of the source. They go cheapest first, being the context entry, then one run of the existing thing, then the code. A plan starting from the source alone inherits whatever the running code gets wrong.

## Read the context entry

- Run `canon indexes list --json canon/context` and read the entries whose title or description matches the domain, rather than walking the folder
- Report none and continue to the run when the project has no `canon/context/` folder or no entry matches
- Treat an entry as a claim about the code, to be confirmed by the run

### Record what the entry settled

`canon records validate plans` requires `## Context read` wherever the project carries a context folder, and reports a cited entry that resolves to no file.

- Write each entry read as a bullet under `## Context read`, its path in a code span before a colon and what it settled after
- Read an entry whole before listing it, since a search for one word is not a read. Leave out a page only searched, which the check's `unread` report names.
- Write `None identified.` when no entry matched, so the section reads as considered
- List a `docs/` page the change alters for a user too, with what it promises, though the section never requires one

## Run the existing thing once

When the feature changes a verb, a route, or a rendered surface that already exists, run it once in a form that writes nothing. Record the command and what it showed.

| Surface kind     | Safe form                                                                    |
| ---------------- | ---------------------------------------------------------------------------- |
| CLI verb         | its read verb, or the `--check` or `--dry-run` form, with `--help` for flags |
| Route or API     | one read request against a running instance                                  |
| Rendered surface | a capture against a running preview                                          |
| Anything else    | the project's own read command, or a sandbox scenario                        |

Three rules hold across every kind:

- Write nothing into the planned tree beyond the plan, so never run a form that writes there. The exceptions are the scratch, board, and outside-repository writes below.
- Send a verb with no read form to a sandbox scenario or a temporary copy, and name which
- Skip the step for a feature touching nothing that runs, such as prose or a config seed

## Place the run and its output

A checkout is often shared with sessions building other branches, so where a run happens matters as much as what it runs.

- Keep a read-only run in the checkout and never switch its branch, since a switch changes the files under every other session reading it
- Serve a preview on a free port only when it writes nothing, and run one that builds from a temporary copy, since a build leaves caches and output under the checkout
- Send a file only this session looks at, such as a capture or a dump, to a scratch topic slug under the scratch rule, which owns the path and the reserved slugs
- Draw a set the operator picks from through `canon:design-pick` rather than in scratch, per `### A question settled by looking` in `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`
- Put an own-project fixture or headless session outside the repository, since a tool that walks up to a project root measures the enclosing repository

Keep the plan's own text as the record of what a run showed, since scratch is gitignored and no later session reads it

### Name the binary a run measured

A run against the toolkit itself can reach the installed binary or the checkout's own build, and the two answer differently once the branch has moved. State which one ran, with its version or path, beside the command in `## Current behavior`.

## Record a run that did not happen

Write the surface as not run with the reason, such as a broken build, a preview that will not start, or a verb with no read form that no sandbox scenario or temporary copy can reach. A skipped run with no record reads the same as one nobody considered.

Step 3 writes each run, or its not-run reason, into `## Current behavior`.
