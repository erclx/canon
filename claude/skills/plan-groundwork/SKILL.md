---
name: plan-groundwork
description: Opens and runs a numbered groundwork folder under `.canon/groundwork/<nn>-<slug>/` for a topic that must be measured before it is planned. Use when asked to "research X", "measure this before we commit", or "retell the groundwork". Do NOT use to write a feature plan, which is `plan-change`.
metadata:
  family: decide
---

# Plan groundwork

Groundwork gathers and weighs. A plan commits. A groundwork folder costs nothing to throw away, which is what makes it the right container for a question nobody has answered yet.

Read `${CLAUDE_SKILL_DIR}/references/groundwork.md` before writing any file in the folder. It holds the reserved numbers, the frontmatter and dating rules, what each required file carries, the conventions, and the anti-patterns. Do not work them from memory.

## Guards

- If the argument resolves to a task file, take it as the named task and its title as the topic, and record its path in the folder's `README.md` for close
- Record a controller `sessionId` or an intake item the launch named in `README.md` the same way, since close reads its route from there after a compaction drops the launch
- At each launch, a resume included, set `Talk: yes` there when the brief says it is a talk session, and remove the line when it does not
- If no topic is given, stop: `❌ No topic. Name what needs measuring.`
- Do not pause for approval between steps, bar the close question on a talk launch and the offers in `new-product.md`. The write scope below makes that safe.

### The qualifying test

Apply it in open mode alone, after Step 1 resolves the mode and before the folder is created. Two of three must hold, being an unknown current state, more than one live approach, and a wrong commitment costing more than a day of measuring.

- When one or fewer holds, stop: `❌ Already decided enough to plan. Run /plan-change instead.`
- Resume and close are exempt, since a measured track fails the test by definition and applying it would refuse the folder it admitted
- A launch naming a finished `design-pick` run's picked page is exempt, per `${CLAUDE_SKILL_DIR}/references/design-run-record.md`
- A refused topic that is a broad dump rather than one question routes to `plan-intake`, which dispositions many findings in breadth, not to the planning skill the stop names

## Write scope

Write only inside `.canon/groundwork/<nn>-<slug>/`. A feature plan, source changes, a standard, a rule, and a reference doc all live outside it, so this one rule forbids every one of them.

- One exception, at close only, is the conclusion recorded into the task the launch named, or one new task file when the launch named neither a task nor a controller
- The plan close Step 7 writes and the repository a new product ends on are no exception, since `plan-change` and `target-scaffold` each write under their own scope
- A second exception is a large fixture a spike reads as bulk input, under `.canon/tmp/runs/groundwork-fixtures/<slug>/` so mode detection never matches it as a track
- A fixture a headless run is pointed at goes outside the repository instead, per `## Running a spike`
- An arm script and a checkout a claim rests on are not fixtures, and go inside the track under `scripts/` and `clones/`, per the standard

### Evidence and drafts

What a spike produces stays inside the track, under `.canon/groundwork/<nn>-<slug>/evidence/`, which the first rule already permits. Mode detection matches only top-level entries, so a nested folder cannot be mistaken for a track, and scratch holds only what can be deleted without loss.

A `design-pick` run invoked from inside a live track follows its own branch for this. It writes its renders to `evidence/` here, and drafts its candidates as pages in this track's own board project, where its close leaves them.

### Drawing a judgment question

When an open question is a choice the operator settles by looking, the track draws its options on its own board project, `groundwork-<nn>`, or `groundwork-<nn>-<slug>` when another track left that name. That project and a prototype's own are the third exception to the write scope, and the track reaches no project past them and no accepted frame.

Read `${CLAUDE_SKILL_DIR}/references/groundwork-board.md` before the first frame, for when a track draws, its pages, how it asks, and the copies it keeps under `evidence/` and `scripts/`.

### Reading and backing

Reading is not restricted, so read documentation, comparable projects, and papers whenever a live question needs them. Invoke `canon:search-craft` with the skill tool before an outside search, and report it rather than proceeding silently when the skill does not resolve.

