---
title: Name the cause and look for a repeat
description: Part of Step 3 of review-pr, which says how a finding on how the code behaves states its cause apart from what was seen, and how a pass compares that cause with the fixes merged lately on the same files
---

# Name the cause and look for a repeat

Part of Step 3 of `review-pr`, read once a pass holds a finding on how the code behaves, or when the change under review is itself a fix. One cause can break several places, and a fix for each symptom leaves the rest to ship.

## State the cause

The subject of a finding says what breaks. The cause says why the code lets it, in words that would still be true of a second place broken the same way.

```markdown
- **should-fix** ([line 40](<repo-url>/blob/<headRefOid>/<path>#L40)): a row saved while the list reloads disappears until the next refresh.
  - the reload replaces the list with the reply to a request sent before the save
  - Cause: a reply is applied without checking that it is newer than the local state
  - Fix: compare the version on the reply before applying it
```

- Put the `Cause:` bullet right before `Fix:`, in one sentence under 200 characters
- Never restate the symptom. A cause naming only this line or this input is one, so ask why once more.
- Leave it off a finding on wording, a stale page, a test's layer, or the pull request body, where nothing ran wrong
- Write what you confirmed in the code. Where the cause is a guess, say so, and do not compare it with anything.

## Look for the same cause in recent fixes

List what merged in the last 30 days on the files this change touches, with `<base>` being the pull request's base branch:

```bash
git fetch -q origin <base>
git log --since='30 days ago' --format='%h %cs %s' origin/<base> -- <files>
```

1. Keep the commits that fixed a fault, read off the subject, and open each with `git show <sha> -- <files>`.
2. Take its cause from a `Cause:` line in the findings on its pull request, or work it out from what the fix changed.
3. Compare the two causes, never the symptoms.

Two findings that look alike with different causes are no repeat. Two that look nothing alike with one cause are.

## Mark a repeat

End the cause bullet on the earlier fix, by pull request number, or by commit where it has none:

```markdown
- **should-fix** ([line 40](<repo-url>/blob/<headRefOid>/<path>#L40)): what breaks, in one sentence.
  - Cause: a reply is applied without checking that it is newer than the local state. Repeats #<number>.
```

The mark tells the worker to check every place the cause reaches, so never write it on a likeness you did not confirm. It holds no release.

### When the change is itself a fix

State the cause this change fixes and compare it the same way, since a second fix for one cause is a repeat even when the fix is right.

- Raise a repeat as a `should-fix` on the line that carries the fix, naming the earlier fix and saying the other places went unchecked
- Raise nothing when the pull request body, its plan, or an earlier reply already lists the places the cause reaches
