---
name: plan-intake-answer
description: Walks an intake folder's unread items as batched questions in chat, writing each answer back onto its item. Use when asked to "answer the intake", "work through the open items", or to "retell the intake" without answering. Do NOT use to file a dump, which is `plan-intake`. Do NOT auto-trigger.
metadata:
  family: decide
---

# Plan intake answer

Put an intake folder's unread items as batched questions, then land each selection in the slot it answers.

This walks the items in chat rather than file by file, and writes the answers back so the file rather than the conversation stays the record.

## Contract

Read `${CLAUDE_SKILL_DIR}/../plan-intake/references/intake.md` before writing anything. It holds the item format and the answer contract this skill is bound by.

## Guards

- If `canon intake list --json` reports no folder, stop: `❌ No intake to answer. Run /plan-intake to file a dump first.`
- If the named folder has no unread item and the ask is to answer rather than retell, stop: `❌ Every item in <slug> carries an answer. Nothing to ask.`
- Never fill a slot the operator did not answer. An abandoned batch leaves every unreached item unread, which is what the empty slot already means.
- Never infer an answer from the conversation having happened. A selection reaches the file through the verb or not at all.
- Never promote an item, edit a verdict, or write outside the answer slots. Steps 5 and 7 hold the two exceptions, each on the operator's word, and `task-create` promotes later.

## Step 1: pick the folder

Run `canon intake list --json` and read the per-folder counts. With one folder carrying unread items, take it. With several, put the folders as one question carrying each slug and its unread count, and let the operator pick.

Never guess from the topic of the conversation. A session resuming against the wrong folder answers items nobody asked about.

## Step 2: collect one cluster

Run `canon intake list <slug> --unread --json`. It returns the unread items grouped by the cluster file holding them, each carrying its label, title, `problem`, `fix`, open question, and suggestion. The `problem` and `fix` fields are absent on an item that lacks the line, so write the lead-in from whichever are present.

- An item carrying `Decided:` also carries `decision`, which the CLI resolved from the folder's drive log
- An item carrying `Drawn:` also carries `drawn`, and one naming a rendered surface with nothing drawn carries `undrawn: true`
- Read both off the record and never open the log, since the CLI owns that parse

Work one cluster at a time, in the order the folder numbers them. A dump of six clusters holding five items each is thirty questions, and a surface putting all of them at once is unusable. The cluster boundary is also where an operator who runs out of attention stops cleanly, leaving whole clusters unread rather than one file half answered.

## Step 3: put the batch

Cap each batch at four items, which is what a structured question tool takes. A cluster carrying more than four unread items takes several batches in file order.

Offer every item with an empty slot, not only the ones carrying an open question. An item with a verdict and no question still asks whether the verdict stands, which is what the standard's one-token accept is for.

| Item carries | Question shape                                                                  |
| ------------ | ------------------------------------------------------------------------------- |
| Label, title | Name the question, so the operator knows which item is being asked about        |
| `Open:`      | That question, with its `Suggested:` line ranked first and marked as suggestion |
| No `Open:`   | Its verdict, with `ok` ranked first and alternatives from what it could be      |

Open every question with a lead-in of one to three plain sentences, written fresh from `problem`, `fix`, and `open` for an operator who has not opened the file. It says what is wrong today, what the fix is, and what the call is, condensing a long `problem` rather than pasting it.

- An item with no `fix` still states the problem and the call, and one with no `Open:` says what the verdict accepts
- As filed, "which hooks take it" means nothing lifted out of the Fix line it was written under
- With a lead-in: "Claude Code 2.1.295 lets a hook fail closed. A crashed `scratch-guard.sh` lets writes through, and the fix sets `onFailure: "block"`. Should `unattended-agent-guard.sh` get it too?"

Give every option what it means and what it costs. An option with no stated cost is not an option, since the operator picks it without knowing what the other one buys.

Send the whole batch in one turn. When the session runs on a surface carrying a structured question tool, such as `AskUserQuestion` in Claude Code, send it through one call with one entry per item. Otherwise write it as a numbered list in one message with the suggestion marked.

### An item settled by looking

An item carrying `drawn` names its frames by path in the lead-in, so the operator opens the drawing before picking. Put an item reading `undrawn: true` with `sketch` as its one option, since the verb refuses every other answer until a drawing lands, and leave it unread when the operator declines.

Offer `sketch` as one more option on an item settled by looking, meaning it waits on a `design-pick` pass. It lands as a pending pick, which the answer contract states, so nothing promotes the item until the pick fills its slot.

### A cluster the drive already decided

When every unread item in the cluster carries a `decision`, put the cluster as one question rather than one per item, however many items it holds. It is one question, so the four-item cap does not apply.

- List each item on its own line as its label, its title, and its `decision`
- Rank `accept every recorded decision` first, and offer `answer each item` as the alternative, which drops back to the batches above
- A cluster mixing decided and undecided unread items takes the batches above, item by item
- The operator's accept is the answer, so never land the cluster without it

## Step 4: write the batch back

Land every answered item in the cluster with one call:

```bash
canon intake answer <slug> --cluster <file> --set <label>=<answer> --set <label>=<answer>
```

- Make one call per cluster, never one per item. Labels are per cluster file, so the cluster travels with the label, and separate calls against one file race and drop every answer but the last.
- Pass the label exactly as the heading spells it, including a letter suffix such as `3a`
- Write the operator's selection as the answer, using `ok` for a verdict accepted as it stands
- Omit an unanswered item from the call. An empty value writes a slot that reads as answered.
- Land a `sketch` selection as `--set <label>=sketch`, and leave it out of the answered count the close reports