- Every claim about a source outside the project carries a link to it. A source found and not read is listed as a lead and is never cited.
- Treat the folder as gitignored. `canon records push` and `canon records pull` back it up where a records remote is configured, and refuse with `no-remote` otherwise.
- Neither protects against a compaction dropping unpushed reasoning, so a session stopping mid-track writes `99-next-session.md` repeating what it needs instead of pointing at its siblings

## Running a spike

A track may run an experiment to settle an open question without stopping to ask. What it takes depends on what the experiment does.

| Experiment                                | What it takes                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| Reading or computing                      | Run it, since unrestricted reading covers it                                       |
| Processing an input                       | Start on a sample and scale up after it works, per the sample rule                 |
| Writing a fixture this session provisions | Run it under the fixtures path above, since provisioning costs nothing             |
| Spawning a billed headless session        | Run up to three, then ask before spawning more                                     |
| Generating machine load                   | Simulate the slowness first, per the Timing bullet of `canon:systematic-debugging` |

The sample rule in `${CLAUDE_SKILL_DIR}/references/groundwork-spikes.md` bounds an input run on size, duration, and spend. The headless bound is a run count because a run reports its cost only after it finishes, so a count is checkable before spawning and a dollar ceiling is not.

### Headless fixtures

A fixture a headless run is pointed at goes under `mktemp -d`, never under `.canon/tmp/`. A session started beneath the project root loads its `CLAUDE.md` and `.claude/rules/` through the ancestor chain, so an in-repo fixture measures the repository instead of the arm.

Record a fixture found in-repo after the fact as contaminated and re-run it outside.

### Recording a spike

Record method, result, measured cost, and caveats in `08-spikes.md`. Put whatever the record cites in `evidence/` beside it, so a reader opens the artifact rather than taking the prose for it, and keep the arm scripts in `scripts/`.

Reach for a test harness the project already carries before building one, and copy how it isolates its fixture rather than only what it asserts.

## Step 1: detect the mode

List `.canon/groundwork/` from the project root and match the topic against the slug half of each `<nn>-<slug>` folder before deriving anything. A resume pass rarely phrases the topic the way the folder was named, so a fresh slug would miss a live track and restart it.

Never match against `.claude/` itself. That directory holds every other workflow surface, so a topic matched there lands on a folder that was never a track.

### No match

Derive a kebab-case slug named for the subject rather than the activity, preferring `ts-migration` over `migration-research`. That is open mode outright, since no folder can carry a slug nothing matched. Open mode Step 1 claims `<nn>`, after the qualifying test runs.

### A matched folder

A matched folder routes on its own `<nn>-<slug>/`. Detect the mode from the folder rather than asking which one to run.

- Present without `06-decision.md`: resume
- Present and the user judges it ready: close
- Present and the user asks for a retell: read the track and end on the retell, measuring and writing nothing

## Step 2: orient

Read these in parallel from the project root, skipping any that do not exist:

- `CLAUDE.md`: behavior rules, conventions, commands
- `canon/REQUIREMENTS.md`: scope and non-goals
- `.canon/tasks/index.md`: what is already tracked, and what a prior track concluded. Open a task file only when its entry looks related.

Then read only what a live question needs, never whole directories speculatively. Where a folder carries an `index.md`, read it first and load only the files it points at. For each domain the topic touches, read its context entry ahead of measuring, through the lookup in `${CLAUDE_SKILL_DIR}/../plan-change/references/onboarding.md`.

- Run the build or adopt check from `${CLAUDE_SKILL_DIR}/../plan-change/references/procedure.md`, recording each call in the topic file
- Dispatch no subagents, since fanning out loses the reasoning, and a search too large to run inline means the question is too broad

## Open questions in chat

The standard sets the open question format inside a topic file and in `00-scope.md`. Carry the same shape into the chat output, since a bare numbered list hands the reader a quiz and defers the judgment the track exists to inform.

