---
name: task-create
description: Creates a task file in `.canon/tasks/` with the filename, phase label, and frontmatter the standard requires, and declines one decided against. Use when asked to "add a task", "put this on the board", or "decline that task". Do NOT use to mark an outcome or archive a task, which is `task-complete`.
metadata:
  family: decide
---

# Task board

Owns the two operations that decide a task: bringing its file into existence, and declining one decided against. `task-complete` settles a task once its work exists, so do not mark outcomes, archive, or move a plan by hand here.

Read `${CLAUDE_SKILL_DIR}/references/tasks.md` before writing any file. It holds the filename convention, the frontmatter contract, and the file format. Do not work them from memory.

## Guards

- Resolve the board at the main worktree root the way `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md` states, falling back to `pwd` outside a git repo
  - The board is gitignored scratch shared across worktrees, so a linked worktree writing its own `pwd` creates a second board nothing reads
- Filing and declining run through `canon tasks` commands, which resolve the root themselves. A file written by hand is a main-root write, so it goes out the way `session-worktree` states.
- If `.canon/tasks/` does not exist at that root, stop: `❌ No .canon/tasks/ board. Run canon claude init to set it up.`
- Never hand-edit `.canon/tasks/index.md`, which a hook regenerates from sibling frontmatter after a write

### Routing the request

Route on the request rather than on a flag. Creating names work that does not exist yet, and declining names a task decided against.

- Archiving or marking outcomes belongs to `task-complete`, so name it and stop
- If the request fits neither, stop: `❌ Ambiguous. Say whether to create a task or decline one.`

### Regenerating the index by hand

Do not run the regen command directly, except after a shell write from a linked worktree or a background session. The hook matches `Write|Edit|MultiEdit` and nothing fires on `Bash`, so those two cases run `canon indexes regen --no-stage --root <main-root> <main-root>/.canon/tasks/index.md`.

## Create

### Decide a task is needed

Open a task only for work that spans multiple sessions or has real dependencies, and handle a small edit immediately without one.

- Add no task for work already completed, since git shows it
- Give a task needing execution detail beyond its own file a plan in `.canon/plans/`, linked by its `Plan:` line

### Step 1: require an origin

Every task traces to a plan, a groundwork folder, an intake folder, or a GitHub issue. Ask for it when the request does not carry one, and stop rather than guessing: `❌ No origin. Name the plan, groundwork folder, intake folder, or issue this task comes from.`

A task with no origin is lost context or work nobody decided to do, and creation is the only moment the invariant is enforceable. Accept an origin in the conversation itself only when the user says so, recording it as a finding that quotes their words rather than a link line.

### Stop a worker before it claims a label

A session that asserted `canon:role-worker` this run, or whose own name in `canon sessions list --self --json` starts with `worker-`, stops here. It claims no label and writes no file.

- Report the row's title, its origin, and the surface it would take to the controlling session instead, since placing the row is that session's call
- The guard sits ahead of Step 2 because filing reserves a label on disk, so a later stop leaves a reservation nothing uses
- It names the worker role alone. Whether a closing groundwork track reaches this skill is `plan-groundwork` close Step 4's call, and a planner under a controller never does.

### Step 2: word the task

Write a title, one sentence on what is wrong or missing and who it affects, and the outcomes, in the terms `${CLAUDE_SKILL_DIR}/references/tasks.md` sets. A task with a plan takes all three from it, so only the title may need wording.

### Take outcomes from an intake item

Write the outcome of a row citing an intake item from that item's `Fix:` line, read through `canon intake list <slug> --json` and never from a relayed summary. Drop the class prefix such as "plan-worthy", and carry a narrowing from the `You:` line beside the fix. A bundled row takes one outcome per item.

Never promote an item the record lists as `pendingPick`, since its answer waits on a pick and decides nothing. Leave it out of a bundled row and name it in the report.

### Step 3: pick the surface

A task file with no row is a dropped task, so name its surface before filing it. The test is in `${CLAUDE_SKILL_DIR}/references/backlog.md`, and the board shape in `${CLAUDE_SKILL_DIR}/references/board.md` beside it.

- A task plausibly planned within the next few waves goes under `## Needs a plan`, as `--group needs-a-plan --waiting '<reason>'`
  - State what it ranks against in the reason, in the words `### The needs-a-plan cell` of that board reference lists
- Any other task is parked in the backlog, which is unordered, as `--group backlog`

### Check for a live orchestrator

Check the roster before placing the task. Read `canon sessions list --self --json` for this session's own `sessionId` and `name`, then match a row in `canon sessions list --json` against three tests.

- Its `repository` matches this session's own, and its `sessionId` differs
- Its `name` starts with `orchestrator-`, the convention every hand-launched controller here uses, which excludes every `worker-` and `planner-` session
- Treat a refusal from either call the same as a roster read that failed

| Roster read                                                                | Act                                                                                                   |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Found**                                                                  | File with no `--group`. Report the surface and reason, and message that session so it places the task |
| **Not found**, and this session's name starts with `worker-` or `planner-` | File with no `--group`, since both role bodies ban a board write. Report the task and its surface.    |
| **Not found otherwise**, or the read fails                                 | Pass `--group`, so the command places it. A failed read looks like a solo project.                    |

