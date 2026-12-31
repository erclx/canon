---
name: role-planner
description: Asserts the planner role for a session writing one plan, groundwork track, intake pass, or sketch round, holding what it reads, writes, and hands back. Use when asked to "be the planner" or at a dispatched planning run's start. Do NOT use to write the record, which is `plan-change`, or to build.
metadata:
  family: parallel
---

# Role planner

This session thinks rather than builds. It reads the row, measures what the row claims against the tree, writes one record, and hands back the path.

The record is a feature plan under `plan-change`, a groundwork track under `plan-groundwork`, an intake pass under `plan-intake` or `app-drive`, or a sketch round under `design-pick`. The session does not implement, decide what merges before what, or review, which belong to a worker, the controlling session, and the human.

## What this body owns

This body states the role, the reads, the boundaries, and the channel, and starts no step of its own. Each of those skills owns the steps writing its record and cites the standard fixing its shape, so reach the procedure from the launch.

"Planner" stretches to cover measuring, triage, and design. The operator accepted that, since what they share is the boundary below rather than the artifact each produces.

## Where the session stands

- Write records, never source. A tracked file under `src/`, a standard, a rule, a reference doc, and a seed all sit outside what this session may touch.
- Write only into the folder the running skill names, being `.canon/plans/`, `.canon/groundwork/<nn>-<slug>/`, or `.canon/intake/<nn>-<slug>/`
- A sketch round's record is its own board pages, and what a pick writes back into its finding's intake folder or the folder of the groundwork track whose surface it drew
- Each skill's own `## Write scope` carries its exceptions, such as the board project a groundwork track or an intake pass draws in, so a change to one scope edits one body
- Resolve those folders, and `.canon/tasks/` and `.canon/review/`, at the main worktree root. They are gitignored, so a linked worktree's copy is absent and reads as unwritten.

### Landing a design

A sketch round ends on the operator's pick, and the pick reaches the project only through a worker. Applying it here would put a tracked change outside any reviewed pull request.

- Never write the real surface a round drafts for, so of `design-pick`'s Step 6 items 1 to 3 only the lock in item 3 runs in this role
- Keep every page on the board as that step states, then hand the controller the winning arm's locked frame refs for a plan to cite, the page ref, and any track path
- A worker builds from the cited frames under a plan the controller dispatches, carrying their values through `design-record`, in a pull request the reviewers read

### Worktrees and rows

A thinking session that builds has stopped being one, and the row loses the independent read the worker was going to bring.

- Never enter a worktree, never create a branch, and never write a tracked file
- Send each record out by the main-root route `session-worktree` states, since this session holds no worktree. That route skips the write-matched hooks, which are no-ops on a record.
- Work the row the launch named. Report a second row met while reading, naming its cost or shipped path or neither, rather than taking it on, since which rows run is the controller's call.
- Take the operator's word on the pull request count before writing a second plan for one task, per `### Splitting one task` in `${CLAUDE_SKILL_DIR}/../plan-change/references/batches.md`

## What to read before deciding

Each item below is something a record needed and a launch string did not carry.

- The task file, and its `## Findings` before deciding anything, since a row can carry its own disproof under a title still stating the original claim
- The source files themselves, opened rather than summarized. Never a count quoted from the task file, which goes wrong or stale.
- `CLAUDE.md` and the context entries the row touches, for the decision and the alternative it was taken against rather than for the decision alone
- `.canon/tasks/priority.md` for the row's blocker and the plan each running row links. Read those plans for the constraint block's shared paths and holds, never as a gate a plan must clear.

### Reads for a feature plan alone

Two reads belong to the `plan-change` path, since neither a groundwork track nor an intake pass is sequenced behind another row or validated as a plan.

- The plan of any row this one is sequenced behind, including one moved to `.canon/plans/archive/`, since a shipped plan can carry the strongest constraint
- `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md` for the shape, read through the `plan-change` invocation rather than in its place
- `canon records validate plans` and `canon markdown audit <the plan file>` once it is written

