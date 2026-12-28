---
title: Orchestrator toolkit update
description: The talk-worker launch that catches a project up to the toolkit, being its name, the brief's report-first gate and write limits, the worktree install it permits, the messages it owes, and the review it hands off to
---

# Catch a project up to the toolkit

Run this when the operator asks to update a project to the latest canon. One talk worker runs `target-update` in the project, so this session reads no target skill and runs no update itself.

## The launch

The launch takes the talk shape in `orchestrator-talk-launch.md` with a fixed brief, and keeps the question tool, since the operator settles each call in the session. Run it from the project's main worktree root, so the worker starts in the project it updates.

```bash
claude --bg --model <model> --effort <effort> -n "worker-<project>-canon-update-talk" "Run /canon:role-worker, then /canon:target-update. This is a talk session: the operator will talk with you here, so run your role's talk clause, and message your controller when the operator ends the conversation. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Run the binary and plugin upgrade where the update runs it, ahead of its preview, and only on the operator's word through its permission dialog, since both write to the operator's machine. Stop at the update's preview and settle with the operator what to take. Write to the project only on the operator's word, inside the worktree the preview names or on the branch it takes in place when the operator declines one, then open a draft pull request through /canon:git-ship --draft. Keep any config the project changed on purpose that the sync would revert, and name each one in the preview. Touch no board row. You may run the project's own dependency install inside a linked worktree, and never link the main checkout's dependency folder into it. Message your controller when the preview is ready, one line per gap, again when the pull request opens, carrying the number, the branch, the head sha, and the CI state, and again if you stop on a question."
```

`<project>`, `<dispatcher-id>`, `<model>`, and `<effort>` resolve as `orchestrator-launch.md` states, with the model and effort picked under `## Pick the model` in `orchestrator-dispatch.md`. End the prompt with what `canon dispatch lines --role worker` prints.

## What the brief holds

- The preview the operator answers is the report-first gate, since `target-update` writes nothing to the project before the go-ahead, so the brief runs no separate `target-check`
- The brief names that stop by what it does rather than by step number, so a renumbered skill leaves it true
- The upgrade runs `canon upgrade` and `canon claude plugin-update` ahead of the preview, since the preview reads against the newer binary, and this session never runs either for the worker
- The install line permits a fresh install in the worktree and forbids a symlink to the main checkout's folder, which a shared install would let one tree's upgrade break in the other

## What differs from a build launch

- No plan exists, so neither the plan-answer gate nor the branch check in `orchestrator-dispatch.md` binds, and the sync branch comes from `target-update` itself
- Record no task, since the launch names none, and record the session's id for the handoff per `orchestrator-talk-launch.md`
- No cold variant exists, since an update settles calls only the operator makes, such as a customized file to keep or a new rule to take

The pull request takes the ordinary review dispatch in `orchestrator-review-dispatch.md` once the worker announces it.