Say which branch fired and why in the report. A placement with no stated reason is one the next sweep re-derives from nothing.

### Step 4: file and place it

Run `canon tasks file`, which claims the label, writes the file, places it, and refreshes the task list in one call. Claude Code's tool permission dialog is the confirmation gate.

```bash
canon tasks file --title '<title>' --problem - --outcome '<outcome>' --issue <n> --group needs-a-plan --waiting '<reason>' --json <<'TEXT'
<what is wrong or missing and who it affects>
TEXT
```

- Name the origin with `--issue`, `--intake`, or `--groundwork`. An origin the user gave in conversation goes in `--origin` as their own words.
- Repeat `--outcome` for each outcome, and use `--check` for one only the operator can check
- Leave `--group` and `--waiting` out when Step 3 says to file with no row. The record's `next` is the command that places it.
- Move a placed row against its siblings with `canon tasks move <stem> --before <stem>` or `--after <stem>`
- On a refusal, branch on the record's `reason`. It left no file and no row, so fix the input and run it again.

A task whose plan exists goes through `canon tasks from-plan <plan> --json` instead. Where Step 3 allows a placement, run `canon tasks place <stem> --group up-next --waiting '<reason>'`, since a planned task cannot sit under `## Needs a plan`, or `--group backlog` to park it.

Either command returns the task's line in the task list as `line`, taken from the first sentence of the text. Read it back, since a short, vague line gets no warning.

- When it does not tell a reader what the task is about, or the record carries `lineFaults`, reword `description:` in the task file as a main-root write, then regenerate the index
- Say what is wrong or missing in the new line, in under 200 characters and without naming two files

On `no-outcomes`, an older plan states none, so take the hand steps below and link the plan.

### On an older CLI

An unknown command error means the binary predates `canon tasks file`, so do its steps by hand.

- Claim the label with `canon tasks next-label --claim --json` and take its `label` field, running it again on `label-contended`
  - On an unknown `--claim`, stop and report it, since a bare read lets two sessions take one label
- Never derive the label from a version file, since `${CLAUDE_SKILL_DIR}/../git-commit/references/versioning.md` permits free renumbering
- Write `.canon/tasks/vXX.Y-<slug>.md` in the format `${CLAUDE_SKILL_DIR}/references/tasks.md` fixes, as a main-root write
  - Double any apostrophe inside the single-quoted `title:` value
  - Include a link line only when the file or folder it names exists, and no `Pull request:` line, which `git-pr` adds
- Place it with `canon tasks place <stem> --group <group>` where Step 3 allows it

### Step 5: report unlinked origins

Scan for work that has been decided and would otherwise be forgotten. Three origins carry it, and every run reads all three.

- List `.canon/groundwork/` and run `gh issue list --state open` when a remote is configured, then grep the board for each track name and issue number
- Read the dumps through `canon intake list --json`, which reports items, open, unread, and malformed per folder, and parses the contract `${CLAUDE_SKILL_DIR}/../plan-intake/references/intake.md` fixes
- Grep `.canon/tasks/`, `.canon/tasks/archive/`, and `.canon/tasks/declined/` for each folder slug, since a dump with no live task is usually promoted and settled

A dump is the stronger case for this scan. A track holds one question and stays visible, while a dump holds dozens of verdicts left with nothing carrying them forward.

### The four dump states

Those reads give four states, and the first three earn a line each.

| State                                                                   | Report                                                               |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Every item answered, `malformed` at zero, nothing on any board cites it | Decided work nobody promoted, which is what this step exists to find |
| Unread items                                                            | Waiting on the operator rather than forgotten, in its own wording    |
| `malformed` above zero                                                  | A file to repair, since no verb reaches an item with no answer slot  |
| The archive cites it                                                    | Promoted and shipped, so nothing                                     |

The first state tests two counts because a malformed item is neither unread nor answered. Reading `unread` alone reports a broken file as decided work nobody promoted.

The counts read a pending pick as answered, so open each folder in the first state with `canon intake list <slug> --json`. Report its `pendingPick` items as waiting on a pick, and as decided work only what is left.

### How to report it

Say which read fired, since "No task points at this" is true of every state and useful about none of them.

- Report rather than prompt. A track can open long after its task would have been written, so an offer per origin is noise on most runs.
- Say the origins were read even when nothing comes back, since a silent clean pass looks like one that never ran

## Decline

Read `${CLAUDE_SKILL_DIR}/references/decline.md` when the request names a task decided against. It carries gathering the reason, the `canon tasks decline` call, the route for each refusal, and the prose to clear afterwards.

Never move the file, edit `priority.md`, or regenerate an index by hand, since the command owns all three.

## Output

Emit the full relative path from the project root for every file written or moved, since a bare filename names a file the reader cannot open. A create run reads `${CLAUDE_SKILL_DIR}/references/create-report.md` for the report block and when each part drops. A decline run skips it.

A refusal reports the reason and the resolution the mode's reference routes it to under its Step 3, on one line each.