## Open mode

1. Claim the ordinal and create the folder in one act with `canon records ordinal groundwork <slug> --claim`, per `${CLAUDE_SKILL_DIR}/references/groundwork.md`.
2. Where the binary carries no such subcommand, list `.canon/groundwork/` and `.canon/intake/` and take the highest ordinal across both, incremented.
3. Write `README.md` first. Writing it first forces the question of what the track is for.
4. Write `01-current-state.md` by measuring now, never carrying a figure from recall. Measure only what an open question needs, since a number with no question turns groundwork into the work.
5. Write `00-scope.md` when the track is large enough to run away. Skip it on a small track.
6. Add topic files at `02` through `05` as the subject demands. Close each one with its open questions in the standard's format.
7. Keep going, revising as the questions move. Once the track settles on building a new product, here or on resume, read `${CLAUDE_SKILL_DIR}/references/new-product.md` and offer its next step.

## Resume mode

1. Read `99-next-session.md` first when present, then `README.md` and its file map, then the numbered files in order. Delete the pause note once its content is back in the topic files.
2. Do not re-measure what `01-current-state.md` holds unless the project moved under it. When it did move, re-measure and mark what changed.
3. Continue from the open questions carried at the end of each file. Add or rewrite files as those questions move.
4. Update the file map in `README.md` whenever a file is added or retired.

## Close mode

1. Settle the question `close.md` opens on, then write `06-decision.md`, with the problem, goal, what to do, and what was dropped. Carry each adopted lean's "Overturned by" line into `## Revisit when`.
2. Delete `99-next-session.md` when present, since `06-decision.md` alone closes the track and a pause note beside it is a stale second account.
3. Update the file map in `README.md`, naming the board project when the track drew one. Keep that project, and confirm every capture the folder cites sits under `evidence/`, per `groundwork-board.md`.
4. Record the conclusion, even when it is to do nothing, by the route `### Close routes` below picks.
5. When the conclusion Step 4 recorded or handed off does not cover every finding the track surfaced, route what it leaves out through `plan-intake`. Skip this step when it does.
6. Report each statement about an outside source carrying neither a link nor a lead entry. Report and do not block, because judging what counts as an external claim is the call a checker gets wrong.
7. Plan the conclusion in this session through `canon:plan-change` by the route Step 4 took, per `### Close routes` below, or name the handoff.

Aside from an experiment fixture and the track's board project, Steps 4, 5, and 7 are the only ways close mode reaches outside the folder. Do not close while an open question quietly fails an outcome. Resolve it, or record it in `06-decision.md` as knowingly accepted.

Name `proposal-critique` in the close report when the decision is a one-way change or a fix whose cause is unverified, and never invoke it from here.

### Close routes

Read `${CLAUDE_SKILL_DIR}/references/close.md` before Step 1. It holds the question a talk launch asks first, the three routes Step 4 picks from the origin record in `README.md`, and how Step 7 plans the conclusion or names the handoff.

## Check the folder

Run `canon records validate groundwork <nn>-<slug>` on the folder this run wrote, in every mode, before reporting. Fix each entry its `structure` array names, against `### Structure` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`.

- Pass the slug every time, since the bare kind reads every old track and buries this one under their entries
- Read the array rather than the exit, which a structure entry never sets
- Say the check did not run when the binary carries no `structure` key, rather than reporting the folder clean

## Output

Emit the full relative path from the project root for every file written or updated, since a bare filename names a file the reader cannot open. Read `${CLAUDE_SKILL_DIR}/references/output.md` on reaching this step for the open and resume template, the retell, and the close template. A run that stops on a guard skips it.

End on the retell in place of the open and resume template once every open question carries a lean. A question marked `none, needs measuring` keeps the open and resume template, unless the operator asks for a retell, which answers whatever the state.

- The retell lists written files under `**Written:**`
- Close keeps its one-line report, then ends on a retell after it
