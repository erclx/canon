---
title: Examples
subtitle: Filled-in canon records for Tidewell, an invented tide-table app, following one change from beta feedback to a merged pull request
auto: false
---

# Examples

Filled-in canon records for Tidewell, an invented tide-table app, following one change from beta feedback to a merged pull request. Each entry names the standard it is read against.

The stamp that standard carried when the example was last confirmed sits in a file per example under `stamps/`, at the example's own path. `shipping/ui-review.md` has its stamp in `stamps/shipping/ui-review.toml`.

## Research

- [Intake folder](research/intake/03-tide-feedback/): spring beta feedback sorted into advisory and tide-time items, one of them sent on to groundwork. Read against `claude/skills/plan-intake/references/intake.md`.
- [App drive](research/drive/05-tide-drive/): a drive of the station week view, its log, its `drive.json`, and the two items it decided. Read against `claude/skills/app-drive/references/drive-record.md`, `claude/skills/app-drive/references/scripts.md`, and `claude/skills/plan-intake/references/intake.md`.
- [Groundwork track](research/groundwork/04-surge-alerts/): a closed track measuring how a surge advisory reaches a closed app, ending on push. Read against `claude/skills/plan-groundwork/references/groundwork.md`.

## Planning

- [Task](planning/v03.2-surge-alerts.md): the surge alert task with its origins, outcomes, and findings. Read against `claude/skills/task-create/references/tasks.md`.
- [Board](planning/priority.md): Tidewell's board with the surge alert task in flight beside the rows waiting on it. Read against `claude/skills/task-create/references/board.md`.
- [Feature plan](planning/feature-surge-alerts.md): the approved surge alert plan a worker builds from. Read against `claude/skills/plan-change/references/plan.md`.

## Shipping

- [Pull request body](shipping/pull-request-body.md): the surge alert body, opening on its reel, with its passed checks and its file list folded. Read against `claude/skills/git-pr/references/pr.md`.
- [Performance pull request body](shipping/pull-request-body-perf.md): a tide-table cache fix carrying its measurement table. Read against `claude/skills/git-pr/references/pr.md`.
- [Evidence comment](shipping/evidence-comment.md): the before and after screenshots, the reel link, and the checklist on the surge alert pull request. Read against `claude/skills/pr-evidence/references/evidence.md`.
- [Code review](shipping/code-review.md): a findings pass and the close-out that follows the fix. Read against `claude/skills/review-pr/references/post.md` and `claude/skills/review-pr/references/body-variants.md`.
- [UI review](shipping/ui-review.md): a driven pass with one failed box, one not driven, and a clean reel read. Read against `claude/skills/review-ui/references/post.md`.
- [Review reply](shipping/address-reply.md): the worker's reply fixing and declining findings, then a finding raised after the close. Read against `claude/skills/review-address/SKILL.md` and `claude/skills/review-address/references/post-review-findings.md`.

## Project

- [Design record](project/DESIGN.md): Tidewell's intent record, naming each role's custom property and no value. Read against `claude/skills/design-record/references/design.md`.
- [Requirements record](project/REQUIREMENTS.md): Tidewell's goals, non-goals, and constraints under its word cap. Read against `claude/skills/write-doc/references/requirements.md`.
- [Context entry](project/context-alerts.md): the alerts domain after the surge alert change. Read against `claude/skills/context-sync/references/context.md`.

## Sessions

- [Handoff note](sessions/handoff-note.md): the note the worker left before a compaction mid-build. Read against `claude/skills/session-compact/references/handoff-note.md`.
