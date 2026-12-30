---
title: Orchestrator dispatch runbook
description: The plan-answer gate, the collision check before a self-dispatch, the conflict check against the tracks in flight, the branch the launch names, the one model and effort test applied to each role, the fallback to a human launch, and the loop's stopping condition
---

Run this at loop step 4, for a `## Up next` row whose plan is verified, in place of handing the worktree to a human. The conflict check below is where that row is tested against every track in flight, and it is the one statement of what holds a row there.

## Contents

- [Derive the candidate](#derive-the-candidate)
- [Check the plan waits on nobody](#check-the-plan-waits-on-nobody)
- [Check the branch is unclaimed](#check-the-branch-is-unclaimed)
- [Hold what this pass already launched](#hold-what-this-pass-already-launched)
- [Check for a conflict with the tracks in flight](#check-for-a-conflict-with-the-tracks-in-flight)
- [Pick the model](#pick-the-model)
- [Dispatch](#dispatch)
- [Fall back to the human](#fall-back-to-the-human)
- [Stop the loop](#stop-the-loop)

## Derive the candidate

Run `canon tasks plan-branch <plan> --json` against the row's plan file and read `branch`, `type`, `slug`, and `conforms` off the record. Branch on the record rather than on the exit code, which a shell function wrapping `canon` can flatten to zero.

- `conforms: true`: take `branch` as the candidate, and take `type` and `slug` from the same record for the check below.
- `conforms: false`: the plan's filename breaks a cap in `${CLAUDE_SKILL_DIR}/../git-branch/references/branch.md`. Report which, and hand the row to the human-launch line below.
- `reason: archived`, `no-plan`, or `bad-input`: the row cites no live plan, so repoint the row or fix the citation, since `auto-ship` Step 1 refuses the same file
- Anything else, including no `branch` key or a binary lacking `plan-branch`: treat the candidate as unverified, name the missing reading, and fall back to the human

### Why the verb decides

Never shorten a non-conforming slug here, since a rename parts the branch from the plan filename that `session-worktree` tier 1 and `git-pr`'s plan lookup read back. Re-deriving by prose rebuilds the defect the verb closes, quietly.

- The worker calls the same verb on the same plan at `auto-ship` Step 0, so the checked branch and the taken branch are one string by construction
- Two readings of one plan part on the slug and the type alike, and a check against a branch nobody uses verifies nothing
- The type is fixed at `feat`, which is safe because `git-stage` and `git-pr` read types off the diff and no release reads the branch name
- The cost is a worktree listing where every dispatched branch reads `feat/`

## Check the plan waits on nobody

Run `canon tasks plan-answers <plan> --json` and read `launchable` off the record. Branch on `launchable` rather than on the exit code, which a wrapping shell function can flatten to zero and so read a held row as clear.

- Read `canon tasks waves --json` and hold a row listed in `held` or `behind`, or whose `after` names an unmerged row, since the verb splits a blocker from a ranking phrase
- `launchable: true`: proceed to the branch check, and name each `deferred` label in the launch brief as a value the worker asks the operator for at build
- `launchable: false`: report every entry in `open`, each with its question label and stated reason, and hand the row to the human-launch line below
- Never fill the slot on the operator's behalf, the one move the plan standard forbids outright
- `reason: archived`: the plan sits in `.canon/plans/archive/` and describes shipped work, so repoint the row, since `auto-ship` Step 1 refuses the same file

### Refusals and staging

A refusal, a staged plan, or a short reach holds the row too. An `Approval reach` entry means the operator said how far their yes to the row's intake goes, and it does not cover this build, so they approve the plan first.

- Any other refusal, or no `launchable` key: treat the row as unverified, name what could not be read, and fall back, since a gate reading nothing is not running
- A plan still staging batches in one file with `**Batch N**` sub-headings reports an `open` entry labeled `Batch staging`, so the row waits on a split
- A `Fan-in` entry holds a fan-in set, per `batches.md` in `plan-change`
- A `Stacked sibling` entry means the plan stacks on a live sibling it mostly shares files with, so the row waits on a fold or a `Judged apart from` line

### What the gate reads

This gate runs first because it is the cheapest reading, needing no roster and no ref, and the only one asking about the row itself. It reads the plan rather than a cell describing one, since a cell omitting a renamed path clears a check the tree would fail.

A blank `- Answer:` is not an unanswered question, since `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md` fixes an empty slot as accepting the suggestion. A gate reading every blank slot as open would refuse every plan in the folder.

- The narrow case is `- Suggested: needs your call, <why>` over an empty slot, the form the standard writes where the answer turns on preference
- Two demonstrated paraphrases read the same, `needs operator's call` and `needs the operator's call`

The gate prevents a halt nobody is watching for. `role-worker` correctly stops a session on a question written as needing the operator's call, so a dispatch that never reads the plan lands a worker waiting for a person who does not know it. The dispatch is the defect, not the halt.

## Check the branch is unclaimed

Run `canon sessions list --branch <type>/<slug> --json` and read `claimed` off the record. The field is already the composed answer across the worktree listing, the live roster, and the refs naming the branch, so nothing here re-derives the OR.

- `claimed: true`: report what holds it, `worktree` naming a path, `sessions` carrying a row, or `refs` when the branch exists, and move to the next candidate
- `claimed: false`, `sessionsReadable: true`, and `refsReadable: true`: proceed to the conflict check.
- `claimed: false` with either flag false, a refusal, or no `claimed` key, such as `no-registry` or `no-repository`: treat it as unverified and fall back to the human
- Dispatching on a check that could not be read reproduces the exact collision this exists to prevent

### The refs reading

`refs` catches a shipped row, since a branch behind a merged pull request has no worktree and no session. Without it the check answered clear until a worker refused and named the cost: a second pull request against a merged head, a row citing two numbers, and `canon tasks archive`'s `ambiguous` refusal.

The ref read cannot see a branch pushed from another machine since the last fetch. A `git ls-remote` per dispatch costs 0.438s against 0.001s, so the gap is recorded rather than closed.

## Hold what this pass already launched

A worker registers with `branch: main` and the main worktree as its `cwd` until `auto-ship` Step 0 moves it, which took several seconds on both measured runs. Neither the roster nor the refs name the candidate during that window, so a second check inside it reads clear.

Keep the branch of every row this pass has launched and treat a candidate matching one as claimed, without re-running the check. That closes the window for this dispatcher alone, since a second dispatcher reads only git and the roster, so say so when reporting.

## Check for a conflict with the tracks in flight

No count binds this, and a shared file does not either. Hold a candidate behind a track in flight when any of these five holds, naming the hold and the track, and dispatch it otherwise:

- **Dependency.** The row or plan cites the track as something it waits on or builds over, including a stacked slice on the other's branch.
- **Contract.** One plan changes a contract the other consumes, such as an exported signature, a verb's flags or record, a cited skill step, or a config key.
- **Relocation.** One plan moves, renames, splits, or deletes a path the other writes or reads, which a rebase cannot settle mechanically.
- **Sweep.** One plan rewrites a file or folder wholesale, such as a terminology pass or a `canon/context/` reflow, and the other writes inside it.
- **A stated reason.** A singleton resource, or tracks interacting where no file reading shows, as a row creating a skill does with one counting that catalog.

Read a contract off the changing plan's `**Risks:**`, and both sides of a rename before the colon of a `**Files to touch:**` entry, per `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`. Nothing verifies a stated reason, so it stands only while the dispatcher applies it.

### A shared file is not a hold

Dispatch both and name the shared paths. Read `${CLAUDE_SKILL_DIR}/references/orchestrator-shared-files.md` for how the second branch rebases, the evidence behind that call, and how to read the tracks in flight.

What binds past the five holds is review attention and machine capacity, which `## Parallelism` in the skill body states.

## Pick the model

This section binds every launch shape that names `<model>` and `<effort>`, the planner and both reviewers as well as the step 4 build, none of which pass through that step.

A `claude --bg` session inherits the launching session's model, so an orchestrator on the larger model spends it on every launch. Name `<model>` on each with one test: `opus` where a wrong result is costly and nothing automatic would catch it, `sonnet` otherwise, never `haiku`.

- Read the role's worst failure and whether a test, gate, or review stops it, beside the plan's `## Weight`, never the folder, the plan's length, or its `Touches` count
- Planner: `opus` for a row that changes a contract others consume, spans modules, or needs slicing. `sonnet` for a narrow row, even one inside a hook or governance folder.
  - Planner taking several rows: `opus` at `medium`, and at `high` when any row is heavy or leaves open calls.
- Worker, and the review-address pass against the findings in hand: `opus` where the plan is heavy or leaves a cross-module call tests will not settle. `sonnet` where it is light or pins the fix.
- Code reviewer: `opus` on a heavy plan or where a miss would ship unseen, a change to behavior no test or gate exercises that other surfaces read. `sonnet` otherwise, a one-line hook edit included.
- UI reviewer: `sonnet` by default, `opus` only on the operator's word. `sonnet` is the measured floor, since a cheaper tier passed real defects on that checklist, and no tier above it is measured.

A model or effort the operator names binds for the session until they say otherwise. One saved on the role's line in `.canon/dispatch/launch.md` binds every launch of that role, and a spoken one wins over it.

A plan stating no `## Weight`, or stating medium, dispatches on the role's test alone. Record each pick on the row through `canon tasks launch` right after `plan-link`, with `--override` for the operator's, saved or spoken.

### Effort

Name `<effort>` beside `<model>` on every launch, by the same test. Each model launches at one level and steps up on one condition.

| Model    | Launch at | Step up to | When                                  |
| -------- | --------- | ---------- | ------------------------------------- |
| `opus`   | `medium`  | `high`     | The work is heavy or risky            |
| `sonnet` | `medium`  | `high`     | The plan does not pin the work        |
| `fable`  | `low`     | `high`     | The work is long, hard, or unattended |

`canon tasks launch` refuses `low` on `opus` and `sonnet` unless the pick carries `--override`. The bullets below are how a step-up is judged.

- `high` where the plan leaves a call that no test, gate, or review settles
- `medium` where the plan pins the work or the pass follows a checklist, the UI reviewer's included
- `xhigh` or `max` only on the operator's word
- The review-address pass picks its own level against the findings in hand, as it picks its own model

A launch naming no effort takes the saved setting or the model's default, never the launcher's level, so the dispatcher's pick reaches the session only through the flag. Two things still override it without a word.

- `CLAUDE_CODE_EFFORT_LEVEL` outranks `--effort`, so a machine exporting it runs every launch at that level. Read it first when a session runs at the wrong one.
- A level the model does not support, or one above an organization cap, falls to the highest level at or below it, so the dispatch report can name a level the session never ran at

### The top tier

`fable`, the tier above `opus`, runs only on the operator's word, for one dispatch or as a standing pick for the session. `haiku` stays never. `fable` launches at `low` and steps up to `high` on the table's condition.

## Dispatch

Read `${CLAUDE_SKILL_DIR}/references/orchestrator-launch.md` once every check above clears, and launch from its build template, which sits beside the review-address and planning shapes that skip these checks. A wave the operator gives to one worker and one reviewer launches from `${CLAUDE_SKILL_DIR}/references/orchestrator-wave-pair.md` instead.

Once the launch succeeds, run `canon tasks promote <stem>`, unless `canon dispatch builders` started it, which moves the row itself.

## Fall back to the human

Hand the row to the human-launch line in step 4 instead of dispatching when any of these hold, and name which one. A shared file alone is not listed.

- The plan still waits on the operator
- The plan-answer read could not be taken, or the collision check refused
- The row holds behind a track already out on a dependency, a contract, a relocation, a sweep, or a stated reason

The first is the one that reaches a person rather than the board. A row held on its branch or under the conflict check waits on the wave clearing, and one held on its plan waits on an answer only the operator can give, so hand it over with the question label and its stated reason attached.

### The command to hand over

Hand the person one command, `/canon:auto-ship <plan>`, naming the row, the plan path, and the branch together, with no worktree call ahead of it. `auto-ship` Step 0 already enters the worktree.

- A second command risks a client folding two into one message, dropping the second, per `### Position zero` in `orchestrator-launch.md`
- Suggest in one line that the operator rename their own session to the row's id, so a process listing shows what the session is for

## Stop the loop

Wrapped in `/loop`, re-run the check against `## Up next` on each wake, and stop once the group is empty or every row left in it is held. Report that once, on the wake that finds it, rather than polling a board nobody is clearing, the reasoning `orchestrator-poll.md` carries for the review trigger.
