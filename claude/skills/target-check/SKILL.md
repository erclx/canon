---
name: target-check
description: Reports what a target project holds against what the toolkit ships, one section per domain, through `canon` verbs. Use when asked to "check this target", "is this project current with the toolkit", or as a rollout worker's first step. Do NOT use to repair a finding, or in the toolkit repo.
metadata:
  family: upkeep
---

# Target check

Reports, per domain, what this target holds against what the toolkit currently ships. It reports and never repairs, so whoever read the report decides what to fix.

Six domains carry the report. Five answer from a verb that already exists and the sixth answers from nothing, which it says rather than omitting. `${CLAUDE_SKILL_DIR}/references/domains.md` holds what each one reads, what current looks like, and where a finding routes. This body holds the order, the guards, and the report shape.

## Guards

- `canon` absent from the path: stop. `❌ canon is not on PATH, so no domain can be read.`
- No `.claude/` directory at the working root: stop. `❌ No .claude/ here, so nothing is installed to check. Run canon init first, which leaves the project's own files as they are.`
- A `claude/skills/` folder at the root, no leading dot: stop. `❌ This is the toolkit itself rather than a target. Ask the orchestrator for a worker per repository to take a change out to the targets.`
  - A target receives skills at `.claude/skills/` and authors none, so the spelling without the dot separates the source from what it installs into
- Prompt at no point, since every caller is a dispatched worker with nobody to answer. A call with no terminal on stdin already runs headless, so no command takes a prefix.
- Branch on each record's own fields rather than on an exit status. A shell function wrapping `canon` can report every refusal as success.

## Step 1: read the reports

Run these from the target root, in parallel:

```bash
canon sync --check . --json
canon context audit --json
canon markdown audit --json
canon labels sync --check --json
canon labels audit --all --json
```

Each read answers its own part of the report:

- The first answers five domains, being `skew`, `domains`, `seeds`, `tooling`, and the layout fields `unmigrated`, `superseded`, `unmovedSurfaces`, and `reverse`
- Its `hooks` and `permissions` fields each answer one question of the harness domain, and `userSettings` names what an older canon left in the user's own settings
- The second deepens a domain the first read only counts
- The third lists the pages past a length cap
- The last two read the label map, the fourth against the remote's labels and the fifth against every file

Skip the last two where the target holds no `canon/config/pr-labels.toml`, and pass neither a path. Where it holds one, read `${CLAUDE_SKILL_DIR}/references/labels.md` for what each answer means.

Then run `canon records validate <kind> --json` once per record folder the target carries, taking `<kind>` from what is present under the record root rather than from a list held here.

### The tooling read takes a stack, always

The tooling comparison runs last, because it needs a value the first read returns. Take `<stack>` from the first name in the report's `tooling.chain`, which records the stack nearest the target, and pass it:

```bash
canon tooling diff <stack> . --json
```

Refuse the domain and report it unread when `chain` names nothing, rather than running the command bare. A bare call reaches the stack prompt, which refuses a headless caller, so it would report nothing about the domain.

### Domains come from the report

Read every installed domain from the catalog the report returns rather than from a name written into this body. `domains` enumerates what the target stamped, so a later domain reaches this report with no edit here.

## Step 2: report each domain

Report the six in this order, one section each, per `${CLAUDE_SKILL_DIR}/references/domains.md`:

1. Toolkit version
2. The `canon/` folder
3. Governance rules
4. Tooling
5. Seeds
6. The Claude harness

Give each section three things and nothing else: the state, the evidence the state was read from, and the command or skill that repairs it. Naming the repair is not running it.

### Unread is not current

A refused command, an absent key, or a subcommand the target's binary does not carry leaves a domain unread. Report it as unread, name which read could not be taken, and name the cause. Reading an absent key as an empty answer reports a clean target to a project nothing looked at, which is the failure this report exists to replace.

The version domain is what makes that case legible rather than mysterious. A target a release behind is missing verbs the other five sections call, so the version section is read first and its state explains every unread section under it.

### No verdict across the six

Report a state per domain and no number over them. Five sections answer from verbs and the sixth from nothing, so any roll-up lies about the sixth.

`canon inventory` is absent from the six, since its subject is a target's own routes rather than what the toolkit ships.

## Step 3: stop at the report

Repair nothing, write no file in the target, and open no pull request. A wave decides what to fix after reading this, and a check that repaired as it read would leave the reader unable to tell a finding from a fix.

## Output

Lead with the table, then one detail block per domain that is not current or holds a leftover permission, a leftover user setting, an outdated starter file, or an unused label prefix:

```markdown
Target check: `<path>`, against canon `<version>`.

| Domain           | State                     | Evidence                                                          |
| ---------------- | ------------------------- | ----------------------------------------------------------------- |
| Toolkit version  | current / behind / unread | `skew.installed` against `latest`, pages past a cap               |
| `canon/` folder  | current / behind / unread | the layout fields, including `unmovedSurfaces`                    |
| Governance rules | current / behind / unread | the per-state counts                                              |
| Tooling          | current / behind / unread | what a sync would change, label findings, each starter file cause |
| Seeds            | current / behind / unread | the per-state counts                                              |
| Claude harness   | behind / unchecked        | `hooks`, then `permissions.leftovers`, the rest unread            |

No overall verdict. The harness row is never passing, being behind or unchecked.
```

Mark the harness row `behind` when `hooks` names an unwired entry, carries a `retired` entry, or reads `unreadable`, and `unchecked` otherwise, since no verb reads the rest of it.

- A leftover permission never moves that row, and neither does a `userSettings` one. The detail block lists the first with its `removal` and the second with its `command`.
- A starter file's cause never moves the tooling row either, since the project owns the file. Its detail block names each `stale` and `unattributed` one.
- An unused label prefix never moves that row either. Its detail block lists each one.
- A domain left out of the table reads as a domain that passed, which is the one shape the row exists to prevent

Close on one line naming `/canon:target-update` as the skill that applies the catch-up, when a domain reads behind and `target-update` did not invoke this check.

### A repair outside target-update

A session then told to apply a repair itself passes `canon:session-worktree` the name `## Toolkit sync branches` states in `${CLAUDE_SKILL_DIR}/../git-branch/references/branch.md`. This check still cuts no branch.