On an accepted decided cluster, land every item through `--decided` in place of `--set`:

```bash
canon intake answer <slug> --cluster <file> --decided <label> --decided <label>
```

The verb writes `ok, as decided in drive-log finding <nn>` into each slot. It refuses the whole call as `undecided` when a label's pointer reaches no decision, so on that refusal put the named items singly through Step 3.

The verb refuses the whole batch on two kinds of item, and the rest goes out again once the named ones are dropped.

- One already carrying an answer other than a pending pick, since a filled slot is a decision already made
- One refused as `undrawn`, which stays unread and is named in the close as waiting on a drawing

## Step 5: offer to close declined issues

Run this after Step 4 lands a cluster, over the items that batch just answered. Closing is a public write, so each close waits on a yes given for that issue.

An item qualifies when both hold:

- The answer's first word is `decline`. Whatever follows it, as in `decline, but ask frameboard first`, stays on the item and still qualifies.
- The title ends in `(#NNN)`. Read that trailing number alone, so a title naming two issues, or a number sitting in prose, gets no offer.

Skip the whole step and say why when `gh auth status` fails or `gh` is absent. The answers already landed stay.

For each qualifying item:

1. Run `gh issue view <NNN> --json state --jq .state`. When it reads `CLOSED`, name the issue as already closed and offer nothing.
2. Draft the comment as one or two sentences condensed from the item's `problem` and `fix`, giving the reason and a pointer to what covers it.
3. Run the scan in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md` against the draft, since nothing else checks text on its way to the remote.
4. Show the draft and ask for a yes or no on that issue in the same turn, through the question surface Step 3 used.
5. On a yes, close with the draft passed through a quoted heredoc. On a no, or no answer, leave the issue open.

```bash
gh issue close <NNN> --reason "not planned" --comment "$(cat <<'EOF'
<comment>
EOF
)"
```

The quoted heredoc matters because `problem` and `fix` carry file paths in code spans. Inside a double-quoted argument the shell would run each backtick pair as a command and post a comment with the paths missing.

Never carry a yes from one issue or one turn to another.

## Step 6: continue or stop

After each cluster, state how many clusters still carry unread items and continue to the next. Stop when the operator says to stop, and report what is left rather than pressing on.

Answers are on disk as each cluster completes, so a session ending mid-folder loses nothing.

## Step 7: ask what ships together

Ask one question, once, after the last unread item in the folder is answered and before anything is planned. It asks which small items ship together as one pull request, whether or not they share a file. A run that stops with an item still unread asks nothing.

An item counts as small when all of these hold:

- Its answer settles on `plan`, an `ok` over a `plan` verdict included. A `sketch` answer is undecided, so the item stays out.
- Its `fix` touches one surface and leaves no call open
- No task on the board cites it already
- No row under `## Ready` in `00-overview.md` already carries it with `agreed by the operator on`, so a reopened folder asks about its new items alone

Skip the question when fewer than two items count. Skip it too when an answer already named a grouping, and record that grouping as below.

### Put the question

Send it through the surface Step 3 used, listing each small item by its cluster, label, and title in plain words. Say that one pull request means one review, and that a revert takes every item in it.

1. The suggested group first, marked as the suggestion, being every small item unless some read better apart. Give the reason.
2. A smaller group, where one makes sense
3. Keeping them apart, which costs a plan, a branch, and a review for each item

An operator who names a grouping of their own gets that one. No answer bundles nothing and records nothing.

### Record the answer

The answer lands under `## Ready` in `00-overview.md`, never in a `You:` slot, and only from words the operator gave. Date it today.

- Write one `Bundle` row per group agreed, in the agreed form the intake standard's template shows
- Write one `Kept apart` row for the small items left out of every group, which no check reads and a reopened folder needs
- Rewrite a shared-file bundle row in place when the answer covers its items, so no item sits in two bundles
- Write the overview back whole at the main root, per `${CLAUDE_SKILL_DIR}/../session-worktree/references/main-root-writes.md`
- Run `canon records validate intake <slug> --json`, and fix a new row it reports as `bundle-unshared` or `bundle-unresolved`

```markdown
- Kept apart: `NN-<domain>.md` items <n> and <n>, agreed by the operator on <YYYY-MM-DD>
```

## Retell on the operator's ask

When the operator asks for a retell rather than answers, give one and skip Steps 2 to 7. Read `${CLAUDE_SKILL_DIR}/../plan-intake/references/retell.md` for the block each item takes and the wording rules.

- Pick among every folder `canon intake list --json` returns, unread or not, rather than the unread-only pick Step 1 makes for answering
- Read every item in it through `canon intake list <slug> --json`, answered or not
- Write nothing, and leave every `You:` slot as it stands, since the retell restates items and decides none
- Offer to answer the unread items afterwards, and start Step 2 only on a yes

## Output

Report per cluster as it lands, then close with the folder's state:

```plaintext
✅ <N> answered in <file>
<label>. <answer>
🔒 Closed #<NNN>, or left open: #<NNN>

📋 <N> cluster(s) still carrying unread items in <slug>
```

Omit the 🔒 line for a cluster that offered no close.

Close the run with the path so the reader can open what changed:

```plaintext
✅ <N> answered across <N> cluster(s) in <slug>
<M> item(s) left unread, <D> waiting on a drawing, <P> waiting on a pick
📦 Ships together: <name>, <label>, <label>
.canon/intake/<slug>/
```

Omit the 📦 line when no bundle was agreed.