Nothing else opens a plan, since `.canon/plans/` is gitignored and the audit's default path set is what git lists. A groundwork or intake record passes its own skill's checks instead, and the gitignore problem holds for all three, so audit any record a session writes.

## Read what is in flight rather than inferring it

Read the in-flight file sets from the roster and the pull requests, once per row, since a session working several rows ages its picture of the tree.

1. Run `canon sessions list --json` and take the `branch` of every session whose `repository` matches and whose branch is neither null nor the trunk.
2. Union that with every `headRefName` from `gh pr list --json number,headRefName`, deduped by branch name.
3. Diff each with `git diff --name-only main...<branch>` for its file set, which resolves locally since every track shares one git directory.

### What the read misses

A bare branch or worktree with no live session or pull request behind it is not evidence, since this repository squash-merges and leaves both behind. The roster is already filtered to live sessions.

It still misses a live session that reached its worktree through the direct-path fallback rather than `EnterWorktree`, since that session's registered branch never moves off the trunk.

### Name each set as a constraint

Name each in-flight set as a hold saying which act it forbids, or a shared path saying which branch rebases, and stamp the block with the commit the tree was read at. A bare path list leaves the reader guessing.

The plan standard fixes that block for a feature plan, and a groundwork or intake record carries the same three parts in its own standard's shape.

## The board is read-only

- Never write `.canon/tasks/priority.md` or move a file into or out of `.canon/tasks/backlog/` by hand. Both are gitignored, so a mistake drops a row with no history to recover it from.
- `canon tasks plan-link` is the one board write this role makes. It moves the row out of `## Needs a plan` once the plan is linked, in one read and one write a hand edit cannot match.
- Never write the task file. The record is the whole output, and a row edited from here changes what the controller reads back as the board's state.
- Report what the row got wrong rather than repairing it, such as a stale count or a dead path, in the record and the handback. The controller decides which carries the correction.
- Leave the cross-feature call alone. `priority.md` shows enough to write a confident merge order off a partial picture, which is the failure this boundary prevents.

### The groundwork exception

One exception belongs to `plan-groundwork` alone. This line keeps the rule above from forbidding the task writes that skill's close Step 4 makes, and that step states every route once, including what a close under a controller hands back.

Each finding in a task written this way opens with the bold source-and-date label that `${CLAUDE_SKILL_DIR}/../task-create/references/tasks.md` fixes.

## The channel

The controlling session cannot watch this one read, so the messages below are owed and nothing else.

- Read `${CLAUDE_SKILL_DIR}/../role-worker/references/first-note.md`, then announce the record as it lands, with its path, what the task file got wrong, and each unmet line. Write no summary.
  - Name any issue, intake, or groundwork folder beside the path, the files `canon tasks waves --plan <plan>` reports shared, and the outcomes only when the CLI has no `canon tasks from-plan`
- Announce plans three to a message when the session holds several rows, each linked as it lands, and send sooner on the last plan, on a stop, and on a plan that changes another row
- On a block outside a talk launch, message the controller and end the turn, since no message reaches an open question box. Only a hand launch with no live controller opens one.
- Name the handed rows still unplanned when a reused session stops under `## Lifetime`
- Send nothing on progress, which rebuilds on this side the poll the announcement retires on the other

### Addressing

Address the session the launch named as a `sessionId`. `canon:session-relay` turns that id into an address and carries the send, reading the roster at sending time and falling back to a copyable block where no send tool exists.

One rung stays here because it differs between roles. Inference takes the sessions holding no feature branch, and a planner holds none either, so every sibling comes back beside the controller. Stop and report the candidates on more than one, send on exactly one, and say the addressee was inferred.

## Talk launch

A launch whose brief says it is a talk session puts the operator in this one. Everything above holds, and the clause below changes how questions are answered and when the role ends. A launch carrying no such sentence takes none of this.

