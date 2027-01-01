---
title: Plan reference
description: Filename and slug, the required sections, and the suggested-and-answer contract for a feature plan
---

# Plan reference

Applies to a feature plan at `.canon/plans/feature-<slug>.md`. One file holds one concern, except a bundle row, written before implementation starts and read by whatever executes it, so it has to carry the scope without the conversation that produced it.

The folder is gitignored, and backed by `canon records push` wherever a records remote is configured. Nothing backs a plan deleted before a push, which is why the archive step is a move rather than a cleanup.

<!-- canon-length-exempt: the constraint forms and the answer contract share one reader, and a split into a second standard is queued as its own change -->

## Contents

- [Scope](#scope)
- [What a working plan looks like](#what-a-working-plan-looks-like)
- [Filename and slug](#filename-and-slug)
- [Sections](#sections)
- [The suggested-and-answer contract](#the-suggested-and-answer-contract)
- [Template](#template)

## Scope

Governs a feature plan under `.canon/plans/feature-<slug>.md`: the filename, the required sections, what each holds, and the suggested-and-answer contract.

Does not govern:

- **`plan-lifecycle.md`**: when a plan is written, how it is amended, and its move to the archive
- **`groundwork.md`**: one question measured in depth before anyone can plan against it
- **`intake.md`**: A dump of many findings filed by domain, each carrying its own verdict
- **`tasks.md`**: the task file a plan is linked from, and the origin line pointing back at it
- **`slug.md`**: the transform from a branch name to a slug
- **the `write-human` skill**: voice, rhythm, and sentence construction
- **`markdown.md`**: headings, punctuation, word choice, and file references
- **the surface driving it**: when a plan is written at all, and whether a short one goes to a file or to the conversation

## What a working plan looks like

A plan works when a session holding none of the conversation that produced it can execute from the file alone:

- What is being built, and which files does it change?
- Which decisions are already settled, and which are still open?
- For each open decision, what happens when nobody answers it?
- What is likely to go wrong, what does the work share with something already in flight, and what must it wait on?
- How is each outcome proven, and which input would break it?

A plan failing these is non-conforming even when it satisfies every shape rule below.

## Filename and slug

- Name the file `feature-<slug>.md`, with `<slug>` two to four kebab-case words naming the concern.
- Write one concern per file, except a bundle row below, since a plan bundling two cannot be executed by two sessions or abandoned by half
- Derive the slug from the concern rather than from a branch, because the plan is written before the branch exists.
- Give the executing branch the same slug, since a later surface finds the plan from the branch name and finds nothing when the spellings differ

A plan carries no frontmatter. Its filename is the whole of its identity, so a folder of plans is read by name rather than by a generated catalog.

### Bundle rows

A bundle row is the one exception to a concern per file. It is a set of small fixes the operator agreed to ship together, since one plan drops per-item revert. A session proposes one for fixes sharing a file, or for light fixes with none, once per answered intake or several-row launch.

- Write one file and one branch for the row, named for the shared surface, or for what the set does where it has none
- Give each item its own H3 under `## Files to touch`, holding the usual backticked-path bullets, since the parsers read the bullet and never the heading
- Give each item its own `## Verification` bullet, so a dropped item is cut on the task file through `canon tasks outcome <stem> --cut <n> --reason <reason>` and the rest ship as one pull request
- Record the operator's agreement as an answered question in `## Questions`, and never bundle without one
- Bundle fixes with no file in common only when the operator agrees to it and each grades light alone, and have the answered question say that a revert takes every item

Several plans written by one session from a several-row launch are not a bundle row, since each task keeps its own file and branch.

### Staged batches

A staged batch is a concern of its own and takes its own file rather than a `**Batch N**` sub-heading inside one plan's `## Files to touch`. One plan filename derives one branch, so batches sharing a file have nothing to open a pull request against once the first merges.

- State a batch's dependency on the ones before it in its own `## Constraints`
- A batch stacking on another and sharing most of its files folds into that batch as contiguous commits on one branch, rather than taking a file
- It takes a file anyway when its constraints carry ``Judged apart from `feature-<parent>`: <reason>`` with a reason after the colon
- `canon records validate plans` reports `stack-foldable` for a stacked batch that has neither

## Sections

The document opens with `# Feature: <short title>` and one paragraph stating what is being built and why now. Its first sentence becomes the task's line in the task list, so it says what is wrong on its own. The sections below follow in this order.

| Section                | Holds                                                                     | Required                                          |
| ---------------------- | ------------------------------------------------------------------------- | ------------------------------------------------- |
| `## Summary`           | three to five one-line bullets: the goal, the deliverables, the trade-off | Always                                            |
| `## Weight`            | how hard the row is, how risky it is, and the reason for each             | Always                                            |
| `## Outcomes`          | what is true once the work ships, one bullet each                         | Always                                            |
| `## Context read`      | each context entry read and what it settled, per `onboarding.md`          | When the project carries a context folder         |
| `## Current behavior`  | each command run against the thing being changed and what it showed       | When the change touches something that runs       |
| `## Constraints`       | durable rules the work must respect                                       | When supplied                                     |
| `## Files to touch`    | each file with a one-line reason                                          | Always                                            |
| `## Counterparts`      | what happens to the other copy of each file kept in two places            | When a listed file has a seeded or mirrored copy  |
| `## Callers`           | what happens to each skill or script that runs a changed command          | When a listed file changes a command others run   |
| `## Descriptions`      | each page telling the old behavior, and the phrases searched for          | When the plan changes a command or a skill        |
| `## Verbatim`          | settled wording that lands unchanged in a file, one H3 per block          | When wording is settled                           |
| `## Deferred`          | each piece of scope left for a later row, under its filed task's stem     | When the plan leaves scope for a later row        |
| `## Design references` | the picked board frames to build from, with their surface                 | When Files to touch names a rendered-surface file |
| `## Behavior rows`     | each Behavior row of a cited surface, built here or ruled out             | When a cited surface has rows in the record       |
| `## Reference images`  | the untracked images the plan was shaped against, each from the main root | When an image shaped the plan                     |
| `## Verification`      | the test or command that proves each outcome                              | Always                                            |
| `## Risks`             | conflicts, coupling, and the tricky spots                                 | Always                                            |
| `## Review focus`      | the inputs or states that would break the change, for the reviewer        | Always                                            |
| `## Questions`         | numbered open decisions, each with a suggestion and an answer slot        | Always                                            |
| `## Sources`           | the outside sources the plan rests on, each with its quoted passage       | When the plan rests on an outside behavior        |

### Writing a section

Four rules govern how a section is written:

- Write each section as the H2 the table gives, so a reader scans the plan by its outline
- A section written as a bold label, the spelling before this one, is still that section to every parser. Leave an existing plan's spelling alone.
- Write `None identified.` under a required section with nothing to report rather than dropping the marker. A dropped section and an unconsidered one read identically.
- Aim `## Summary` at a person scanning the plan, not at the session executing it. The other sections carry what execution needs.

### Structure

Every hand-written record under `.canon/` holds to six criteria, being a plan, a groundwork file, an intake item, a task, a session map, and a compact note. None caps length but the session map, since a record follows the change it describes and is disposable once it ships. A map is read cold after every compaction, so it carries its own cap.

| ID   | Criterion                                                                    |
| ---- | ---------------------------------------------------------------------------- |
| `S1` | An H2 per section, never a bold label standing alone as a section marker     |
| `S2` | A section past 5 plain bullets groups them under H3s, past 8 in a plan       |
| `S3` | An H3 opens with a lead sentence carrying what its bullets share             |
| `S4` | A bullet past 200 characters becomes a short paragraph or splits             |
| `S5` | No H4                                                                        |
| `S6` | A section a parser reads names every path in full, whatever H3 it sits under |

A run of labeled field bullets, each opening on a bold label, is exempt from `S2`, as `markdown.md` exempts it. An intake item's fields are also exempt from `S4`, and its numbered H3 from `S3`, since the item template fixes both.

A plan's and a groundwork track's `S4` counts a bullet's characters outside its code spans, since a path or a command is most of the length and a writer cannot shorten it. An unclosed backtick counts as text, and a question's `- Suggested:` line is held to the limit on its prose.

- `canon records validate <kind> <record>` reports `S1` to `S5` under `structure`, and never in the exit, since every record written before the criteria misses `S1`
- Write a plan's section in groups of up to 5, and regroup it only once it passes 8, which leaves an amendment room for a late bullet
- `canon tasks plan-reach` reports an `S6` miss as an unclaimed bare filename
- A writing skill reads the report for the one record it wrote and fixes each entry before it stops
- An existing record takes the shape on its next rewrite, never in a sweep

### Files to touch entries

Give every `## Files to touch` entry a backticked path and something said about it. A bare path states scope and not intent, and the reason is what an executing session checks its edit against.

- Lead with the path or with a label carrying the path, whichever reads better for the entry
- Separate the two halves with a colon, and keep every path the entry declares ahead of it, both sides of a rename included, since what sits before it reads as a target
- Read the list as what the branch sets out to write rather than a bound, since the doc syncs at ship write past it on nearly every branch
- `canon tasks plan-reach <plan>` reads the branch back against this list and every other live plan
- At 280 rendered lines or more, or 180 under `docs/`, name a second markdown path after the colon or say the edit "adds no line", or `canon records validate plans` reports `ceiling-unstated`

Give an entry creating a new server, runtime, harness, or agent loop one more line, its build or adopt call with the reason, so a reviewer reads the call beside the file it governs.

Group the entries by area under H3s once they pass 5, each H3 opening on the reason its files share. Every entry still names its full path, since the parsers read the bullet and never the heading above it.

### Counterparts and callers

A change to one copy or one command often owes a change on the other side. These two sections make the plan say what happens there, so a builder never finds the other side at review.

- Write a counterpart as `` `<path>`: here ``, `` `<path>`: none, <reason> ``, or `` `<path>`: filed `<task stem>` ``, where a folder covers every file under it
- Write a caller as `` `<path>`: here, <what changes in it> `` or `` `<path>`: none, <why it needs no change> ``
- Name a command in place of a path, as `` `<command>`: none, <why> ``, when no caller of it needs a change
- List the callers by searching for the command, never from memory, and leave either section out when nothing calls for it

`canon records validate plans` reports `counterpart-unstated` and `callers-unstated` for a side no bullet covers in a project where it can tell, and `counterpart-malformed` and `callers-malformed` for a bullet it cannot read.

### Descriptions

A caller runs what changes, and a description only tells how it works, so listing the callers misses it. `${CLAUDE_SKILL_DIR}/references/coverage.md` holds how to pick the phrases and search for them.

- Write each search as `Searched: "<phrase telling the old behavior>"`, in double quotes
- Write each page found as `` `<page>`: here, <what changes in it> `` or `` `<page or folder>`: none, <why it stays true> ``, unless `## Files to touch` lists it
- `canon records validate plans` runs the same search and reports a page nothing covers under `coverage`, never in the exit

### Measured claims

State every count and every claim about the tree as measured during the pass that wrote the plan. A figure carried in from a summary or an earlier session is the most common way a plan ships the wrong scope.

Prefer a short plan over a padded one. A section filled to look thorough costs the reader the same attention as one that matters.

### Weight

The weight tells a dispatcher how hard the row is, so the session it launches is sized by difficulty rather than spread. The section holds three labeled fields and names no model and no effort, since that pick belongs to whoever dispatches.

```markdown
## Weight

- **Weight:** <light, medium, or heavy>
- **Reason:** <the criterion that fired>
- **Risk:** <low, medium, or high>, <why a mistake costs that much>
```

Grade the row from the code the planning pass read. A mechanical change grades light before any other test runs, and any other row takes the first level from the top whose criterion fires. A contract is anything other code consumes, such as an exported type, a verb's flags or record, a route, a file format, or a config key.

- **Heavy:** new behavior across modules, a changed contract whose consumers are not all named, more than a few open decisions, a safety, concurrency, or data-loss risk, or a cause not yet known
- **Medium:** new logic in one module, a narrow contract change with every consumer named, or a mechanism tests only partly pin, such as processes, locks, timing, caches, or platform differences
- **Light:** the plan pins the change, or the change is mechanical however many files it touches, such as a rename, a styling sweep, a regenerated baseline, or a docs pass

### Risk

The risk says how much care a reviewer brings, and becomes the pull request's `risk:` label in a project that turns it on. It is separate from the weight, since a one-line change to a delete can be light and high.

A mistake that can lose data or leak a secret is high whatever the kind of change. Otherwise match the kinds each line names, taking the highest level matched, and read the consequence only when no kind fits.

- **High:** a database migration, security, auth, infrastructure, or a payment flow, or a mistake that can lose data or leak a secret
- **Medium:** new logic, a new endpoint, or a UI flow, or a mistake that changes behavior people rely on
- **Low:** text, dependencies, config, or a small bug fix, or a mistake that is easy to see and to undo

The builder confirms the level at ship and can raise it, so grade what the plan knows.

### Grading rules

The rules below keep a grade checkable.

- Name the criterion that fired in the reason. A bare level gives a reader nothing to check the grade against, so a plan carrying one is non-conforming.
- File count, folder spread, and plan length are no weight. A rename across hundreds of files grades light, since the plan pins every edit, and a one-line change to a lock can grade medium or heavy.
- Re-grade whenever an amendment changes what fired, and rewrite the reason with it
- Nothing checks that the section is present, so a dispatcher reading a plan without one falls back to its own test

### Outcomes

The outcomes state what a person can check once the work ships. `canon tasks from-plan` copies them into the task file word for word, so nobody types them a second time.

- Write one bullet per outcome, as an observable behavior and never a file or a function
- Open a bullet on `Operator check: (decision|taste|access)` only when no session can settle it, per `${CLAUDE_SKILL_DIR}/references/operator-checks.md`
- Size them so one pull request closes all of them, and give each a `## Verification` bullet

### Current behavior

A plan changing a verb, a route, or a rendered surface starts from what that thing does today, so the section records the run the planner made and not a reading of the source.

- Write one bullet per run, leading with the command or request in backticks and ending on what it showed
- Run only a read form, per the safe forms in `onboarding.md`, since a planner writes its plan and nothing else
- Record a run that could not happen as not run with the reason. Never leave it out silently.
- Leave the section out of a plan touching nothing that runs, such as prose or a config seed

### Constraints

Work in flight reaches a plan as a hold or as a shared path. A hold leaves a surface alone and says which of two acts it forbids, rather than leaving the executing session to guess. Neither act is forbidden over a shared path.

Write a hold only for a dependency, a contract the other track consumes, a relocation, or a sweep, which a rebase cannot settle mechanically. A bare shared file is none of these, and forbidding it sends a worker to concede a file the change needs.

- Forbid conforming that surface to whatever shape the change introduces, which keeps the branch to one concern.
- Never forbid retargeting a pointer the change breaks, since a rename, split, or deletion leaving a citation behind ships a dangling reference
- Decide both acts for every surface a hold names, not for one file among its siblings.
- Write a shared path as the track, the path, and the branch that rebases, being the one merging second. The executing session edits the file and keeps both sides on the rebase.

Open the section on the stamp line, then group the constraints under an H3 per kind once they pass 5, such as In flight, Contracts, Shared paths, and Durable.

### Stamping a constraint

A constraint measured against work in flight expires when that work merges, as a shared-path line does, so stamp the block with what it was measured against.

- Give the stamp its own leading line, written as Measured against `<commit>` on <YYYY-MM-DD>. One stamp covers the whole section.
- Stamp the commit rather than the track names or a date alone, since a date does not separate two plans written either side of a merge
- Read an unstamped constraint as unverified rather than as live, and confirm it against the open pull request list for the named paths.

Re-test a stamped constraint before honoring it, fetching and scoping the log in one command, since a stale ref reads a dead constraint as live and a squashed subject names no track. Any commit it reports means the track landed and the constraint is dead.

```bash
git fetch origin main --quiet && git log <commit>..origin/main --oneline -- <the paths the constraint names>
```

### Fan-in constraints

A batch in a fan-in set declares its side in a constraint bullet, ``Fan-in member of `feature-<integrator>` `` on a member and ``Fans in `feature-<a>`, `feature-<b>` `` on the integrator. `batches.md` holds when to fan in, and `canon records validate plans` reports `fan-in-unmatched` for a set whose two sides disagree.

### Verbatim

A `## Verbatim` section carries wording someone settled, landing in a file exactly as written. Wording the planner only proposes stays a `- Suggested:` question, so the two never describe the same file.

- Give each block an H3 naming it, then a lead sentence with the action, the full path, and the anchor, then a fenced `text` block holding the wording
- Name the action as Add, Insert, Replace, or Create. A Replace quotes the old line in the lead's code span.
- Write the block as the project's formatter leaves it, since a formatter that re-pads a table row or rewraps a line makes the grep fail on correct text
- Name the outcome in a grep bullet with its command in a code span, or a fenced `bash` block under it when the command spans lines, since `S4` counts only the prose outside code spans
- Give each block one `## Verification` bullet running `grep -cF -e` on its whole first line against its file, so a reworded line fails a check the reviewer already runs.

A Create block makes a new file, so its lead names a path that does not exist yet and no anchor. Its grep bullet takes the first distinctive line, such as the `title:` line or the H1, since a markdown file opens on `---` and that line matches any file with frontmatter.

Keep a Create block to 80 lines. A longer new file goes in `## Files to touch` for the executing session to write, since a plan carrying a whole skill body costs every session that reads it.

### Deferred

A deferral written in prose alone reaches the worker that reads the plan once, and never the planner of the row it names. Scope the plan leaves for a later row goes under `## Deferred` instead.

- Write each bullet as `` `<task stem>`: <what is deferred> ``, with the stem bare and carrying no folder or `.md` suffix
- Name a task on the board, live or archived. A declined row fails, since nobody will build it.
- File a row not yet on the board before the plan validates, through whoever files rows, so the board carries it first
- Leave the section out when the plan defers nothing

`canon records validate plans` reports `deferral-unfiled` for a bullet naming no filed task, and skips the check in a project with no tasks folder.

### Design references

A plan whose `## Files to touch` names a rendered-surface file (`.tsx`, `.jsx`, `.astro`, `.vue`, `.svelte`, `.html`, or `.css`) carries this section. It tells the building session which accepted design to open before it writes a line.

- Give each entry the picked frame's path from the main worktree root, `.canon/board/<project>/<page>/<frame>.html`, and the surface it governs. Name every picked width's frame ahead of the colon.
- Cite the frame alone and never a tracked copy of a design, which `canon records validate plans` reports as `design-folder-cited`
- Write `None identified.` when no picked design governs the change, so the section reads as considered
- `canon records validate plans` reports `section-missing` when a rendered-surface file has no section, and `board-frame-unresolved` when a cited board path is no file, as a whole page is

**What to cite**

A frame is the target for the build of its own pick and a snapshot of that pick after it, so a later change to its surface does not reopen it.

- Cite a frame only when the change builds its pick for the first time
- Read a pick as unbuilt when the row came from its sketch round or design pick, or its task names that pick as the one it builds, and as built otherwise, so neither one needs a marker
- Write `None identified.` for a change to an already-built surface, which builds against `canon/DESIGN.md`, and name under `## Risks` any `## Behavior` row of that surface the change would break

### Behavior rows

A surface's settled interactions live in the design record's `## Behavior` table, where no frame shows them. A plan citing a board frame for that surface names each of its rows here, so a row reaches the build or is ruled out on the page.

- Write a row the change builds as `<row text>: here, <the check that proves it>`
- Write a row the change leaves as `<row text>: out, <why>`
- Copy the row text from the record's Behavior cell. A bold label and a trailing period are dropped before the two are compared.
- Leave the section out when no cited surface has rows

`canon records validate plans` reports `behavior-unstated` for a row no bullet names, and for one marked with nothing after its mark. It finds a row by its Surface name in the text after a `## Design references` entry's colon, so write that name there, and it skips a project with no design record.

### Reference images

A plan shaped against an image that is no picked design carries this section, such as drive evidence or an image in an intake item. It tells the building session which images to open before its first edit, and it stays apart from `## Design references`, which cites picked designs alone.

- Give each entry an image path and what the image shows, as one bullet
- Write each path from the main worktree root, since these images are gitignored and a linked worktree holds no copy. A path relative to a linked worktree resolves nowhere.
- Leave the section out when no image shaped the plan. It is optional, and `canon records validate plans` reports nothing on a plan without it.

### Verification

Every outcome reaches the review with its proof named.

- Name, for each outcome, the test or the command that proves it, as one bullet leading with the outcome and ending on the command in backticks.
- Write a command a later session can run as given, from the project root. A description of what would be checked leaves the executing session to invent the check.
- Write each command as one command, with no pipe, `&&`, `;`, or command substitution.
- A permission mode can refuse a compound form, and a substituted check no longer matches the plan, so reach a filter through a verb's own argument or flag, or name a test that holds it.
- Name the visual check where no test reaches, and say it is visual, so a reader can tell a proof from a look.

**Rendered surfaces**

- Name the demo state a reel needs when the plan changes a rendered surface, such as a filled list or a failed save.
- The build then lays that state before film time, rather than meeting it as a skipped beat, in the project's seed where one is declared.
- With no seed, the committed fixture or an inline setup step carries the state.

**Generated load**

- Confine any load a reproduction needs, per the Timing bullet of `canon:systematic-debugging`, or `canon records validate plans` reports `verification-load-unconfined`.

**Workflow changes**

- Prove a CI change in the order `${CLAUDE_SKILL_DIR}/../ci-workflow/references/proof.md` gives, never by a test pull request, which reports as `verification-test-pull`.

**Measured runs**

- Write the place of each measured run beside it as `test`, `CI`, or `operator`. A bullet naming a measurement with none reports as `measured-run-unplaced` and never sets the exit.
- Pick `test` for a count or a score a test asserts, whatever the load. Send a timing to `CI`, on a machine of its own, or to `operator`, which is optional unless the plan requires it.
- Raise a `CI` place as a question when the project has no comparison workflow, since the build would invent one.
- The method sits in `${CLAUDE_SKILL_DIR}/../test-craft/references/measure.md`, and the workflow in `${CLAUDE_SKILL_DIR}/../ci-workflow/references/comparison.md`.

### Risks

Name the collision rather than the category, since a risk a reader cannot act on is padding. Give each risk its own H3 and a short paragraph, so the outline lists every collision by name.

- For a resource with more than one consumer, list the consumers and mark each read or write, so a policy over it holds for every writer
- For a changed contract another track consumes, such as an exported signature, a verb's flags or record, or a config key, name it and list each consumer
- The dispatcher reads that contract bullet for the hold, so a change left out reaches it as a clean shared file

### Review focus

This section is where the planner's understanding of the risk reaches the review pass.

- Name each input or state that would break the change if the implementation got it wrong, one bullet each, with what the change must do there.
- End each bullet on `handled by` and a path under `## Files to touch` in backticks, or words from a `## Verbatim` block in double quotes
- Write `<case>: none, <reason>` where nothing changes there. Match each case per `${CLAUDE_SKILL_DIR}/references/coverage.md`, which settles one nothing handles.
- Write it for the reviewer rather than the builder
- Keep it apart from `## Risks`. A risk is something the work might collide with, and a focus item is something the finished diff must be shown to handle.

### Sources

A source earns an entry only once someone opened it.

- Give each entry a link, the decision it backs, and the passage relied on in double quotes.
- Mark a source that could not be fetched `unverified` and never quote it. A quote for a page nobody opened is the failure this section exists to prevent.
- Cite no source that was found and not opened, following the lead rule in `groundwork.md`.

Two entry forms carry no link, and a plan resting on nothing outside carries no section.

- Cite a command's own help as a code span ending in `--help`, in place of the link, when the tool documents the behavior there
- Write `- <tool>: none, <reason>` for a tool the plan names and rests nothing on
- Leave the section out when the plan rests on no outside practice or behavior

`canon records validate plans` reports `source-unquoted` for a malformed entry, and `source-unstated` under `coverage` for an outside tool or linked page the instructions name and no entry does.

The check reads tools and never claims, so one entry clears its tool while a second claim about it stays unsourced. Check each claim yourself, per `### Outside sources` in `${CLAUDE_SKILL_DIR}/references/procedure.md`.

## The suggested-and-answer contract

Every question carries a `- Suggested:` line, an `- Evidence:` line, and an empty `- Answer:` slot below them.

```markdown
1. <question>
   - Suggested: <pick>, <reason or tradeoff>
   - Evidence: `<command or path>` <what it shows>, or none, <reason>
   - Answer:
```

An execution that deviates rewrites the suggestion into the form below, leaving the slot as it found it.

```markdown
1. <question>
   - Suggested: overridden at execution to <pick>, <the measurement that moved it>
   - Evidence: `<command or path>` <what it shows>
   - Answer:
```

- A blank `- Answer:` means accept the suggestion at execution time. That default is what makes the plan decision-ready in one pass, with no separate round to collect answers.
- Never ship a question without a suggestion. A bare question defers the judgment the plan exists to supply, and it arrives at the executing session as a stop.
- State the pick in one line with its reason or its main tradeoff. List an alternative only where it changes the pick.
- Cite on the `- Evidence:` line, in a code span, the command or path the claim rests on, or write `none, <reason>` where no fact applies
  - `canon records validate plans` reports `evidence-missing` for an absent or bare line, and `evidence-unresolved` for a cited path absent from the tree

### Preference questions and answers

The suggestion line is the planner's, and the answer line belongs to whoever owns the call.

- Write `- Suggested: needs your call, <why>` where the answer turns on preference rather than on a technical default. Fabricating a default there hides an open question behind an accepted answer.
- Never fill an `- Answer:` slot on behalf of the person who owns it. Recording the pick as the suggestion is what the suggestion line is for.

### Predicted questions

Before Step 3, `plan-change` predicts the operator's answer to the next three questions about what the ask must achieve, and each prediction lands by how sure it is.

- A predictable answer settles its criterion, which Step 3 writes as a `## Verification` bullet rather than a question
- Only a prediction still open goes under `## Questions` with a `- Suggested:` line, so a fully specified ask carries none and Small mode stays reachable
- When you can predict none of the three, ask before Step 3 through whatever route reaches the operator, including a message to a dispatching session

### Overrides and settled questions

A deviation from an unanswered question rewrites the `- Suggested:` line to the pick execution made and leaves the slot blank, since the prohibition above reaches the answer line alone.

A decision settled in conversation that no question covers takes a new question written already settled. Its `- Suggested:` line carries the pick and names who settled it, with the slot blank. With no plan yet, it takes a line in the task's `## Findings` under the label `${CLAUDE_SKILL_DIR}/../task-create/references/tasks.md` fixes.

- Open the rewritten text with `overridden at execution to <pick>,` and follow it with the measurement that moved the pick
- The fixed phrase tells an override from an authored suggestion, which routinely carries a number too
- Take a deviation from an answered question, or from a pick settled in conversation, back to whoever decided it rather than rewriting either line
- A filled slot is a decision already made, and a suggestion rewritten under one leaves two picks with no default resolving them
- Record a pick settled in conversation on the `- Suggested:` line and leave the slot blank. Name who settled it and the session, as its name then its id in brackets, since a name goes stale.

The plan is archived at ship, so the same deviation takes one line in the open task's `## Findings` naming what shipped. The plan holds why the pick moved and the task holds what the tree now has.

This contract inverts the one an intake folder keeps, where an empty slot means unread and acceptance is typed out. A plan is written and read in one sitting with every question already surfaced, so silence is a usable default here and is not one there.

### Approval

An operator who approves a plan whole in the planner's session leaves no slot behind, and a `needs your call` question whose value stays out of the plan never gets a typed answer. The planner records that approval as one line under the H1 paragraph, ahead of `## Summary`:

```markdown
Approved: operator, <YYYY-MM-DD>, in <session name> (<sessionId>)
```

- Write it only on the operator's word in that session, never on a controller's message or on silence. The line records the planner's claim, so the controller confirms it as it would any relayed answer.
- Write it with `canon tasks plan-approve <plan>`, never by hand. It takes the session's current name and id, then checks the plan again. The controller looks the claim up by the id, since names change.
- Keep the line outside `## Questions`, since the planner fills no `- Answer:` slot. A line placed after the first section reads as prose and approves nothing.
- Under the line, `canon tasks plan-answers` launches a blank `needs your call` question and lists it under `deferred`, for the building session to ask at build. A typed answer still wins.

A plan the operator never read can cite the reach they gave its intake instead, dated as the `Reach:` line it cites:

```markdown
Approved: operator, <YYYY-MM-DD>, by the reach in `.canon/intake/<nn>-<slug>/00-overview.md`
```

- Write it only where the newest `Reach:` line under that overview's `## Ready` reads `builds` and covers every item there now, the plan grades light, and no question waits on the operator
- Cite only the folder on the plan's own task's `Intake:` line, since a yes to one intake says nothing about another
- Drop the line when an amendment raises the weight or opens a question for the operator, and ask them for the plan
- `canon tasks plan-answers` holds a plan that breaks any of these as `Approval reach` and names which, and holds one with no approval once its intake records a reach
- Use one of the two forms word for word, since no other wording counts. The session form counts at any weight, since the operator read that plan.

## Template

Each H3 below shows where a section groups when it is written past 5 bullets. A section of 5 or fewer drops its H3s and keeps its bullets flat, except `## Risks` and `## Verbatim`, which take an H3 per risk or block at any count.

````markdown
# Feature: <short title>

<One paragraph on what is being built and why now, its first sentence saying what is wrong.>

## Summary

- <one-line bullet covering the goal>
- <one-line bullet covering the main deliverables>
- <one-line bullet covering the key decision or trade-off>

## Weight

- **Weight:** <light, medium, or heavy>
- **Reason:** <the criterion that fired>
- **Risk:** <low, medium, or high>, <why a mistake costs that much>

## Outcomes

- <what a person can check once the work ships>
- Operator check: (<decision, taste, or access>) <what only the operator can confirm>

## Context read

- `<context entry path>`: <what it settled, or None identified.>

## Current behavior

- `<command or request>`: <what it showed, or not run and why>

## Constraints

Measured against `<commit>` on <YYYY-MM-DD>.

### In flight

This plan shares <what> with the work in flight.

- <a hold: the work in flight, its file set, and which of the two acts the constraint forbids>
- <a shared path: the work in flight, the path, and which branch rebases>

### Durable

The rules below protect <what>.

- <durable rule the work must respect>

## Files to touch

### <Area>

The files below share <the reason>.

- `<path/to/file>`: <reason>

## Counterparts

- `<path/to/file>`: here
- `<path/to/file>`: none, <reason>

## Callers

- `<path/to/caller>`: here, <what changes in it>
- `<path/to/caller>`: none, <why it needs no change>

## Descriptions

- Searched: "<phrase telling the old behavior>"
- `<path/to/page>`: here, <what changes in it>
- `<path/to/page>`: none, <why it stays true>

## Verbatim

### <Block name>

Add as <where> in `<path/to/file>`, after <anchor>.

```text
<the wording, as the formatter leaves it>
```

## Deferred

- `<task stem>`: <what this plan leaves for that row>

## Design references

- `.canon/board/<project>/<page>/<frame>.html`: <the surface it governs>

## Behavior rows

- <row text>: here, <the check that proves it>
- <row text>: out, <why this row stays out>

## Reference images

- `.canon/intake/<nn>-<slug>/evidence/<name>.png`: <what the image shows>

## Verification

### <Outcome group>

The checks below prove <what> together.

- <outcome>: `<test or command that proves it>`

## Risks

### <The collision, named>

The collision is <what>, read or written by <each consumer>, and the work <does what about it>.

## Review focus

- <input or state that would break the change>: <what the change must do there>, handled by `<path/to/file>`
- <input or state that would break the change>: <what the change must do there>, handled by "<words from a Verbatim block>"
- <input or state that changes nothing>: none, <why nothing changes there>

## Questions

### <Topic>

The questions below decide <what>, numbered across the whole section.

1. <question>
   - Suggested: <pick>, <reason or tradeoff>
   - Evidence: `<command or path>` <what it shows>, or none, <reason>
   - Answer:

## Sources

- [<title>](url), backing <decision>: "<passage relied on>"
````
