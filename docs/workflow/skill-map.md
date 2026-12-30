---
title: Skill map
description: When to reach for each plugin skill, grouped by the moment a project meets it
category: Workflow
---

# Skill map

Groups run in the order a project meets them. Every name `canon claude skills list --names` reports takes one row across this page and [skill map on request](skill-map-on-request.md), under the group its `metadata.family` names.

## Set up a project

| Skill                   | When to use                                       |
| ----------------------- | ------------------------------------------------- |
| `canon:target-scaffold` | In an empty folder, to start a project on a stack |
| `canon:target-setup`    | On a fresh scaffold, to run the install chain     |
| `canon:deploy-app`      | When a project is ready to publish                |

## Decide what to build

| Skill                      | When to use                                           |
| -------------------------- | ----------------------------------------------------- |
| `canon:plan-intake`        | The input is a pile of findings                       |
| `canon:plan-intake-answer` | An intake folder holds unread slots or needs a retell |
| `canon:backlog-triage`     | The backlog needs pruning                             |
| `canon:issue-triage`       | Open GitHub issues need measuring before planning     |
| `canon:plan-groundwork`    | The state is unmeasured and approaches compete        |
| `canon:decision-escalate`  | Open decisions turn on your preference                |
| `canon:proposal-critique`  | A proposal needs questioning before it is built       |
| `canon:design-gather`      | A design round has no real site to look at            |
| `canon:design-pick`        | The call is taste, wanting candidates side by side    |
| `canon:task-create`        | A decided item needs a file on the board              |
| `canon:plan-change`        | The approach is settled and needs a plan              |
| `canon:codebase-layout`    | A change adds a file and needs a folder               |

## Build the feature

| Skill                         | When to use                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `canon:session-worktree`      | Before building a plan in this session                                                               |
| `canon:auto-ship`             | After plan approval, or with `--plan-first` on a row of up to 5 files, to chain implement through PR |
| `canon:test-first`            | Before implementing a planned change                                                                 |
| `canon:test-craft`            | Writing or changing a test                                                                           |
| `canon:build-in-slices`       | While building, to commit each slice                                                                 |
| `canon:api-design`            | Changing what a caller sees                                                                          |
| `canon:deprecation-migration` | Deleting or replacing code something may call                                                        |
| `canon:code-craft`            | Before writing a function, class, or module                                                          |
| `canon:review-craft`          | Reviewing a change                                                                                   |
| `canon:search-craft`          | Before searching outside or quoting a source                                                         |
| `canon:systematic-debugging`  | A test fails or a bug surfaces                                                                       |
| `canon:design-taste`          | Drafting or judging an interface                                                                     |
| `canon:ui-craft`              | Building or judging a component's behavior                                                           |
| `canon:ui-checklist`          | After a UI change, to list what to check                                                             |

## Check the work before it leaves the branch

| Skill                   | When to use                                    |
| ----------------------- | ---------------------------------------------- |
| `canon:code-health`     | Length and drift in source, or its statistics  |
| `canon:document-health` | Documents must answer for length and staleness |
| `canon:ui-audit`        | To read UI source for missing states           |
| `canon:ui-performance`  | To measure paint, processor, and layout cost   |
| `canon:app-drive`       | To drive a built app with the operator         |

## Ship it

| Skill                 | When to use                                   |
| --------------------- | --------------------------------------------- |
| `canon:git-ship`      | To run the post-feature chain through open PR |
| `canon:context-sync`  | The diff left a context entry untrue          |
| `canon:design-record` | A picked design needs landing in the record   |
| `canon:task-complete` | After the fold, to mark shipped outcomes      |
| `canon:docs-sync`     | A change left `README.md` or `docs/` stale    |
| `canon:git-stage`     | Staged changes span several concerns          |
| `canon:git-commit`    | Staged changes are one concern, or amend HEAD |
| `canon:git-branch`    | A branch needs creating, naming, or renaming  |
| `canon:git-pr`        | A pull request needs a title and body         |

## After the pull request opens

| Skill                  | When to use                                   |
| ---------------------- | --------------------------------------------- |
| `canon:review-pr`      | From an independent session, to post findings |
| `canon:review-ui`      | After the code review, to drive the checklist |
| `canon:review-address` | As the worker, to fix posted findings         |
| `canon:git-followup`   | A small edit on a branch with an open PR      |
| `canon:pr-evidence`    | A new head needs its screenshots re-posted    |
| `canon:git-split`      | A branch carries unrelated commits            |
| `canon:git-pr-close`   | A pull request closes without merging         |
| `canon:git-issue`      | Something belongs on the tracker              |
| `canon:git-worktree`   | After a merge, to reclaim worktrees           |

## Run several tracks at once

| Skill                             | When to use                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| `canon:role-orchestrator`         | To assert the control session that dispatches                                            |
| `canon:role-judge`                | To assert the role of a session judging another session's outcome against named criteria |
| `canon:role-planner`              | To assert the role of a session writing a plan                                           |
| `canon:role-reviewer`             | To assert the role of a session reviewing PRs                                            |
| `canon:role-worker`               | To assert the role of a session building one branch                                      |
| `canon:session-relay`             | This session owes another a message                                                      |
| `canon:session-resume`            | At session start, to pick up a previous one                                              |
| `canon:session-transfer`          | Typed by hand, to carry on here from a named session in either app                       |
| `canon:session-compact`           | Before a compaction, to write a handoff                                                  |
| `canon:session-map`               | When an orchestrating session closes                                                     |
| `canon:prompt-design-session`     | To ask the orchestrator for a design session with a judge                                |
| `canon:prompt-triage-issues`      | To ask the orchestrator for a planner on open issues                                     |
| `canon:prompt-ship-with-reviewer` | To ship this session's work and settle it with a reviewer, with no orchestrator          |
| `canon:prompt-one-off`            | To take one task from an idea to a reviewed draft, with no orchestrator                  |
| `canon:prompt-start-session`      | To start a planner, a reviewer, a builder, or a review fixer from this session           |
| `canon:prompt-wave-retro`         | To ask every session of a finished wave for its retro, and answer one question           |

## Keep the project current with the toolkit

| Skill                   | When to use                                             |
| ----------------------- | ------------------------------------------------------- |
| `canon:target-check`    | In a target, to compare each domain with the toolkit    |
| `canon:target-update`   | After a release, to catch a target up to the toolkit    |
| `canon:document-repair` | Rewrite a failing docs folder to the limits and gate it |
| `canon:records-tidy`    | Run by name, to clear old files out of `.canon/`        |
| `canon:canon-feedback`  | The toolkit is broken, missing, or off                  |
| `canon:session-retro`   | Run by name, after a wave or a finished piece of work   |

Both feedback skills file through `canon feedback`, which opens a GitHub issue. Say board, and they file a private task on this machine's toolkit checkout instead, as a retro run inside that checkout always does. After a wave, type `/canon:prompt-wave-retro` in the orchestrator to run one retro over all its sessions.
