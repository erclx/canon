---
title: Orchestrator release runbook
description: How a release pull request is gated and merged, the checks after its merge, and what a repository publishing its own tooling holds for a release and upgrades after it
---

# Releasing

Part of `role-orchestrator`'s after-merge checklist. The session reads this file when a release pull request opens, when the operator merges one, when a standing authorization's scope reaches one, and before a wave's first merge.

A release pull request is opened by a release bot, so no session owns its branch. Its sweep carries no findings, so no reviewer owes it a pass. The sections below cover before the merge, after it, and the extra checks a repository owes when it publishes the tooling its own sessions run.

## Before the merge

Merge only under an explicit grant, such as the operator's word or a standing authorization whose scope covers a release. An open release pull request never holds dispatch, and holds a merge only under `## A repository publishing its own tooling`.

- Merge it as the last step of its wave with `canon pr merge <row>... --when-ready --release`, per `orchestrator-merge-wave.md`. The checks here are for a release merged on its own.
- Confirm the release body includes the latest feature merge before the release is marked ready to merge
- A release opened before that merge carries it in the next one, so wait for the bot to refresh the pull request

### Gating a bot pull request

A release or Dependabot pull request takes no review, so its check read refuses `review-missing` forever, and a lift without `--check` returns it to draft. Never run the non-check lift on one.

- Gate its line on the `ci` entry in `gates` alone, written only when that entry reads `isOk: true`
- On a pending `ci` entry, wake through `gh pr checks <number> --watch --required` with `run_in_background`, then take a fresh `--check` read before writing the line
- On `standing-stale` with `bot: release-please`, no session owns the branch, so run `gh pr update-branch <number>`, wait for CI, and re-read the gates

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
