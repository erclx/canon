---
title: Orchestrator refill runbook
description: The queue-refill procedure run after a merge, on a thin ready list, or mid-wave, its report, and the rules for writing the board
---

Run this when `## Refilling the ready queue` in the skill body names one of its three triggers. `orchestrator-sweep.md` wraps it for a batch of merges and adds the plan re-verification that a merge invalidates.

## The mid-wave trigger

The third trigger reaches a window the first two cannot. A session with three workers mid-build has merged nothing and watched its ready list sit still, so both reactive triggers stay silent across the one stretch where planning costs nothing, and the wave finishes into an empty `## In flight`.

- Nothing starts this pass, as nothing starts the review poll, so it holds only while the session applies it
- It counts unclaimed plans against workers rather than reading step 5's reserve, which is sized for one worker finishing and falls short of a wave landing together
- A plan a worker already took serves nobody who finishes next, so counting it lets the queue read full while it is about to empty
- How many to write past that floor is the parallelism call rather than a count of free slots, and `## Parallelism` in the skill body states what binds it

## The after-merge checklist

A merge trigger runs six things in order, whoever ran the merge, since the refill reads a tree only a pull makes current and the `post-merge` hook archives nothing until one lands.

1. Confirm the pull landed, per step 1 below, and pull by hand on `skipped` or `refused`. Read `board` beside `pull`, and run its `next` when it is set, per step 4 below.
2. Read the runs the merge started on `main` to their end, per `orchestrator-main-run.md`, before reporting the merge as settled. They run in the background, so go on to the next step.
3. When the merge was a release pull request, run `orchestrator-release.md`'s after-merge checks and any upgrade it names. Only a prompt that needs what the release changes waits for the upgrade.
4. Read what the hook archived under `.canon/tasks/archive/` and `.canon/plans/archive/`.
5. Run the rest of the refill below.
6. Re-check each queued plan against the new head, per `### 3. Verify the plan against the tree` in the skill body.

## Running the refill

1. Read the `pull` field of each merge record since the last sweep before reading any history, since a main behind its remote reads every later step off a stale tree.
   - `pulled` means the main worktree is current and the `post-merge` hook ran
   - A `<lockfile> changed in this merge. Run <install>.` line, from the merge or a hand pull, means nothing was installed. Run the printed `<install>` in the main worktree before step 2.
   - `skipped` or `refused` means neither happened, so run `git pull --ff-only` in the main worktree once its `reason` is cleared, such as a dirty tree committed or a branch checked back to the trunk
   - A merge whose record nobody read, such as one the operator ran by hand, takes the same hand pull
2. Run `gh pr list --state open` and `git log --oneline -8`. Report any pull request whose review has not been posted and stop for that one first.
3. For each pull request merged since the last sweep, place every finding it produced, and never leave one in a pull request thread alone.
   - A finding that changes a rule goes to the standard or rule that states it
   - One that changes another task goes to that task's Findings, and one that overturns a groundwork lean to that folder marked answered
4. Archive what closed.
   - A task whose outcomes are all `[x]`, or all `[x]` beside `Operator check:` lines, and whose pull request merged is archived by the `post-merge` hook through `canon tasks archive`, plans included
   - The merge record's `board` names the task and its state. On `ready`, run its `next` once step 3 has placed the findings, unless a hand pull has archived the task since.
   - On `blocked`, clear the `reason` and then run `next`. An `earlier-slice` clears only when the later pull request merges, though `next` still archives the plan of the slice that landed.
   - Run `task-complete` to archive one the hook left in place when no record names it
   - A task whose outcomes are standing policy never closes, so hand it to a worker to encode the policy where it is enforced, then cut the outcomes with the reason and archive once that branch merges
   - Encoding it from this session would write a tracked file, which `## Boundaries` in the skill body forbids
   - An outcome marked `- [ ] Operator check: <outcome>` never blocks the archive, so leave it unticked
   - Read the archived `Operator check:` lines into the report's `Operator checks:` line. Put a `(decision)` one a command can do as one yes or no, run it on a yes, and change nothing on a no.
   - Run each `Controller check:` bullet under `## Verification` in a merged task's plan, archived or not, and report what it returned
   - A merged task whose only open outcomes another repository owes, or that an operator owns and nobody marked, never archives, since `canon tasks archive` refuses `open-outcomes`
   - Strike each one through `canon tasks outcome <stem> --cut <n> --reason <reason>`, then archive. The verb keeps the checkbox, so every later position still names the outcome it did.
   - Strike only an outcome the operator or another repository owes. An open outcome this repository owes stays on the board, and the task stays with it.
   - Send a struck outcome that another repository owes to that repository's orchestrator through `session-relay`, which resolves the address
   - Let the receiver file it with `task-create` on its own board, since `task-create` here would file it on this board
   - Name it in the report for the operator when no such session is live
   - List every struck outcome in the report's `Struck:` line, so the work is carried by a named owner rather than lost to the strike
   - Then run `canon sessions reap <stem> --remove --json` for each merged task, archived or not, so its worker and reviewers stop, leave the agent view, and the view keeps to live work
   - The verb skips an interactive, talk, or controller session, the caller, one a live task still records, and a busy one on a task whose pull request has not landed
   - Pass `--keep <sessionId>` for a planner `.canon/dispatch/launch.md` keeps open, since it takes rows filed later
   - List the wave's hand-launched sessions on the `Close by hand:` line once, after its last row merges or leaves it, and leave a kept planner off
   - Read each row's `sessions[].outcome` and `reason` rather than stopping a session by hand, since a stop reads `merged` or `planned` where the task alone showed it finished
   - Treat a stop reading `shell-dwell` as unproven, since only a long-held shell showed it, and relaunch the session when its work is unfinished
   - List what it stopped in the report's `Reaped:` line, naming each `shell-dwell`, any `failed` row with its `detail`, and each listener the record's `listeners` ended, by port and path
