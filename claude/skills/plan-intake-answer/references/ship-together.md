---
title: Ship together
description: Which answered items count as small, the question that offers to ship them as one pull request, the question on how far the yes reaches, and the command that records both answers in the overview
---

# Ship together

Step 7 of `plan-intake-answer`, and the batch review of `design-pick` when its picks answer intake items. The session reads this file once every item in the folder is answered, and puts the grouping and the reach in one prompt.

## Which items count

An item counts as small when all of these hold:

- Its answer settles on `plan`, an `ok` over a `plan` verdict included. A `sketch` answer is undecided, so the item stays out.
- Its `fix` touches one surface, leaves no call open, and would grade light alone, per `## Weight` in `${CLAUDE_SKILL_DIR}/../plan-change/references/plan.md`
- No live, archived, or declined task cites it, read across `.canon/tasks/`, its `archive/`, and its `declined/`, so a reopened folder never offers shipped work
- No row under `## Ready` in `00-overview.md` already carries it with `agreed by the operator on`, so a reopened folder asks about its new items alone

Skip the grouping question when fewer than two items count, and ask the reach alone. Skip it too when an answer already named a grouping, and record that grouping as below.

## Put the grouping

Send it through the surface Step 3 used, listing each small item by its cluster, label, and title in plain words. Say that one pull request means one review, and that a revert takes every item in it.

1. The suggested group first, marked as the suggestion, being every small item unless some read better apart. Give the reason.
2. A smaller group, where one makes sense
3. Keeping them apart, which costs a plan, a branch, and a review for each item

An operator who names a grouping of their own gets that one. No answer bundles nothing and records nothing.

## Put the reach

Ask how far this yes goes, in the same call as the grouping. Ask it even when no item can be grouped, and skip it only when no answer settles on `plan`. Offer three options, and mark none of them from an earlier intake, since each review asks afresh.

1. **The rows.** The items go on the board. Each plan and each build waits for another word.
2. **The plans.** The rows are filed and planned. The operator reads each plan, and each build waits for a word.
3. **Builds for small, clear plans.** A plan graded light with nothing left to ask is built unread. Any other plan stops for the operator as before.

Say with the options that a merge and a paid run still take their own word, whichever is picked. No answer to this question records no reach, and nothing starts on a silence or on an answer to one item.

## Record the answer

### The grouping

The answer lands under `## Ready` in `00-overview.md` through `canon intake agree`, never in a `You:` slot. The command infers nothing, so pass it only what the operator said.

```bash
canon intake agree <slug> --group "<name>" --item <NN-domain>.md=<n>,<n> --item <NN-domain>.md=<n> --json
canon intake agree <slug> --apart --item <NN-domain>.md=<n>,<n> --json
```

- Run it once per group agreed. It dates the `Bundle` row today, takes out the own row of each item it names, and replaces a shared-file bundle nobody agreed to.
- Run it once with `--apart` for the small items left out of every group, which a reopened folder needs and no check reads
- Read `reason` on a refusal. It names an item that is missing, unread, declined, waiting on a pick, or already in an agreed row, and writes nothing.
- On `no-overview`, run `canon intake overview <slug>` first

### The reach

The reach lands as one line under the same `## Ready`, through the same command:

```bash
canon intake agree <slug> --reach <rows, plans, or builds> --json
```

- It counts every item the folder holds, since an item added later ends a `builds` reach until the operator is asked again
- It adds a later answer below the older one, since the newest date wins and the last line wins within a day
- Never run it when the operator gave no reach, so nothing new starts on a silence

### Without the command

Where the installed binary carries no `agree` subcommand, write the rows by hand in the forms the template in `${CLAUDE_SKILL_DIR}/../plan-intake/references/intake.md` fixes. Then run `canon records validate intake <slug> --json`, and fix a row it reports as `bundle-unshared` or `bundle-unresolved`.

- Type the `Reach:` line exactly in that form, since `canon tasks plan-answers` refuses an approval citing a folder whose line it cannot read
- Delete the own row of each item a group names, so no item sits in two rows
