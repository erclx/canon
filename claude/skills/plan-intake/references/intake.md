---
title: Intake reference
description: Folder layout, ordinal naming, reserved index number, the evidence folder, frontmatter and dating, the item template, the answer contract, and retrieval
---

# Intake reference

Applies to an intake folder at `.canon/intake/<nn>-<slug>/`. One folder holds one dump, filed by domain, and every finding in it is an item carrying a measured problem, one proposed fix, and a verdict.

The folder is gitignored. Where a records remote is configured, `canon records push` and `canon records pull` protect it against losing the machine, and elsewhere they refuse with `no-remote`. Neither saves reasoning a compaction drops before a push. No check reaches its contents, so the shape below survives only by being read.

<!-- canon-length-exempt: the folder shape and the item template share one reader, and a split into a second reference is queued as its own change -->

## Contents

- [Scope](#scope)
- [Folder name](#folder-name)
- [What a working intake looks like](#what-a-working-intake-looks-like)
- [Files](#files)
- [Frontmatter and dating](#frontmatter-and-dating)
- [00-overview.md](#00-overviewmd) <!-- canon-allow-reference: a heading anchor, not a pull request number -->
- [Repro versus groundwork](#repro-versus-groundwork)
- [Item format](#item-format)
- [The answer contract](#the-answer-contract)
- [Retrieval](#retrieval)
- [Conventions](#conventions)
- [Anti-patterns](#anti-patterns)
- [Template](#template)

## Scope

Governs an intake folder under `.canon/intake/<nn>-<slug>/`: folder layout, ordinal naming, the reserved index number, the evidence folder, frontmatter and dating, the item format, the answer contract, and retrieval.

Does not govern:

- **`groundwork.md`**: one question measured in depth before anyone can plan against it
- **`plan.md`**: the feature plan a promoted item feeds, and the inverted answer contract it keeps
- **`tasks.md`**: the task file promoting an item onto the board, and the origin line pointing back at the folder
- **the `write-human` skill**: voice, rhythm, and sentence construction
- **`markdown.md`**: headings, punctuation, word choice, and file references
- **the surface driving it**: which findings belong in a dump at all, and the procedure that files one

## Folder name

- Name the folder `<nn>-<slug>`, a two-digit zero-padded ordinal and a kebab-case slug, distinct from the `NN-<domain>.md` numbering of its cluster files
- The ordinal marks a folder per track, opened once and worked over time, distinct from a file addressed by name, one already carrying its own sorting prefix, or one deliberately overwritten.
- Claim the ordinal through `canon records ordinal intake <slug> --claim`, which reads the highest across `.canon/intake/` and `.canon/groundwork/`, since the two share one creation order
- The claim creates the folder in the same atomic act, closing the race a read-then-create leaves open between two sessions opening at once
- With neither folder holding an entry, the first one opened takes `01`, never read off a dump's inner numbering, which starts at `00`

Never renumber an existing folder. The ordinal is the order it opened, and a later reader cites it by that name.

## What a working intake looks like

An intake works when a reader returning weeks later can act on it from the folder alone:

- Which items are ready to promote, and what does shipping each one cost?
- What measurement stands behind each problem line, and against which commit was it taken?
- Which items has the operator answered, and which has nobody reached?
- Which live board task does an item already overlap?

An intake failing these is non-conforming even when it satisfies every shape rule below.

## Files

| File                 | Holds                                                       | Required |
| -------------------- | ----------------------------------------------------------- | -------- |
| `00-overview.md`     | Index: cluster table, verdicts, open questions              | Always   |
| `NN-<domain>.md`     | One cluster of items, filed by the domain their fixes touch | Always   |
| `99-next-session.md` | What a compaction destroys that no cluster file carries     | Optional |
| `evidence/`          | Captures, logs, and records the items cite                  | Optional |

`00` is the only reserved number. Everything else is read order, and the domain rides in the filename so a reader knows what `07-tooling.md` holds without opening it.

- Do not reserve mid-range numbers, since clusters differ per dump and a contract over `06` would force every intake into one dump's shape
- Let the file count follow the number of separable domains. A large dump with two domains is a small folder.

### The evidence folder

An item citing a capture, a log, or a machine record keeps the file in the folder's own `evidence/`, so the folder stays whole once scratch is wiped.

- Move a file into `evidence/` before an item cites it, and cite it by its path relative to the folder, such as `evidence/export/04-export.png`
- Never cite a file under `.canon/tmp/` or any other scratch folder, since a later reader opens the item after that folder is gone
- Prefix each file with the number of the finding or item it backs, so each surface folder sorts in the order its evidence was taken
- Cite a board frame by its copy under `evidence/`, never by a board address, since the board outlives no folder. `intake-board.md` carries how a pass draws one.
- Group `evidence/` files by the surface they show, and keep cluster files out of it. The item checks read the folder's own markdown alone.

## Frontmatter and dating

Every file carries `title` and `description`. `00-overview.md` carries one field the others do not.

- `title` (required): the dump subject in sentence case
- `description` (required): one line naming what the dump covers
- `date` (required, `00-overview.md` only): the day the folder opened, as `YYYY-MM-DD`

Carry the opening date as a frontmatter field rather than a sentence in the body. A date written into prose is readable by a person and by nothing that walks the folder, and the two spellings drift once both are permitted.

Date the folder once rather than every file. Twelve dated files leave eleven stale the first time one cluster is edited, and the opening date never rots. The checkable half is the commit, which the overview body names as what the claims were measured against.

## 00-overview.md

The index. It points at items and answers nothing itself.

- The answer contract stated out loud, since it inverts the plan file's
- A cluster table of file, what it holds, item count, and open count
- The verdict counts across the folder
- A ready list with one row per fix, sorted under headings where that helps a reader, and a named bundle row standing in for the rows of items that share a file or were agreed to ship together
- The open questions, each a labeled markdown link to its owning item's heading anchor

### Built and written parts

`canon intake overview <slug>` builds four sections from the items, and a second run refreshes them. Everything else is written by a person or a session, and the command copies it through.

| Section             | Built                                           | Written, and kept                            |
| ------------------- | ----------------------------------------------- | -------------------------------------------- |
| `## Clusters`       | The table's files, item counts, and open counts | The Holds cell, and prose around the table   |
| `## Verdicts`       | The `Suggested:` and `Answered:` count lines    | Any other line                               |
| `## Ready`          | A row per item to plan that sits in no bundle   | A row's wording, headings, and bundle rows   |
| `## Open questions` | A link per question still waiting               | A link's wording, and prose around the list  |
| Everything else     | Nothing                                         | The frontmatter, opening, and other sections |

A rebuild changes only what an item now says.

- Open counts the items whose question still waits on an answer or a pick, so it falls as the folder is answered
- A line the items no longer support is taken out and named in the record's `dropped`, as is the row of a file that is gone
- An item answered in words of its own keeps the row it has, and one in no row is named under `unplaced`
- `canon intake agree` writes the agreed bundle, `Kept apart`, and `Reach:` rows, so nobody types their form
- A section the command cannot read refuses the run as `unreadable`, with nothing written

### What the index leaves out

The index carries no answer slot. One question in two answerable places has no rule for which wins, and retrieval walks item headings, so an answer typed into the index is found by nothing and lost silently.

Only a shared file bundles at filing, since separate branches on one file rebase on each other anyway. Other small fixes stay their own rows until the operator agrees to ship them together, and a bundle has no cap on items. Where an item touches a live board task, say so in the index too, since a reader deciding what to promote reads it first.

### The bundle row

`canon records validate intake` reads each bundle row in the form the template fixes, with each cluster file in a code span, its item numbers after it, then the shared paths in code spans after `sharing`, or `agreed by the operator on <YYYY-MM-DD>` in their place:

- A bundle with no dated agreement whose items do not all cite one shared file reports `bundle-unshared` and fails the exit
- An item cites the shared file by its full path in a code span, a link, or bare prose, with or without a `:12` suffix, so neither a folder nor a bare filename counts
- A row the reader cannot resolve to items reports `bundle-unresolved` under `structure` and never sets the exit

### The reach line

A `Reach:` line under `## Ready` records how far the operator's yes on the whole folder goes, in the form the template fixes. A folder ships with none, and only the operator's answer once every item is answered adds one.

- `rows` files the items, `plans` writes the plans too, and `builds` also builds a plan graded light with no question left for the operator
- The newest date wins, and the last line within a day, so a changed mind is a new line below the old one
- The count is every item in the folder when the operator said yes, so a `builds` line stops counting once an item joins
- Once a line exists, `canon tasks plan-answers` holds every plan from this folder until its approval counts, and an unreadable `Reach:` line refuses each citation

## Repro versus groundwork

An item whose claim is a defect may carry one run of its repro, and the run is where intake's measuring stops. A repro that needs more is groundwork's.

- Run one command in a form that writes nothing, per `${CLAUDE_SKILL_DIR}/../plan-change/references/onboarding.md`, and put what it showed on `Problem:`
- Mark the item `not reproduced here` on the same line when the repro needs a fixture project, repeated runs, a write, or another project's paths
- Send the marked item to `plan-groundwork` only when its answer decides a plan, since a claim read from code alone is a reported defect and not a confirmed one
- Never adapt a repro silently, because a changed command measures something the reporter did not

## Item format

```markdown
### N. Short title stating the defect

- **Problem:** what is wrong today, stated against the tree and carrying a number or a file path
- **Fix:** the one change proposed
- **Worth it:** yes, later, or no, with the reason
- **Open:** only where the call is the operator's
- **Suggested:** the pick in one sentence, then the reason and the main tradeoff in one or two
- **Overlaps:** the live board task that already owns this item
- **Decided:** evidence/drive-log.md, finding <nn>, only where the operator's decision in this folder's drive log is the Fix
- **Drawn:** `evidence/<surface>/<cluster nn>-<item n>-<topic>.png`, only where the Fix or Worth it line names a rendered-surface file
- **You:**
```

- `Problem:`, `Fix:`, `Worth it:`, and the empty `You:` slot ship on every item, each on one line since the reader takes nothing after it. The other four are conditional.
- Number items per cluster file, giving a finding split later a letter suffix such as `3a` beside `3`, since renumbering moves every cited label
- `Open:` reads on its own, with no bare "it" or "this" for the Fix, and `Suggested:` is required beside it, since `ok` against two options carries no information
- Where the answer is the operator's preference rather than a technical call, say so in that form rather than inventing a default
- `Overlaps:` never replaces `Worth it:`, since an item a live board task might have wrong is the one whose verdict matters most

### One line per field

A field keeps all its content on its own line, with no nested list, paragraph, or standalone line under it or after the last field. `canon intake list` reads a field's line and nothing below it, so a nested line never reaches the operator answering in chat.

- Write a list the Problem needs inline, separated by commas, rather than as nested bullets under a line ending on a colon
- Split an item too big for its fields into two, numbered as `3a` and `3b`, rather than stretching one field across lines
- `canon records validate intake <slug>` reports each block sitting under a field as `intake-spill` under `structure`

Two heading levels is the right depth inside a cluster file. A third means the cluster should have been its own file. A cluster file otherwise holds to the six structure criteria under `### Structure` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`, with an item's fields exempt from `S4` and its numbered heading from `S3`.

## The answer contract

`You:` belongs to the operator and ships empty on every item. Empty means unread and never agreement, so accepting a verdict is typed as one token, `- **You:** ok`.

- Never fill a `You:` slot, and never infer a disposition from an empty one
- On a resume pass, report unread items by count rather than deciding them

### Why silence is not consent

This inverts the plan file's contract, where a blank slot means accept the suggestion. A plan is read in one sitting with every question already surfaced. An intake folder is read over weeks, so an empty slot more likely means nobody reached the item, and acting on it ships a change nobody approved.

### Filling a slot

The operator types into the cluster file, or answers in chat and a verb lands the selection on the item. Both put the answer on the item, which keeps retrieval working, and neither lets a session decide one.

- An answer given in conversation and never written back leaves the item unread, since the file is the record
- An item already carrying an answer is refused rather than overwritten, whichever route the second answer takes, a pending pick aside
- Revising a filled slot is the operator editing their own line

### A pending pick

An answer opening on the word `sketch` leaves the item to a pick not yet taken, such as `- **You:** sketch`. The item is answered and undecided, so nothing promotes it.

- The word counts only as the answer's first, in any case, so `Sketch, with the inspector` is pending and `ok, sketch first` is a decision
- `canon intake list <slug> --json` reports each such item as `pendingPick`, and `--unread` leaves it out
- `canon intake answer` fills that slot by `--decided` or `--set`, and refuses every other filled slot as `answered`

### A decision already recorded

An item carrying `Decided:` restates a decision the operator made during a drive, so asking it alone repeats the question. A cluster whose unread items all resolve a `decision` is asked once as a whole.

- The pointer reaches this folder's own `evidence/drive-log.md` and nowhere else, and `canon intake list --json` resolves it into the item's `decision`
- `canon intake answer <slug> --cluster <file> --decided <n>` lands each accept
- The verb writes `ok, as decided in drive-log finding <nn>`, so the slot still carries `ok` and names its source
- A pointer that reaches no decision in the folder's log refuses the whole call as `undecided`, with no slot written
- The operator still answers the cluster question, so an empty slot stays unread until then

### A drawing owed

An item whose `Fix:` or `Worth it:` line names a rendered-surface file in a code span, such as a `.tsx` or `.css` path, changes what a person sees. Nobody answers it from text, so it carries `Drawn:` citing the frames it is answered from, each a path under `evidence/`.

- `canon intake list --json` reports such an item as `undrawn` while no path it cites holds a file under `evidence/`, a `skipped` value included
- A `Decided:` item also counts the paths its finding's `Drawn` cites in the drive log, so a drive item needs no copy to be answered
- `canon intake answer` refuses an answer on it as `undrawn`, with no slot written
- An answer opening a pending pick lands anyway, and so does one filling a pending pick, since the pick is where its drawing happens
- An intake pass draws the item per `intake-board.md` beside this file, and on a project with no board the item takes `sketch` alone

## Retrieval

Answers live on items, so one pass over the folder reports every touched slot. With the toolkit CLI on PATH, read the folder through `canon intake list`, the surface under test.

- Bare, it reports per-folder counts, `--json` gives one folder's items, and `--unread` keeps only the empty slots
- It skips the index and every fenced sample, which the greps below cannot do
- The greps stay for a reader without the CLI, and they overcount by whatever the folder displays in a fence

```bash
awk '/^### /{h=FILENAME": "$0} /^- \*\*You:\*\*./{print h; print "   "$0}' *.md
```

Counting what is still unread runs against the empty slot instead.

```bash
grep -c '^- \*\*You:\*\*$' *.md
```

Both walk `###` headings, which is the mechanical reason an answer typed anywhere else is lost.

## Conventions

- State a number with what it settles. The strongest items are the ones where a measurement decides the verdict and says so.
- File an item under the domain its fix touches, not the domain the complaint arrived from.
- Name a live board task an item overlaps, and keep the verdict beside it.
- Revise a verdict the tree has moved under rather than appending a second one narrating the change.
- Report unread items by count on a resume pass. Never decide one.

## Anti-patterns

- **Silence read as consent.** An empty slot on a folder read over weeks means nobody reached the item, and treating it as acceptance ships a change nobody approved.
- **A verdict with nothing behind it.** An item whose problem line carries no number is an opinion, and it reads exactly like the ones that were measured.
- **The overlap that ate the verdict.** Replacing `Worth it:` with `Overlaps:` drops the call on the items most likely to change what a live task should do.
- **A question in two places.** An open question answerable in the index and on the item resolves to whichever a reader happens to open.
- **The dump filed as one concern.** Forty findings under one heading is a folder nobody can promote from, and the split by domain is what makes each item liftable on its own.
- **The date left in the body.** A frontmatter field and a sentence both claiming the opening date resolve to whichever a reader happens to hit, and only one of them is readable by a walker.

## Template

```markdown
---
title: <Dump subject>
description: <one line naming what the dump covers>
date: <YYYY-MM-DD>
---

# <Dump subject>

<One line on what the dump covers and the commit it was measured against.>

## The answer contract

`You:` ships empty and empty means unread. Accepting a verdict is typed as
`- **You:** ok`. Nothing here is decided by silence.

## Clusters

| File             | Holds           | Items | Open |
| ---------------- | --------------- | ----- | ---- |
| `NN-<domain>.md` | <what it holds> | <n>   | <n>  |

## Verdicts

- Suggested: <n> plan, <n> later, <n> decline
- Answered: <n> of <n>, as <n> plan, <n> decline

## Ready

- `NN-<domain>.md` item <n>, <title>
- Bundle <name>: `NN-<domain>.md` items <n>, <n>, and <n>, sharing `<path/to/file>`, standing in for those items' own rows
- Bundle <name>: `NN-<domain>.md` items <n> and <n>, agreed by the operator on <YYYY-MM-DD>, standing in for those items' own rows
- Kept apart: `NN-<domain>.md` items <n> and <n>, agreed by the operator on <YYYY-MM-DD>
- Reach: <rows, plans, or builds>, covering <n> items, agreed by the operator on <YYYY-MM-DD>

## Open questions

1. [<question>](NN-<domain>.md#n-short-title-stating-the-defect)
```