5. Read `.canon/tasks/priority.md` and count the `## Up next` rows whose `Waiting on` has cleared, since a blocked row is no reserve. `## In flight` is what is running, so keep one in reserve beyond it.
6. Promote from the top of `## Needs a plan`, where the last sweep recorded what to plan next.
   - Depart from that order when something changed under it and say what, since a position nobody honors is the ordering going stale
   - The order is set by whether a task establishes functionality, so prefer one that adds or proves a mechanism over one that trims, tidies, or audits
   - Re-take the demotion half of the board-or-backlog call while the file is open, parking a row no longer near-term in `.canon/tasks/backlog/` per the standard's test
   - The promotion half is `orchestrator-parked.md`'s full walk over every backlog row, and a row it clears already sits at the bottom of `## Needs a plan`
7. Before promoting a candidate, test it against every running task under the conflict check in `orchestrator-dispatch.md`.
   - Serialize it behind a task only on one of that check's holds, and name the hold
   - A path the two merely share is promoted beside it, named so the merge order plans the rebase
   - Leave a row its intake holds, per `### A row its intake holds` below
   - A candidate held by something outside the tree stays put whatever the check shows, since clearing a conflict leaves an external condition standing
8. Write a plan for each newly promoted task with `plan-change`, carrying the in-flight constraint that `## The loop` in the skill body states, then fill the picks the link left blank and report:
   - Run `canon tasks validate --json` and record a pick through `canon tasks launch` for each `launch-unstated` row, per `## Pick the model` in `orchestrator-dispatch.md`
   - Take its route from `.canon/dispatch/launch.md`, where that file names the role
   - Run it after the links, since a promoted row gets its plan only at this step
   - The finding refuses nothing, so a row left unfilled still waits on its pick before it dispatches
   - Run `canon tasks waves --apply --json` once the plans are linked and after every merge. It starts at 1 when no planned row has a number. Add `--first <n>` to start past a lowest wave still building.
     - It writes each planned row's wave number under any limit `launch.md` saves, and cuts each wait whose task merged. It launches nothing, so a held row still waits for the operator's word.
     - Report every row under `changed`, since the split knows nothing of a row the operator placed on purpose, and the next run renumbers one put back by hand
     - Name each of the `stops` under `suggested` when its `even` is false
     - Reword a `kept` wait marked `wording` through `canon tasks block`, and leave an `unconfirmed` one for the next run
     - Read the edges of a row `left` as `cyclic` from `cycles` on the plain `canon tasks waves --json`
   - The block below carries each pick on its `Launch filled:` line
9. Under the attended run of `orchestrator-unattended.md`, fill each freed slot with the top row whose dependencies have merged, without asking, and print it on the `Launched:` line below.
   - Read the dependencies from `canon tasks waves --json`, and leave a row listed in `behind`, which waits on a held row
   - A hold in that section stops the launch, and the row stays in the report
