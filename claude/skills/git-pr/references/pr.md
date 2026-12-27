---
title: Pull request reference
description: Pull request title and body conventions
---

# Pull request reference

## Contents

- [Scope](#scope)
- [Title](#title)
- [Content](#content)
- [Sections](#sections)
- [Testing discipline](#testing-discipline)
- [Formatting](#formatting)

## Scope

Governs a pull request title and body: their format and the sections the body carries.

Does not govern:

- **`commit.md`**: commit subject format, which shares the title form
- **`branch.md`**: branch naming
- **`versioning.md`**: whether a phase label or a semver tag may appear in a title or body
- **`publish.md`**: whether a quoted label, a gitignored record path, or a link to one Claude Code session may appear in a title or body, which `canon labels scan` fails on
- **the `write-human` skill**: voice, rhythm, and sentence construction in pull request prose
- **`markdown.md`**: punctuation and formatting in pull request prose
- **`pr-examples.md`**: the template holding every section in order, and a correct and an incorrect body

## Title

- Format: `<type>(<scope>): <subject>`, with `!` before the colon for a breaking change
- Casing: lowercase for `<type>`, `<scope>`, and first word of `<subject>`
- Length: 72 characters maximum
- Subject: follows the subject rules in `commit.md`, including the one for a sync or upgrade title

## Content

- Use imperative mood for all content (`add`, `fix`, `refactor`)
- Do not start with "This PR," "This commit," "Included are," or "I have"
- Do not use buzzwords (`seamless`, `robust`, `game-changer`, `enhanced`)

### What to leave out

A body describes the new behavior and nothing the diff or the commits already say.

- Do not describe historical behavior or unchanged code. Describe new behavior only. A measured baseline in a performance table is a result and not historical behavior.
- Do not include future promises or speculative documentation
- Do not explain obvious changes (formatting, renaming variables)
- Do not duplicate commit messages verbatim

## Sections

A body runs Summary, Outcome, Technical context, Testing, For the reviewer, then Key changes, so a reader meets the reason and the result ahead of the file list. `canon pr merge` puts the commit in its own order whatever order the body takes.

- `## Summary`: one paragraph following `<Action Verb> <Direct Object> to <Result>`, then the closing lines
  - Add a second sentence naming what was broken, or what triggered the change, when the result alone does not show it, since the summary becomes the squash commit a later reader searches for the reason
- `## Key changes`: bullets only, one change each, naming actual files, functions, or modules (e.g., `AuthService.verify()` not "auth handler")
- Name each changed path in Key changes as a bare code span, which gets linked. A trim cuts a clause, never a path, since `canon pr key-changes` flags it.

### Key changes groups

Past 5 bullets, group Key changes under bold labels, 5 bullets a group at most, and fold the groups together in one `<details>` block. Five bullets or fewer stay open and ungrouped, since a fold around them hides more than it saves.

- Write the summary line as `Files by area, <N> groups`, with a blank line after it and one before the closing tag, so GitHub renders the list
- Put each tag on a line of its own, since `canon pr merge` drops only such a line from the commit

- A label sits on its own line, names the area a reviewer opens together, and ends with no period
- Write a label in plain words, since a code span inside bold renders unbolded
- Open each group on a bullet, never on prose

### Closing lines

The closing lines end `## Summary`, one `Closes #NNN` per issue and no trailing period, and a sliced task carries them on its last slice. `closing-issues.md` decides the list. A fan-in member line sits above them, per `${CLAUDE_SKILL_DIR}/../auto-ship/references/fan-in.md`.

### Context section

`## Technical context` is optional and says why, naming the decisions the code can't show and any shortcoming of the approach.

- Omit Technical context for docs, config, or trivial changes
- Take one form per section, never bullets and paragraphs mixed
- Use bullets when every reason fits one sentence under 200 characters
- Otherwise write one paragraph per decision, opening on a bold lead-in that ends with a period and runs into the paragraph

### Outcome section

`## Outcome` is optional and shows the shape the change produces, for a reader who would otherwise rebuild it from the raw diff. It sits straight after Summary. A `perf` pull request is the second use and always carries it, holding the measurement table under `### Performance claims` in place of a produced shape.

- Write Outcome when the change alters a shape someone reads or writes: a record or template, a verb's output or flags, a config or settings format, or a report a skill produces
- Omit Outcome for an internal refactor, a fix that changes no output, and a prose edit whose diff is its result
- Show the new shape in a fenced block with placeholders for the values, about 20 lines at most and never a whole file
- Keep each fenced line to 90 characters, breaking a long command by hand, since GitHub scrolls a wider line sideways
- Quote a single message line in a blockquote rather than a fence, so it wraps at the body width, with each `<placeholder>` in a code span

A command, its output, and the result it writes are different kinds, and GitHub highlights a fence by its identifier alone.

- Give each kind its own fence, back to back, under the identifier below, since one identifier over mixed kinds highlights none of them
- Lay a JSON record out as `jq .` prints it, two-space indent and one key or array element per line, rather than breaking a compact record wherever it reaches 90
- Pipe the verb's real `--json` output through `jq .` and swap each value for a placeholder, rather than typing the layout by hand
- Copy a YAML, TOML, or source excerpt from the formatted file as it stands, and break a `console` command past 90 characters with a trailing `\`

| Kind                     | Identifier     | Form                                             |
| ------------------------ | -------------- | ------------------------------------------------ |
| A command run in a shell | `console`      | Each line opens on `$ `, with output elsewhere   |
| A JSON record            | `json`         | As `jq .` prints it, `jsonc` with a `//` comment |
| A markdown result        | `markdown`     | The rendered shape's source                      |
| A YAML or TOML config    | `yaml`, `toml` | The file's own syntax                            |
| A message, log, or table | `plaintext`    | Any shape without a grammar                      |

The squash commit carries Summary, Key changes, and Technical context alone, so Outcome stays on the pull request.

- Keep a UI change's result in the evidence comment `pr-evidence` posts, never in the body, bar the reel. A mixed change shows its text shape here, below the reel.
- Leave the reel to `canon pr body <number> --reel`, which writes the block between the `pr-reel` markers and makes the section when it is absent. Never write or edit that block, and never add an Outcome to hold it.

### Testing section

`## Testing` is optional and names the exact commands or test cases run.

- Omit Testing for docs, config, or trivial sync changes
- Use checkboxes, never prose, bar the `Not run:` line. See Testing discipline for which box gets ticked.
- Write one box per command, pointing at a test file rather than listing its cases

### Performance claims

A pull request states what it measured when its plan's Verification ran an eval, a benchmark, or a timed run, and every `perf` pull request does whatever its plan says. A body that mentions speed with neither owes nothing. Take the numbers by `${CLAUDE_SKILL_DIR}/../test-craft/references/measure.md`.

- State the headline number in the second sentence of `## Summary`, so the squash commit keeps the claim
- Put a table under `## Outcome` with a header row, a separator, and a data row per measurement, never in a fence, since a fence reads as an example
- Give each row what was measured, the result, the baseline, and the conditions, with each run as its own row or its count beside an average
- Name what a `perf` change trades in `## Technical context`
- Write one row reading `not measured` with the reason where nothing can be timed or a run was cancelled, and keep the numbers out of the announcement to the controller, which points here

A run still going takes `pending` in its Result cell and its Actions address in Conditions, and the cell is filled once the run ends. The label scan flags a pending row naming no run, and the lift and the merge refuse while one stands. `${CLAUDE_SKILL_DIR}/../role-worker/references/measured-runs.md` has the worker's side.

```plaintext
| <what was measured> | result | baseline | conditions |
```

`canon labels scan` fails a `perf` title whose `## Outcome` holds no such table or whose body has no `## Technical context`. Given `--plan`, it fails any body with no table when the plan's Verification names a measurement in prose. It reads that the table exists and never that its numbers are true, which the reviewer judges.

### Reviewer section and visuals

`## For the reviewer` is optional and lists what the reviewing session should confirm, one bullet per request.

- Visuals: include only when they clarify architecture, UI, or complex logic flows
- The list is closed, so a body carries nothing after Key changes, including a trailer a harness appends once the body is composed
- `canon labels scan` fails a level-two heading outside the six above, and a body missing `## Summary` or `## Key changes`
- A review body and a release-please body are exempt

## Testing discipline

- Run the check before writing its line. A `- [ ]` reports a check that has not run rather than one that is planned.
- Tick the box and state the observed result. `- [x] npm test passes, 42 tests` beats `- [ ] run npm test`.
- Quote the count or output the run reported, never a figure carried from elsewhere.
- A ticked box describes the tree as it stands. A later commit that removes or replaces what it names makes it false, and that branch corrects it and any other claim it made stale in one pass.

Leave the `UI pass` line to `canon pr tick`, and out of a rewrite, which carries it.

### Human-only boxes

Leave a box unchecked only when a human is required, and name which human and why on the same line. The agent runs everything else.

- Human-only covers visual or aesthetic judgment, credentials or a live third-party service, a second machine or a fresh OS, and whether a boundary or an abstraction reads correctly
- A human is required by a capability the agent lacks, never the cost of the run. Authorizing a spend is the operator's and performing the run is not.
- An arm the repository ships a harness for gets driven once the operator has cleared the spend, and the box records what it returned
- A tool refusal that actually fired is a capability gap, and the line names the refusal rather than the cost. A refusal predicted and never met is not one.

### Declined runs

An open box always means a check still owed. A paid run the operator declined is owed to nobody, so it takes a plain line under the boxes instead: `Not run: <command>, declined by the operator.`

- Keep the box for a run nobody put to the operator, since that one is still owed
- Never write the line for a run that failed or was skipped by the session's own choice

### Live sessions and reviewer requests

A live agent session is never the human a box waits on.

- A box reading `needs a live session driving the skill` names the thing writing the description, so that run is owed rather than blocked.
- Put a request for the reviewer under `## For the reviewer`. It is a request rather than unfinished testing, so it never appears as an unchecked Testing box.

## Formatting

- End every bullet point with a period
- Carry no H3 or H4 anywhere in a body. GitHub draws an H3 one step under an H2, so stacked H3s compete with the sections.
- Group with a bold label or lead-in instead, in the forms the Sections rules above state

### Density

`canon labels scan` fails on a density finding, naming the section, the kind, and the line in the whole body under `density`. Its help lists every limit.

- Every section but Testing holds bullets to 200 characters and 5 in a row, and paragraphs to 350 characters and 2 in a row
- Any section reports a `subheading`, and Technical context reports a `mixed-form`
- A fenced line past 90 characters reports a `fence-width` in any section, Testing included
- A bold label alone on a line breaks a Key changes run, and a bold lead-in starts a new Technical context run
- Fix a count or heading finding by regrouping or splitting, never by cutting a path, and a `fence-width` by breaking the line by hand or moving a lone message line into a blockquote

A fence also reports on its identifier and its prompts in any section, and never inside a `markdown` fence quoting a body.

- A fence with no identifier reports a `fence-language`, and a `$ ` line outside a `console` fence a `fence-prompt`
- A line in a `console` fence opening on neither `$ ` nor a continuation reports a `fence-output`
- Fix a `fence-language` by naming the kind's identifier, and a `fence-prompt` or `fence-output` by moving the command into its own `console` fence and its output into a fence of its kind
- Show a command under `$ ` even when it runs as root, since a `#` prompt reads as output and reports a `fence-output`
- The scan sees a command only by its prompt, so a command with none in a `plaintext` fence passes it and falls to review
