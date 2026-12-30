---
title: Orchestrator design launch
description: The launch for a design session, being an app drive, a sketch round, or an intake pass that will draw, run under the planner role, always as a talk session, the name it takes, the judge launched beside it or added mid-run on the operator's ask, and how a final pick reaches a planner and a worker
---

# Dispatch a design session

A design session is a planner whose record is an app drive under `app-drive`, a sketch round under `design-pick`, or an intake pass that will draw under `plan-intake`. It writes intake items and board frames, never a tracked file. Like a planning launch, it takes no branch or worktree, and no check in `orchestrator-dispatch.md` binds it.

Launch it as a talk session every time, since the operator judges a design by looking and only the operator can make a round's pick. The talk sentence and the `-talk` suffix come from `orchestrator-talk-launch.md`.

```bash
claude --bg --model <model> --effort <effort> -n "planner-<project>-design-<topic>-talk" "Run /canon:role-planner, then /canon:design-pick <ask>. This is a talk session: the operator will talk with you here, so run your role's talk clause, and message your controller when the operator ends the conversation. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json, which carries sessionId per row, at the moment you send, and never resolve an addressee by name prefix. Message it when the pick is final and its frames are locked, carrying the winning arm's frame refs and the page ref, and message it again if you stop on a question."
```

A drive swaps the middle of the brief to `/canon:app-drive <target>` and asks for the ready list in place of the pick, which that skill's close sends.

An intake pass swaps it to `/canon:plan-intake <note>` and asks for the filed folder's path in place of the pick. End the prompt with what `canon dispatch lines --role planner` prints in all three.

## An intake pass that will draw

An intake pass takes this launch only when its note will draw, which the controller reads off the note before launching.

- A note draws when it asks for a choice between visible options or names a rendered surface, the two cases `${CLAUDE_SKILL_DIR}/../plan-intake/references/intake-board.md` draws for
- A note with nothing to draw, such as a list of code defects or a measurement, takes the ordinary talk planner launch in `orchestrator-talk-launch.md`
- The judge section below applies to it unchanged, so the operator's ask for a judge is answered at this launch and never by a message mid-run

## What differs from a planning launch

- `<topic>` names the surface, the build, or the note's subject, such as a logo or a release tag, since none of the three records has a task row to take a slug from
- `<ask>` is the decision the round settles, `<target>` the build the drive runs, and `<note>` the feedback the pass files, each stated as the operator put it
- The name keeps the `planner-` prefix, since `orchestrator-handoff.md` and the skills that branch on a dispatched planner already read it, and the `design-` segment is what a reader tells it apart by
- Never launch one cold. `app-drive` and `design-pick` ask each pick through the question tool a cold launch denies, a drive closes only on the operator's word, and a drawn intake item waits on a look.
- Record no task, since the launch names none. The session's close hands back what its record produced.

## Launch a judge beside it

A judge picks each round the way the operator would and sends the operator only its close calls, per `${CLAUDE_SKILL_DIR}/../role-judge/SKILL.md`. Launch one only on the operator's ask, since a design session with no judge asks every round as it always has.

Launch the judge first, since the design session's brief carries its id. The judge is not a talk session, as the operator talks only with the design session.

```bash
claude --bg --model <model> --effort <effort> -n "judge-<project>-<topic>" "Run /canon:role-judge. Judge the rounds a design session sends you, reading canon/DESIGN.md and <log> first and canon/REQUIREMENTS.md before a round showing product behavior, and write your verdict table to <table>. Your controller is the session whose sessionId is <dispatcher-id>. Resolve its current name from that id through canon sessions list --json at the moment you send, and never resolve an addressee by name prefix. Message it if you stop on a question. Stay open until the design session sends its close, however long it goes between rounds, and end only on that close."
```

- `<topic>` matches the design session's, so the pair reads together in the roster
- `<log>` is the drive's `evidence/drive-log.md`, or `no drive log` for a standalone pick or an intake pass
- `<table>` is `evidence/judge.md` in the intake folder of the drive or the intake pass, or `.canon/tmp/<topic>/judge.md` for a pick keeping no `evidence/`
- End every judge's background brief on this page, a mid-run one included, with what `canon dispatch lines --role judge` prints

