---
title: Write a later pass
description: Step 7 of review-ui on a pull request already carrying a UI verdict, which lists only the passed checks that changed, points at the earlier pass holding the rest, and says when the full Passed table comes back
---

# Write a later pass

Part of Step 7 of `review-ui`, reached from `post.md` when the thread already carries a UI verdict. The pass drove every box again, since a fix can break a check that passed, and only the writing gets shorter.

Everything owed is written as on a first pass, being each failed box, finding, needs-eyes box, and undriven box, whether or not the last pass named it too. This page covers the passed boxes alone.

## When the full table comes back

Keep the full folded Passed table from `post.md` and skip the rest of this page in three cases, since each leaves no earlier proof to point at.

- This pass replaces a standing close under `close-out.md`
- The newest verdict was itself rewritten in place, which its `Re-checked at` line shows
- No earlier verdict drove a box

## Read the earlier passes

Read them only now, with every box driven, so an old reading never steers a drive. This prints each UI review oldest first, with the link the body points at:

```bash
gh api --paginate 'repos/{owner}/{repo}/pulls/<number>/reviews?per_page=100' --jq '.[] | select((.body // "") | split("\n")[0] | rtrimstr("\r") | . == "## UI review" or . == "## UI review closed") | {html_url, body} | @json'
```

A later pass lists only what changed, so a box's last reading may sit further back than the newest verdict. Take the newest pass that gives the box a verdict or a reading, and point at that one.

- A reel bullet or a guessed wording names a box and proves nothing about it, so read past both
- Match a box by its text, being the route, the action, and the result it names, and never by its number, since boxes renumber when the checklist is edited
- A box whose text changed, or that no earlier pass gives a verdict, has no last reading
- A pass from before this layout lists the same rows in its folded table, so it compares the same way

## What counts as changed

A passed box is changed when any of these holds, and unchanged otherwise.

- Its last verdict was failed, needs eyes, or not driven
- It has no last reading
- It passed before and the value it rests on reads differently now, so a drifting value shows

A reel held open last time and clean now is a change too. A box that passed before and fails now sits under Failed at the top, naming the earlier reading.

## What replaces the passed fold

Put this section last above the folds, and drop the Passed fold:

```markdown
### Changed since the last pass

- **<n>. <box, shortened>**: <the value read now, and the earlier one where it drifted>
- **Reel**: clean

<U> checks passed with the same reading as [the pass at `<short-sha>`](html_url).
```

- The changed boxes and `<U>` add up to the count line's passed total
- Where the last readings sit in several passes, write the closing line once per pass with its own count
- Drop the closing line when every passed box changed. When none did, drop the heading and the bullets and keep the line.
