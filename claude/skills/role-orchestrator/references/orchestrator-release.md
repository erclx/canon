---
title: Orchestrator release runbook
description: How a release pull request is gated and merged, what to do with a bot pull request that fails or falls behind, the checks after a merge, and what a repository publishing its own tooling holds for a release and upgrades after it
---

# Releasing

Part of `role-orchestrator`'s after-merge checklist. The session reads this file when a release pull request opens, when the operator merges one, when a standing authorization's scope reaches one, when a Dependabot pull request fails or falls behind, and before a wave's first merge.

A release pull request is opened by a release bot, so no session owns its branch. Its sweep carries no findings, so no reviewer owes it a pass. The sections below cover before the merge, after it, and the extra checks a repository owes when it publishes the tooling its own sessions run.

## Before the merge

Merge only under an explicit grant, such as the operator's word or a standing authorization whose scope covers a release. An open release pull request never holds dispatch, and holds a merge only under `## A repository publishing its own tooling`.

- Merge it as the last step of its wave with `canon pr merge <row>... --when-ready --release`, per `orchestrator-merge-wave.md`. The checks here are for a release merged on its own.
- Confirm the release body includes the latest feature merge before the release is marked ready to merge
- A release opened before that merge carries it in the next one, so wait for the bot to refresh the pull request

### Gating a bot pull request

A release pull request takes no review, and neither does a Dependabot one that no session changed. Its check read refuses `review-missing` forever, and a lift without `--check` returns it to draft. Never run the non-check lift on one. A Dependabot branch a session changed follows `### Once a session changed the branch` instead.

- Gate its line on the `ci` entry in `gates` alone, written only when that entry reads `isOk: true`
- On a pending `ci` entry, wake through `gh pr checks <number> --watch --required` with `run_in_background`, then take a fresh `--check` read before writing the line
- On `standing-stale` with `bot: release-please`, no session owns the branch, so run `gh pr update-branch <number>`, wait for CI, and re-read the gates

## A bot pull request that goes wrong

No session owns a Dependabot branch, so a failure on one is yours to route. Take the first step that fits, since most need no worker.

1. Read the failing check's log with `gh run view <run-id> --log-failed`.
2. Rerun a check that was cancelled or failed on something outside the change, such as a network error, with `gh run rerun <run-id> --failed`. Start no worker for it.
3. On a stale or conflicting branch no session changed, comment `@dependabot rebase` on the pull request. Wait for the new head and its CI.
4. Start one worker when the update itself broke the build or a test, per the next section.

### Starting the worker

Ask the operator before starting it, unless a standing grant covers it. Use the single pull request template in `orchestrator-fix-launch.md`, with three changes to its brief:

- Replace the `/canon:review-address` step with the failing check, what its log says, and `/canon:git-followup` to push the fix
- Drop the reviewer clauses and have it message you when the fix is pushed, since no reviewer runs until then
- Say the bot's title and body stay as they are, since the merge message is composed from them

Tell it to add new commits and never amend the bot's own, since a merge run reads each commit's author to tell a changed branch. A fix too large for one small worker goes on the board as its own row with a plan.

### Once a session changed the branch

The branch now holds code nobody reviewed, so it takes a review like any other pull request. `canon pr merge --when-ready` holds it until that review closes.

- Dispatch the reviewer per `orchestrator-review-dispatch.md` once the fix is pushed. A change that paints a screen owes its evidence first, as on any branch.
- Ask for the same review when a session resolved a conflict in a merge commit. The merge run skips merge commits, so place `canon pr hold <number>` until that review closes.
- Never run the non-check lift before the review closes, since it returns the pull request to draft
- Have the worker keep the branch current from then on, since [Dependabot stops rebasing](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/managing-pull-requests-for-dependency-updates) once someone else pushes
- Never comment `@dependabot recreate` on it, which [overwrites the session's commits](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-pull-request-comment-commands)

## After the merge

- Confirm the tag exists and the release is published, read from the host rather than assumed from the merge record
- Read every workflow the release triggers to a pass, and report a failed one with its run link rather than treating the merge as done
- Then run the rest of the after-merge checklist, since a release merge is a merge like any other

## A repository publishing its own tooling

Run this section only when the repository publishes the CLI or the plugin its own sessions run. A repository publishing neither skips it, and the checks above stand alone.

A new wave can launch at any time, whatever the last wave's release is doing. Only its merges wait, until that release has merged.

- Hold a prompt until the upgrade below only when it needs what the release changes, such as a command or skill it adds, renames, or removes. The installed CLI writes the old names until then.
- Read `upgrade` on a `--release` record first, since the run may have done the wait and the upgrades, and `notUpgraded` names what is left
- Once the registry serves the new version, upgrade every install this machine runs, the CLI and the plugin each. Read each version back before writing a held prompt.
- When the release renamed or removed a skill, tell each live session to reload plugins and never to restart, since a session holding the old names stays blocked on skills that no longer resolve
- Offer to update each project consuming the tooling, and run none unasked