Read the judge's sessionId from `canon sessions list --json`, then add one sentence to the design session's brief: `Your judge is the session whose sessionId is <judge-id> and its verdict table is <table>, so send it each round first and close on one batch review, as design-pick's judge.md states.`

When the operator asks to answer every pick in one sitting, turn hold-all on by adding `Hold every close call for the batch review, as design-pick's judge.md states under Hold-all.` to the same brief. Leave it out otherwise, so close calls reach the operator mid-run.

### Queue a judge the operator starts by hand

When the operator starts the judge by hand, queue its prompt in place of the `claude --bg` call. The verb writes the same brief and session name.

```bash
canon dispatch prompts add --role judge --topic <topic> --table <table> --log <log> --model <model> --effort <effort> --controller <dispatcher-id> --json
```

- Leave `--log` out when there is no drive log
- Once the judge is live, run `canon dispatch prompts rm --topic <topic> --json`, then read its sessionId and carry on as for a background launch
- The queue holds a design session's judge alone, so a judge for a running app or another outcome starts in the background

### Add a judge mid-run

A judge the operator asks for after the design session started takes the same brief, with one sentence added naming the design session: `Your design session is the session whose sessionId is <design-id>, and it switches to you from its next round.`

1. Launch the judge with that brief, or queue it by hand with `--for <design-id>` added to the call above, which writes the sentence. Read its sessionId from `canon sessions list --json` once it is live.
2. Message the design session the sentence a launch brief would carry, naming the judge's id and table.
3. Tell the operator in the same turn that the switch lands once they next answer the design session, since a talk session waiting on them drains no message before then.

### Judge a running app

A judge asked to find defects in a running app or prototype launches after its design session, since its brief names that session's id. It takes the launch brief with its second sentence swapped for this one, then follows the mid-run add's steps.

```plaintext
Judge the running app at <address> in app mode, driving and capturing it with <browser>, and send each finding to the design session whose sessionId is <design-id>.
```

- `<browser>` is the browser the judge drives, such as `canon browser -s=<project>-judge`, a session of its own so it never takes the design session's page
- The brief keeps its reads, its table, its lifetime, and its controller sentence

### Keep the judge open

A judge holds the precedent of every round it judged, so stopping it mid-run costs a relaunch that reads the record again.

- A controller must never stop a judge while its design session is live, whether or not a round is waiting on it
- Stop it only once the design session has sent its close, or has itself ended without one

### Judge another outcome

A judge for an outcome other than a design round, such as a filmed reel or a page of prose, takes the launch brief with its second sentence swapped for one naming the outcome, the criteria path, and the session sending it. A design session judged by the sentence above needs no change.

```plaintext
Judge the <outcome> the session whose sessionId is <sender-id> sends you, against <criteria>, and write your verdict file to <table>.
```

- `<criteria>` is the path of the skill reference, checklist, or record stating what the outcome is judged against, since the judge blocks rather than judging with none named
- The brief keeps its table and its controller sentence, and its lifetime sentence names the sending session in place of the design session, since no design close ever comes

## Landing the pick

A design session never applies its pick, per `role-planner`. On the pick message, file the build itself as the row, with no row ahead of it to land the design. Its plan cites the winning frames under `## Design references`, and its worker carries their values through `design-record` in the same pull request.

### Wait for the lock

A design still being judged changes under its plan, so send the frames a `design-pick` run picked to a planner only once they are final. An app drive and an intake pass lock no frame, so take the operator's written answer in their record as final instead. Read each one's `locked` field from `frameboard list --root <main-root>/.canon/board --json`.

- Wait for the design session's next message while any cited frame reads `false` or is missing from the list, and tell the operator which one holds the plan
- Send the plan sooner when the operator asks, and write in the task that the look is still open
- Take the design session's word that the pick is final when it reports a Frameboard with no lock verb

The `ui-audit` and `ui-performance` skills take no launch of their own, since each runs inside another skill.
