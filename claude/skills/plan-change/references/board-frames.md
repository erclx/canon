---
title: Board frame values
description: The inventory run a plan records when the feature builds a rendered surface from picked board frames, and the question a total past the record raises
---

# Board frame values

Applies to `plan-change` Step 1 when the feature builds a rendered surface from picked board frames. A round of picked mocks can carry many more values than the design record, and nobody sees the spread until rows are planned on it.

When the feature builds a rendered surface from picked board frames, run `canon inventory run <subject> --json --frames <frames>` for `color`, `font-size`, `radius`, `shadow`, and `duration`.

- Name each picked frame by the address its board serves, `<url>/frames/<project>/<page>/<frame>.html`, with `<url>` from `frameboard servers --json`
- Where no board runs, pass the HTML path `frameboard list --json` reports, which opens without the sheets the board gives it
- Record each total line under `## Current behavior`
- Leave a total out where `undefined` in the record names anything, and say which names nothing defined, since the browser filled those values in
- When a total passes what the record carries, add a question suggesting a system row planned ahead of the build