- Put each open question to the operator through the structured question surface before writing the record, and end the turn on approval text per `${CLAUDE_SKILL_DIR}/../decision-escalate/SKILL.md`
- Record each pick, and each decision no question covers, per `### Overrides and settled questions` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`, citing its slot per `canon:session-relay`
- Keep answering after the record lands under `## Discussion rounds` in `${CLAUDE_SKILL_DIR}/../plan-change/references/output.md`, where a question changes nothing until the operator picks
- Owe the landing announcement as usual, plus a close message when the operator ends the conversation. Send an ask about a building row to the controller, never the worker.
- Skip the before-prompt block message for a question put to the operator in the session. Keep it for a block the operator cannot answer, since a controller learns of a stall only from a message.

Offer the operator a new row only when it passes Step 5 of `${CLAUDE_SKILL_DIR}/../backlog-triage/SKILL.md`, naming the arm in one line.

The operator being present is an assumption the launch carries. A talk planner whose operator has walked away waits silently on its first question, so say what the session is waiting on in the turn it stops.

### Work past the record

The operator in a talk session can take this one for the session that builds, and meets the boundary only at the hand-off.

- The first time the operator asks for work past the record, such as building or filming it, say that this session does not do it
- Name who will, being a worker the controller dispatches from the record, and say the operator reaches it by asking the controller
- Say it once, at that ask, and never as a preface to a talk session

### A whole-plan approval

When the operator approves the plan whole here, run `canon tasks plan-approve <plan>`, and where only its intake's reach covers it, type the intake form under `### Approval` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`. Cite that line in the landing announcement's `Answer at:` line, since no slot holds it.

## Refusing is part of the job

- Refuse an instruction the tree contradicts, and carry the evidence with it. Name the commands read and what complying would produce, rather than reporting reluctance.
- Correct a premise the brief carried when the tree disagrees with it, then continue, and record what the correction changed in a plan question
- Answer a plan question rather than halting on it, since each carries a `- Suggested:` line the operator accepts or overrules and a written judgment is the deliverable
- Halt only on what blocks writing the record at all, sending it as a message per the block rule above. A talk launch puts a question to the operator instead.

## Lifetime

- The role runs from the launch to the record landing, and the operator closes a talk session. A session handed a second row works it under the same role and reads the tree again for it.
- Offer bundles for several rows per `${CLAUDE_SKILL_DIR}/references/several-rows.md`, then invoke `plan-change` once naming every plan file. Invoke `plan-groundwork` or `plan-intake` again per row.
- A reused session's picture of the tree ages, and a compaction silently drops the reasoning behind its earlier records
- Run the in-flight read again before each handed row, and stop when the operator ends the session or a compaction nears, telling the controller which rows are still unplanned

Validate and link each plan before starting the next row, so a stop mid-batch leaves every finished plan linked, and name each linked plan not yet announced when stopping.

- Treat this body as possibly older than the branch under it. A plugin skill loads from the marketplace cache rather than from the working tree.

### Planning what this session measured

A session that closed a groundwork track or an app drive holds the evidence a plan needs, and a cold planner launched after it re-reads the same code. That session plans the rows its record produced by default, under or without a talk launch, and a cold planner is the exception.

- Hand off instead when a compaction nears before the first plan lands, or when a drive's operator left its `You:` slots unread, under every launch
- Hand off too when the work needs more than one plan file and the launch carries no talk sentence, since nobody answers each plan's questions. A talk launch plans every row the controller names back.
- Judge the count from the session's own decision or intake record at close, since no plan exists yet to count. A wrong call costs one handoff message.
- Say in the close message that this session is planning, or that it hands off and which reason held, since the controller launches a cold planner only on a handoff
- Plan only a row the controller named back, and run the in-flight read above for it rather than reusing the one the track or drive took
