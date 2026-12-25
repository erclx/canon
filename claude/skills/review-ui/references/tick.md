---
title: Tick the passed boxes
description: Step 8 of review-ui, which ticks each box that passed through canon pr tick once the verdict has posted, and reports an owed re-drive or a stale head instead of retrying
---

# Tick the passed boxes

Step 8 of `review-ui`. The verdict has posted, so the ticks and the verdict name the same `<head>`, and the verb refuses unless the verdict's marker says so.

Tick every box that took a `pass` verdict at this head, whatever the heading, so a partly passed checklist shows its progress. A re-drive ticks all of them again, including a box whose verdict did not change, since a new head clears the ticks stamped at an older one.

```bash
canon pr tick <number> --boxes <n,...> --head <head> --json
```

Number the boxes off the `boxes` field Step 2 kept. Leave a box that failed, needs eyes, or was not driven empty.

## When the tip moved

A push that landed while this pass drove carries the ticks to the tip when it changed only paths no box observes. The record then reads `ticked` with the head it came from in `carriedFrom`.

- Tests, stories, snapshots, evidence captures, capture scripts (`e2e/capture/**/*.ts`, `e2e/screenshot.ts`, `e2e/capture-types.ts`), and the design folder `canon pr tick --help` names carry.
- Markdown carries only in the root and under `canon/`, `.claude/`, `.github/`, and `docs/`.
- Markdown anywhere else, such as a page a stack renders, is driven.

A rebase carries the ticks the same way, with `carriedAcross` reading `rebase`, when every path whose branch diff differs at the two commits is one no box observes. A merge of the base carries them under `merge` by the same test, unless the base and the branch both changed a path a box observes.

The verb refuses a verdict that does not name `<head>`, a taste box, and a head the tip moved past in any other way, writing nothing in each case.

### When the verdict names another commit

`verdict-behind` means the newest UI verdict carries no marker for `<head>`, or none was posted, and a missing post is the usual cause. Post the verdict for the commit this pass drove, then run the tick again. Never change `--head` to match the verdict that stands.

### Every other refusal

Branch on the record's `reason`.

- `count-mismatch`: nothing was written. With `ticked` below `passed`, re-run once with every passed box. With it above, a box ticked earlier has failed, so report it on `Ticks:` for the operator.
- `redrive-owed`: a push, a rebase, or a merge since `<head>` changed a path a box can observe. Report `driven`, `head`, and `drivenPaths` on the `Ticks:` line of Step 10, and never retry at the tip.
- `stale-head`: the driven head was rewritten away and neither the gap nor the branch diff across a rebase or a merge could be read. Report it on the `Ticks:` line and never retry at the new tip.
- `body-refused`: the comment is ticked and the body is not. Retry the same call once, then report the partial result on the `Ticks:` line rather than claiming both.
- Any other refusal: report the `reason` on the `Ticks:` line and tick nothing further.

A binary whose `canon pr` lacks `tick` predates the verb. Report that on the `Ticks:` line and tick nothing.

## What a tick reports

The record's `countCheck` reads `matched` when the verdict's passed count agreed with the ticks, and `unchecked` when the verdict carried no count line. Report an `unchecked` on the `Ticks:` line.

The same call also writes the one UI pass line in the body's `## Testing`, such as `UI pass, 17 of 17 boxes passed at <sha>, 1 taste box left to the operator`, so the operator sees the result without opening the evidence comment. Never edit that line by hand.
