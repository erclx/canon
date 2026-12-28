---
title: Markdown audit
description: Running the markdown audit over any path, each finding with whether it gates, the density and table limits, the advisory measures, the exit codes, and where the audit runs
kind: reference
---

# Markdown audit

`canon markdown audit [path...]` reports any markdown file against the `markdown-craft` skill's `markdown.md`. It resolves no folder and needs no `index.md`, so `.claude/rules/` and `governance/` are in reach. Folder-shaped findings belong to `canon context audit`, in `context-audit.md`.

```bash
canon markdown audit
canon markdown audit --json
canon markdown audit --explain docs/
canon markdown audit .claude/rules governance
canon markdown audit docs/agents/install-and-sync.md
canon markdown audit 'docs/**/*.md'
```

An argument is a file, a directory, or a glob, taken against the corpus git lists. A bare run measures every tracked or untracked-and-not-ignored file. An explicit file is taken as given, so a gitignored draft can be measured, and an argument matching nothing is named under `Scope`.

## Output

The ban set and checkpoints ship in `src/markdown/bans.ts` and `src/markdown/structure.ts`. `markdown.md` states each rule and the `write-human` skill states the cadence numbers, so move a number in both places in one change.

| Finding         | Reports                                                                                                               | Gates             |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Bans            | The two characters `markdown.md` bans, outside frontmatter, fences, spans, links, and character references            | Always            |
| Links           | A relative link resolving to nothing on disk                                                                          | Always            |
| Density         | The six limits and two table limits below, under `density`                                                            | On a gated prefix |
| Reference shape | A `kind: reference` page breaking its shape, under `referenceShape`                                                   | On a gated prefix |
| Tables          | The row count and wide token limits below, under `tables`                                                             | Never             |
| Colons          | A colon followed by more text in a prose line, under `colons`, skipping one-line tag attributes but `alt` and `title` | Never             |
| Heading case    | A capital after the first word of a heading or `title`, under `headingCase`                                           | Never             |

A page marked `kind: reference` holds its opening, then `Output`, `Refusals`, and `See also` as H2s, each at most once and in that order. It takes no H3 and no table headed `Flag` or `Option`. An unmarked page is never measured.

Tables take the four limits in the `markdown-craft` skill's `tables.md`, on the density paths but never `CLAUDE.md`, whose Key paths take the run and H3 limits alone.

- A cell past 120 visible characters reports as `table-cell` and a list after a table as `table-then-list`, both under `density`
- More than 8 body rows reports as `table-rows` and a code span with a run past 30 characters as `table-token`, both under `tables` and neither setting the exit code

| Density limit       | Finding                                                    |
| ------------------- | ---------------------------------------------------------- |
| Paragraph length    | A prose paragraph past 350 characters                      |
| Paragraphs in a row | More than 2 paragraphs with nothing else between them      |
| Bullet length       | A bullet past 200 characters, a nested one on its own      |
| Bullets in a row    | More than 5 plain top-level bullets                        |
| Heading depth       | Any heading past H3                                        |
| H3 opening          | An H3 whose first block is neither a paragraph nor a table |
| Table cell          | A table cell past 120 visible characters                   |
| List after table    | A list as the block directly after a table                 |

Five notes fix how the limits count and where they apply.

- A paragraph under a list item counts toward that bullet, never as a paragraph
- A table, fence, list, heading, or bold section marker ends a run of paragraphs
- A run whose every item opens with a bold label or a link is exempt, and numbered items never count
- Only context entries, docs, skills, tooling seeds and references, the wiki, `README.md`, and `CONTRIBUTING.md` take a finding, plus `CLAUDE.md` Key paths on two limits and the design index on one
- A requirement gates only once the gated list below names its own file, never through its skill's prefix and never on a bullet run alone

| Root              | A density or reference shape finding gates                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| Canon's checkout  | Under a `GATED_PATHS` prefix in `src/markdown/scope.ts`, and a bullet run on every density path above      |
| Any other project | Under a prefix `canon/config/markdown.toml` lists, a bullet run included. With no such file nothing gates. |

A project's list grows through `canon markdown gated add <prefix>`, which appends a folder only once it carries no finding, and `canon init` starts a new project with every root that passes already listed. A config that does not parse refuses the audit with its path named.

Five measures report and never set the exit code on their own.

| Measure    | Reports                                                                              | Gate or report                         |
| ---------- | ------------------------------------------------------------------------------------ | -------------------------------------- |
| Bullets    | A bullet past 200 characters                                                         | Gates through the density length       |
| Paragraphs | A paragraph past 4 sentences or 350 characters                                       | Gates through the density length       |
| Cadence    | 3 or more sentences with a spread of 5 words or under, or a word opening more than 2 | Reports                                |
| Depth      | A run past about 40 rendered lines at 80 columns                                     | Reports                                |
| Length     | Past 200 rendered lines under `docs/` or 300 elsewhere, unless `canon-length-exempt` | Reports, and the gate owns the verdict |

A run prints each section carrying a finding, as a count and one line per place, and nothing for a section without one. `--explain` prints every section, what it measures, how to fix a finding, and the cadence figures, which report no finding and so never show on a bare run.

Every run without `--json` that measures ends on one closing line on stderr, and a clean file prints that line alone. A failing run names each check that failed it with its finding count, and a passing one names the sections that reported without failing. Under `--json` the failing line still prints and the passing one does not.

- The `--json` record carries it as `verdict`, holding `failing` as check and count pairs and `reporting` as section names
- A refused run and an empty ban set carry neither

| Code | Meaning                                                            |
| ---- | ------------------------------------------------------------------ |
| `0`  | No gating finding                                                  |
| `1`  | Refused, with the reason on stderr                                 |
| `2`  | A ban, a dead link, or a gating density or reference shape finding |
| `3`  | The shipped ban set is empty, so nothing was measured              |

Rewrite the sentence on a ban hit rather than swapping the token. A code span clears the report only where the token is an identifier under discussion, while a character reference such as `&lt;` or `&amp;` is never a hit, since the semicolon ends the reference rather than a clause.

The audit runs in two places:

- The canon plugin's `standards-audit` check after each markdown edit, handing back every finding
- The `Markdown` stage of `canon gate run`, over the whole corpus except `CHANGELOG.md`, which a scaffolded project reaches through `scripts/verify.ts`

With no `canon` on `PATH`, a local `scripts/verify.ts` run skips its canon checks with an install hint. Under `CI=true` it runs the release the project's stamp records through `bunx`, and fails when the stamp holds no version or the gate prints no record.

## Refusals

- `no-git` or `no-markdown`: no corpus can be built, and the gate reads it as unmeasured

## See also

- `context-audit.md`: the folder-shaped findings
- `audits.md`: the aggregate that runs this audit