10. Run `canon records push --json` in the main worktree and read the backup off its record, since the merge line that reports a refusal scrolls past unread.
    - `ok: true` reads `current`
    - A refusal carrying `overdue: true` goes among the decisions under `## Every later turn` in `orchestrator-output.md`, naming the `reason`, the `refusedSince` date, and each `blocked` path
    - A refusal carrying `overdue: false` goes on the `Backup:` line alone
    - Leave the line out on `no-repository`, on `busy`, and on a refusal carrying no `refusedSince`, which an older binary writes
    - None of those says how long the backup has stopped, and none proves it healthy

```plaintext
Findings placed: <finding> → <destination>
Archived: <task>
Reaped: <session names stopped, with any shell-dwell reason>, failed <session: detail> or none, listeners ended <port in path>, unread, or none
Close by hand: <session names, once the wave has no row left>, or not yet
Struck: <outcome>, owed by <operator or repository>, <reason>
Operator checks: <outcome>, left unticked on <task>
Controller checks: <check>, <passed or failed> on <task>
Launch filled: <task>, <role, model, effort, route> or none
Waves: <rows per wave>, moved <task: old wave to new> or none, cut <task: settled wait> or none
Launched: <task> into the freed slot, or none (attended run only)
Promoted: <task>, touches <surfaces>, parallel with <task>, sharing <paths or none>
Serialized: <task> behind <task>, held on <dependency, contract, relocation, sweep, or reason>
Backlogged: <task>, because <what stopped being near-term>
Ready now: <tasks with plans, and what each waits on>
Backup: current, or <reason> since <date>, overdue, blocked <paths>
```

That block is the detail. Lead the reply with the three slots under `## Every later turn` in `orchestrator-output.md`, so the human reads what they own before the evidence for it.

- A task editing `canon/context/` entries wholesale is a sweep under the conflict check and holds every other task, since the root instruction file requires each task to update its own domain entry
- Do not promote a task to fill the queue when nothing qualifies. A thin queue is a real answer and it beats a plan nobody needed.

### A row its intake holds

Before planning a row by any route, read the newest `Reach:` line in the `00-overview.md` of its task's `Intake:` folder. A line reading `rows` means the operator kept each plan for another word, so leave the row unplanned and name it to them until they ask for that plan. No line, `plans`, and `builds` hold nothing here.

## Writing the board

Write `.canon/tasks/priority.md` through the `canon tasks` verbs alone, each reading the file once, rendering every table, and writing it once. Beside this session, `canon tasks archive` drops a shipped row and `plan-link` promotes a parked one.

| Move                                        | Verb                                                       |
| ------------------------------------------- | ---------------------------------------------------------- |
| A backlog row onto the board, or across     | `canon tasks place <stem> --group <group> --waiting "..."` |
| A row down to the backlog                   | `canon tasks place <stem> --group backlog`                 |
| A planned or planning row to `## In flight` | `canon tasks promote <stem>`                               |
| A row up or down inside its group           | `canon tasks move <stem> --before <stem>`                  |
| What a row waits on, or why it sits there   | `canon tasks block <stem> "<reason>"`                      |

The points below govern writing the board through those verbs.

- `place` moves the file into or out of `.canon/tasks/backlog/` in the same call, so a task never sits on both surfaces or on neither
- A demotion takes no position flag or `--waiting`, and refuses a row under `## In flight`, so withdraw that row's work first
- Put the reason a row sits where it does in its Waiting on cell through `block`, since a row promoted with the cell left alone carries an order the next sweep cannot check
- Run `canon tasks validate` after any move, which reports a hand edit the verbs would have refused

### Columns and read-back

The verbs derive the Task, Touches, and Plan cells from the task file and its live plans, so a later reader checks them rather than reasoning again.

- `place` and `promote` refuse a row the target group's test fails, so a Plan cell never leads `auto-ship` to no plan and spends a dispatch
- A Touches cell differing from its plan's list is `touches-stale`. Change the plan's list rather than the cell, and step 7's hold call reads the result.
- Read the board back after a write, since the row that lands is the row a worker acts on

### Stale plan pointers

A Plan pointer goes stale from a merge this board never sees. The `post-merge` hook moves a plan to `.canon/plans/archive/` through `canon tasks archive` and rewrites the citation in the archived task file alone.

- A row for a task still on the board keeps pointing into `.canon/plans/` at a file that has moved, until the next verb call re-derives every Plan cell from the live plans
- `task-complete` marks outcomes on each worker's branch and moves nothing, so the move lands at the merge
- The board then reads as correct until a pointer is followed
