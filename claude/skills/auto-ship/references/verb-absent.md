---
title: Verbs absent from an older binary
description: What auto-ship does when the installed canon binary carries no test-order subcommand at Step 4, or no painted list on the classes read at Step 5
---

# When the verb is absent

Steps 4 and 5 of `auto-ship`. The session reads this file when the installed binary answers the test-order verb with a missing subcommand, or the classes read with no `painted` key, since a verb ships with the CLI and this body ships with the plugin.

## Step 4: test order

Report that the check did not run rather than reading a missing subcommand as clean, and continue to Step 5.

## Step 5: UI checklist

A record from `canon design classes --changed --json` with no `painted` key comes from a binary older than the field. Never read the missing key as no painted change.

- Say the painted read did not answer, then fall back to the diff's file types
- Invoke `canon:ui-checklist` when the diff touches JSX, TSX, Vue, Svelte, HTML, or CSS under `src/`
- Take the same fallback on no record at all and on a refusal such as `unreadable-changes`, naming its `reason`

The fallback reads fewer paths than the verb, since it knows neither the other rendered file types nor the project's own painted paths, so a path it misses can still list as uncaptured on the evidence comment.
